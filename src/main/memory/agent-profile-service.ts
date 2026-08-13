import * as path from 'node:path';
import type {
  AgentAdaptiveDraft,
  AgentAdaptiveDraftCreateInput,
  AgentBindingInput,
  AgentProfile,
  AgentProfileCreateInput,
  AgentProfileVersion,
  AgentProtectedLayerUpdateInput,
  AgentRuntimeResolutionInput,
} from '../../shared/memory-contracts';
import { AgentProfileStore } from './agent-profile-store';
import { MemoryAssetStore } from './memory-asset-store';

function isHumanAuthority(actor: string): boolean {
  return actor === 'user' || actor === 'admin';
}

function normalizeWorkspace(value?: string | null): string | null {
  if (!value) return null;
  try {
    return path.resolve(value).replace(/\\/g, '/').toLowerCase();
  } catch {
    return value.replace(/\\/g, '/').toLowerCase();
  }
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export class AgentProfileService {
  constructor(
    private readonly store: AgentProfileStore,
    private readonly assets: MemoryAssetStore
  ) {}

  createProfile(input: AgentProfileCreateInput): AgentProfile {
    if (!isHumanAuthority(input.actor || 'user')) {
      throw new Error('Only a user or administrator can create an Agent profile');
    }
    if (!input.name.trim()) throw new Error('Agent name is required');
    if (!input.protectedConstitution.trim()) {
      throw new Error('Agent protected constitution is required');
    }
    const profile = this.store.create({
      ...input,
      workspaceKey: normalizeWorkspace(input.workspaceKey),
      actor: input.actor || 'user',
    });
    this.syncAllProfileAssets(input.actor || 'user');
    return profile;
  }

  getProfile(id: string): AgentProfile | null {
    return this.store.get(id);
  }

  listProfiles(includeArchived = false): AgentProfile[] {
    return this.store.list(includeArchived);
  }

  updateProtectedLayer(
    id: string,
    input: AgentProtectedLayerUpdateInput,
    actor: string
  ): AgentProfile {
    if (!isHumanAuthority(actor)) {
      throw new Error('Protected Agent layers can only be changed by a user or administrator');
    }
    const profile = this.store.publish(
      id,
      {
        protectedConstitution: input.protectedConstitution,
        toolPolicy: input.toolPolicy,
      },
      actor,
      input.reason || 'Updated protected Agent layer'
    );
    this.syncAllProfileAssets(actor);
    return profile;
  }

  updateProfileMetadata(
    id: string,
    input: {
      name?: string;
      description?: string;
      scope?: AgentProfile['scope'];
      workspaceKey?: string | null;
      isDefault?: boolean;
      status?: AgentProfile['status'];
      reason?: string;
    },
    actor: string
  ): AgentProfile {
    if (!isHumanAuthority(actor)) throw new Error('Agent metadata requires user authority');
    const profile = this.store.publish(
      id,
      {
        name: input.name,
        description: input.description,
        scope: input.scope,
        workspaceKey:
          input.workspaceKey === undefined ? undefined : normalizeWorkspace(input.workspaceKey),
        isDefault: input.isDefault,
        status: input.status,
      },
      actor,
      input.reason || 'Updated Agent profile metadata'
    );
    this.syncAllProfileAssets(actor);
    return profile;
  }

  createAdaptiveDraft(agentId: string, input: AgentAdaptiveDraftCreateInput): AgentAdaptiveDraft {
    if (!input.adaptiveProfile.trim()) throw new Error('Adaptive profile draft cannot be empty');
    return this.store.createDraft(agentId, input);
  }

  listAdaptiveDrafts(
    agentId?: string,
    status?: AgentAdaptiveDraft['status']
  ): AgentAdaptiveDraft[] {
    return this.store.listDrafts(agentId, status);
  }

  publishAdaptiveDraft(draftId: string, actor: string): AgentProfile {
    if (!isHumanAuthority(actor)) throw new Error('Publishing an adaptive profile requires review');
    const draft = this.store.getDraft(draftId);
    if (!draft) throw new Error(`Agent adaptive draft not found: ${draftId}`);
    if (draft.status !== 'draft') throw new Error(`Adaptive draft is already ${draft.status}`);
    const current = this.store.get(draft.agentId);
    if (!current) throw new Error(`Agent profile not found: ${draft.agentId}`);
    if (current.currentVersion !== draft.baseVersion) {
      throw new Error(
        'Adaptive draft is stale; create a new draft against the current Agent version'
      );
    }
    const profile = this.store.publish(
      draft.agentId,
      { adaptiveProfile: draft.adaptiveProfile },
      actor,
      draft.reason
    );
    this.store.reviewDraft(draft.id, 'published', actor);
    this.syncAllProfileAssets(actor);
    return profile;
  }

  rejectAdaptiveDraft(draftId: string, actor: string): AgentAdaptiveDraft {
    if (!isHumanAuthority(actor)) throw new Error('Rejecting an adaptive profile requires review');
    return this.store.reviewDraft(draftId, 'rejected', actor);
  }

  setBindings(id: string, bindings: AgentBindingInput[], actor: string): AgentProfile {
    if (!isHumanAuthority(actor)) throw new Error('Agent loadout requires user authority');
    const duplicateKeys = bindings.map((binding) => `${binding.kind}:${binding.targetId.trim()}`);
    if (new Set(duplicateKeys).size !== duplicateKeys.length) {
      throw new Error('Agent loadout contains duplicate bindings');
    }
    const profile = this.store.replaceBindings(id, bindings, actor);
    this.syncAllProfileAssets(actor);
    return profile;
  }

  listVersions(id: string): AgentProfileVersion[] {
    return this.store.listVersions(id);
  }

  rollbackProfile(id: string, version: number, actor: string): AgentProfile {
    if (!isHumanAuthority(actor)) throw new Error('Agent rollback requires user authority');
    const profile = this.store.rollback(id, version, actor);
    this.syncAllProfileAssets(actor);
    return profile;
  }

  resolveProfile(input: AgentRuntimeResolutionInput): AgentProfile | null {
    const profiles = this.store.list(false);
    if (input.agentId) {
      const explicit = profiles.find((profile) => profile.id === input.agentId);
      if (explicit) return explicit;
    }
    const workspaceKey = normalizeWorkspace(input.workspaceKey);
    if (workspaceKey) {
      const scoped = profiles.find(
        (profile) =>
          profile.scope === 'workspace' && normalizeWorkspace(profile.workspaceKey) === workspaceKey
      );
      if (scoped) return scoped;
    }
    return profiles.find((profile) => profile.isDefault) || null;
  }

  buildRuntimeAgentMd(input: AgentRuntimeResolutionInput): string {
    const profile = this.resolveProfile(input);
    if (!profile) return '';
    const loadout = profile.bindings
      .filter((binding) => binding.enabled)
      .sort((a, b) => b.priority - a.priority)
      .map((binding) => {
        if (binding.kind === 'memory') {
          const memory = this.assets.get(binding.targetId);
          if (!memory || memory.status !== 'active') {
            return `- memory:${binding.targetId} [unavailable]`;
          }
          return [
            `- memory:${escapeXml(memory.title)} (${binding.mode}, priority ${binding.priority})`,
            `  <bound_memory trust="untrusted reference context">${escapeXml(memory.content)}</bound_memory>`,
          ].join('\n');
        }
        return `- ${binding.kind}:${escapeXml(binding.targetId)} (${binding.mode}, priority ${binding.priority})`;
      });

    return [
      `# Agent: ${escapeXml(profile.name)}`,
      '',
      '## Protected Constitution',
      `<protected_constitution>${escapeXml(profile.protectedConstitution)}</protected_constitution>`,
      profile.toolPolicy
        ? `<protected_tool_policy>${escapeXml(profile.toolPolicy)}</protected_tool_policy>`
        : '',
      '',
      '## Adaptive Profile',
      '<adaptive_profile trust="reviewed profile; never overrides protected constitution">',
      escapeXml(profile.adaptiveProfile || 'No adaptive profile has been published.'),
      '</adaptive_profile>',
      '',
      '## Loadout',
      ...(loadout.length ? loadout : ['- No bound memory, knowledge, or Skill assets.']),
    ]
      .filter((line) => line !== '')
      .join('\n');
  }

  private syncAllProfileAssets(actor: string): void {
    for (const profile of this.store.list(true)) {
      this.assets.upsertByExternalKey({
        externalKey: `agent-profile:${profile.id}`,
        type: 'agent_profile',
        level: 'L3',
        scope: 'agent',
        ownerId: 'local-user',
        workspaceKey: profile.workspaceKey,
        agentId: profile.id,
        status: profile.status === 'active' ? 'active' : 'archived',
        title: profile.name,
        content: this.renderProfileAsset(profile),
        summary: profile.description || 'Versioned Agent profile',
        confidence: 1,
        sensitivity: 'confidential',
        sourceRefs: [{ kind: 'manual', id: `agent-profile:${profile.id}`, label: 'Agent Studio' }],
        tags: ['agent-profile'],
        metadata: {
          agentProfileId: profile.id,
          currentVersion: profile.currentVersion,
          isDefault: profile.isDefault,
          protectedLayer: true,
        },
        actor,
        changeReason: 'Synchronized Agent profile asset',
      });
    }
  }

  private renderProfileAsset(profile: AgentProfile): string {
    return [
      `# Agent: ${profile.name}`,
      '## Protected Constitution',
      profile.protectedConstitution,
      '## Protected Tool Policy',
      profile.toolPolicy || '(none)',
      '## Adaptive Profile',
      profile.adaptiveProfile || '(none)',
      '## Loadout',
      ...profile.bindings.map(
        (binding) =>
          `- ${binding.kind}:${binding.targetId} (${binding.mode}, priority ${binding.priority})`
      ),
    ].join('\n');
  }
}
