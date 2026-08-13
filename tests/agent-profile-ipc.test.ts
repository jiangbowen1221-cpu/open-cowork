import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AgentProfileService } from '../src/main/memory/agent-profile-service';
import { AgentProfileStore } from '../src/main/memory/agent-profile-store';
import { MemoryAssetStore } from '../src/main/memory/memory-asset-store';
import {
  createAgentProfileIpcHandlers,
  registerAgentProfileIpc,
  type AgentProfileServiceApi,
} from '../src/main/memory/agent-profile-ipc';

describe('Agent profile IPC boundary', () => {
  let database: Database.Database;
  let service: AgentProfileServiceApi;

  beforeEach(() => {
    database = new Database(':memory:');
    const profiles = new AgentProfileService(
      new AgentProfileStore(database),
      new MemoryAssetStore(database)
    );
    service = {
      createAgentProfile: (input) => profiles.createProfile(input),
      getAgentProfile: (id) => profiles.getProfile(id),
      listAgentProfiles: (includeArchived) => profiles.listProfiles(includeArchived),
      updateAgentProtectedLayer: (id, input, actor) =>
        profiles.updateProtectedLayer(id, input, actor),
      updateAgentProfileMetadata: (id, input, actor) =>
        profiles.updateProfileMetadata(id, input, actor),
      createAgentAdaptiveDraft: (id, input) => profiles.createAdaptiveDraft(id, input),
      listAgentAdaptiveDrafts: (id, status) => profiles.listAdaptiveDrafts(id, status),
      publishAgentAdaptiveDraft: (id, actor) => profiles.publishAdaptiveDraft(id, actor),
      rejectAgentAdaptiveDraft: (id, actor) => profiles.rejectAdaptiveDraft(id, actor),
      setAgentBindings: (id, bindings, actor) => profiles.setBindings(id, bindings, actor),
      listAgentProfileVersions: (id) => profiles.listVersions(id),
      rollbackAgentProfile: (id, version, actor) => profiles.rollbackProfile(id, version, actor),
      buildRuntimeAgentMd: (input) => profiles.buildRuntimeAgentMd(input),
    };
  });

  afterEach(() => database.close());

  it('forces user authority for protected writes and exposes previewable drafts', () => {
    const handlers = createAgentProfileIpcHandlers(() => service);
    const profile = handlers.create(null, {
      name: 'Delivery',
      protectedConstitution: 'Confirm risky operations.',
      adaptiveProfile: 'Be concise.',
      actor: 'auto-dream',
    });
    const protectedUpdate = handlers.updateProtected(null, profile.id, {
      protectedConstitution: 'Protect customer data.',
    });
    expect(protectedUpdate.currentVersion).toBe(2);

    const draft = handlers.createDraft(null, profile.id, {
      adaptiveProfile: 'Lead with outcomes.',
      reason: 'Observed preference',
      actor: 'auto-dream',
    });
    expect(draft.actor).toBe('user');
    expect(handlers.preview(null, { agentId: profile.id })).toContain('# Agent: Delivery');
    expect(handlers.publishDraft(null, draft.id).adaptiveProfile).toBe('Lead with outcomes.');
  });

  it('registers every Agent Studio channel and fails closed before initialization', () => {
    const registered = new Map<string, (...args: unknown[]) => unknown>();
    registerAgentProfileIpc(
      { handle: (channel, handler) => registered.set(channel, handler) },
      () => null
    );

    expect([...registered.keys()].sort()).toEqual([
      'memory.agents.bindings',
      'memory.agents.create',
      'memory.agents.drafts.create',
      'memory.agents.drafts.list',
      'memory.agents.drafts.publish',
      'memory.agents.drafts.reject',
      'memory.agents.get',
      'memory.agents.list',
      'memory.agents.metadata',
      'memory.agents.preview',
      'memory.agents.protected',
      'memory.agents.rollback',
      'memory.agents.versions',
    ]);
    expect(() => registered.get('memory.agents.list')?.(null)).toThrow(
      'Memory service not initialized'
    );
  });
});
