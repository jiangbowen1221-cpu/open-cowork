import { createHash, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type {
  AgentAdaptiveDraft,
  AgentAdaptiveDraftCreateInput,
  AgentBinding,
  AgentBindingInput,
  AgentProfile,
  AgentProfileCreateInput,
  AgentProfileVersion,
  MemoryAssetScope,
} from '../../shared/memory-contracts';

interface AgentRow {
  id: string;
  name: string;
  description: string;
  protected_constitution: string;
  tool_policy: string;
  adaptive_profile: string;
  scope: MemoryAssetScope;
  workspace_key: string | null;
  is_default: number;
  status: AgentProfile['status'];
  current_version: number;
  content_hash: string;
  created_at: number;
  updated_at: number;
}

interface BindingRow {
  id: string;
  agent_id: string;
  kind: AgentBinding['kind'];
  target_id: string;
  priority: number;
  mode: AgentBinding['mode'];
  enabled: number;
  created_at: number;
  updated_at: number;
}

interface VersionRow {
  id: string;
  agent_id: string;
  version: number;
  name: string;
  description: string;
  protected_constitution: string;
  tool_policy: string;
  adaptive_profile: string;
  scope: MemoryAssetScope;
  workspace_key: string | null;
  is_default: number;
  status: AgentProfile['status'];
  bindings: string;
  change_reason: string;
  actor: string;
  content_hash: string;
  created_at: number;
}

interface DraftRow {
  id: string;
  agent_id: string;
  base_version: number;
  adaptive_profile: string;
  reason: string;
  source_asset_ids: string;
  status: AgentAdaptiveDraft['status'];
  actor: string;
  reviewed_by: string | null;
  reviewed_at: number | null;
  created_at: number;
  updated_at: number;
}

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function bindingFromRow(row: BindingRow): AgentBinding {
  return {
    id: row.id,
    agentId: row.agent_id,
    kind: row.kind,
    targetId: row.target_id,
    priority: row.priority,
    mode: row.mode,
    enabled: row.enabled === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function hashProfile(
  profile: Pick<
    AgentProfile,
    | 'name'
    | 'description'
    | 'protectedConstitution'
    | 'toolPolicy'
    | 'adaptiveProfile'
    | 'scope'
    | 'workspaceKey'
    | 'isDefault'
    | 'status'
  >,
  bindings: AgentBinding[]
): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        ...profile,
        bindings: bindings.map(
          ({ id: _id, createdAt: _createdAt, updatedAt: _updatedAt, ...binding }) => binding
        ),
      }),
      'utf8'
    )
    .digest('hex');
}

export class AgentProfileStore {
  constructor(private readonly database: Database.Database) {
    this.ensureSchema();
  }

  private ensureSchema(): void {
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS agent_profiles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        protected_constitution TEXT NOT NULL,
        tool_policy TEXT NOT NULL,
        adaptive_profile TEXT NOT NULL,
        scope TEXT NOT NULL,
        workspace_key TEXT,
        is_default INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        current_version INTEGER NOT NULL,
        content_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS agent_bindings (
        id TEXT PRIMARY KEY,
        agent_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        target_id TEXT NOT NULL,
        priority INTEGER NOT NULL,
        mode TEXT NOT NULL,
        enabled INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE(agent_id, kind, target_id),
        FOREIGN KEY(agent_id) REFERENCES agent_profiles(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS agent_profile_versions (
        id TEXT PRIMARY KEY,
        agent_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        name TEXT NOT NULL,
        description TEXT NOT NULL,
        protected_constitution TEXT NOT NULL,
        tool_policy TEXT NOT NULL,
        adaptive_profile TEXT NOT NULL,
        scope TEXT NOT NULL,
        workspace_key TEXT,
        is_default INTEGER NOT NULL,
        status TEXT NOT NULL,
        bindings TEXT NOT NULL,
        change_reason TEXT NOT NULL,
        actor TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE(agent_id, version),
        FOREIGN KEY(agent_id) REFERENCES agent_profiles(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS agent_adaptive_drafts (
        id TEXT PRIMARY KEY,
        agent_id TEXT NOT NULL,
        base_version INTEGER NOT NULL,
        adaptive_profile TEXT NOT NULL,
        reason TEXT NOT NULL,
        source_asset_ids TEXT NOT NULL,
        status TEXT NOT NULL,
        actor TEXT NOT NULL,
        reviewed_by TEXT,
        reviewed_at INTEGER,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY(agent_id) REFERENCES agent_profiles(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_agent_profiles_resolution
        ON agent_profiles(status, workspace_key, is_default);
      CREATE INDEX IF NOT EXISTS idx_agent_versions_agent
        ON agent_profile_versions(agent_id, version DESC);
      CREATE INDEX IF NOT EXISTS idx_agent_drafts_review
        ON agent_adaptive_drafts(agent_id, status, updated_at DESC);
    `);
  }

  create(input: AgentProfileCreateInput): AgentProfile {
    const now = Date.now();
    const id = input.id || randomUUID();
    const bindings: AgentBinding[] = [];
    const base = {
      id,
      name: input.name.trim(),
      description: input.description?.trim() || '',
      protectedConstitution: input.protectedConstitution.trim(),
      toolPolicy: input.toolPolicy?.trim() || '',
      adaptiveProfile: input.adaptiveProfile?.trim() || '',
      scope: input.scope || 'private',
      workspaceKey: input.workspaceKey ?? null,
      isDefault: input.isDefault === true,
      status: 'active' as const,
      currentVersion: 1,
      createdAt: now,
      updatedAt: now,
    };
    const profile: AgentProfile = {
      ...base,
      contentHash: hashProfile(base, bindings),
      bindings,
    };
    const actor = input.actor || 'user';
    const transaction = this.database.transaction(() => {
      if (profile.isDefault) this.unsetOtherDefaults(id, actor, now);
      this.database
        .prepare(
          `
          INSERT INTO agent_profiles (
            id, name, description, protected_constitution, tool_policy, adaptive_profile,
            scope, workspace_key, is_default, status, current_version, content_hash,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `
        )
        .run(
          profile.id,
          profile.name,
          profile.description,
          profile.protectedConstitution,
          profile.toolPolicy,
          profile.adaptiveProfile,
          profile.scope,
          profile.workspaceKey,
          profile.isDefault ? 1 : 0,
          profile.status,
          profile.currentVersion,
          profile.contentHash,
          profile.createdAt,
          profile.updatedAt
        );
      this.insertVersion(profile, actor, 'Created Agent profile');
    });
    transaction();
    return this.requireProfile(id);
  }

  get(id: string): AgentProfile | null {
    const row = this.database.prepare('SELECT * FROM agent_profiles WHERE id = ?').get(id) as
      | AgentRow
      | undefined;
    return row ? this.profileFromRow(row) : null;
  }

  list(includeArchived = false): AgentProfile[] {
    const rows = this.database
      .prepare(
        `SELECT * FROM agent_profiles ${includeArchived ? '' : "WHERE status = 'active'"}
         ORDER BY is_default DESC, updated_at DESC`
      )
      .all() as AgentRow[];
    return rows.map((row) => this.profileFromRow(row));
  }

  publish(
    id: string,
    patch: Partial<
      Pick<
        AgentProfile,
        | 'name'
        | 'description'
        | 'protectedConstitution'
        | 'toolPolicy'
        | 'adaptiveProfile'
        | 'scope'
        | 'workspaceKey'
        | 'isDefault'
        | 'status'
      >
    >,
    actor: string,
    changeReason: string,
    nextBindings?: AgentBindingInput[]
  ): AgentProfile {
    const existing = this.requireProfile(id);
    const now = Date.now();
    const bindings = nextBindings
      ? this.materializeBindings(id, nextBindings, existing.bindings, now)
      : existing.bindings;
    const next: AgentProfile = {
      ...existing,
      ...patch,
      name: patch.name?.trim() ?? existing.name,
      description: patch.description?.trim() ?? existing.description,
      protectedConstitution: patch.protectedConstitution?.trim() ?? existing.protectedConstitution,
      toolPolicy: patch.toolPolicy?.trim() ?? existing.toolPolicy,
      adaptiveProfile: patch.adaptiveProfile?.trim() ?? existing.adaptiveProfile,
      workspaceKey: patch.workspaceKey === undefined ? existing.workspaceKey : patch.workspaceKey,
      currentVersion: existing.currentVersion + 1,
      bindings,
      updatedAt: now,
      contentHash: '',
    };
    next.contentHash = hashProfile(next, bindings);
    const transaction = this.database.transaction(() => {
      if (next.isDefault) this.unsetOtherDefaults(id, actor, now);
      this.writeProfile(next);
      if (nextBindings) this.replaceBindingRows(id, bindings);
      this.insertVersion(next, actor, changeReason);
    });
    transaction();
    return this.requireProfile(id);
  }

  replaceBindings(
    id: string,
    inputs: AgentBindingInput[],
    actor: string,
    reason = 'Updated Agent loadout'
  ): AgentProfile {
    return this.publish(id, {}, actor, reason, inputs);
  }

  listVersions(agentId: string): AgentProfileVersion[] {
    const rows = this.database
      .prepare('SELECT * FROM agent_profile_versions WHERE agent_id = ? ORDER BY version DESC')
      .all(agentId) as VersionRow[];
    return rows.map((row) => ({
      id: row.id,
      agentId: row.agent_id,
      version: row.version,
      name: row.name,
      description: row.description,
      protectedConstitution: row.protected_constitution,
      toolPolicy: row.tool_policy,
      adaptiveProfile: row.adaptive_profile,
      scope: row.scope,
      workspaceKey: row.workspace_key,
      isDefault: row.is_default === 1,
      status: row.status,
      bindings: parseJson(row.bindings, []),
      changeReason: row.change_reason,
      actor: row.actor,
      contentHash: row.content_hash,
      createdAt: row.created_at,
    }));
  }

  rollback(id: string, version: number, actor: string): AgentProfile {
    const target = this.database
      .prepare('SELECT * FROM agent_profile_versions WHERE agent_id = ? AND version = ?')
      .get(id, version) as VersionRow | undefined;
    if (!target) throw new Error(`Agent profile version not found: ${id}@${version}`);
    return this.publish(
      id,
      {
        name: target.name,
        description: target.description,
        protectedConstitution: target.protected_constitution,
        toolPolicy: target.tool_policy,
        adaptiveProfile: target.adaptive_profile,
        scope: target.scope,
        workspaceKey: target.workspace_key,
        isDefault: target.is_default === 1,
        status: target.status,
      },
      actor,
      `Rolled back Agent profile to version ${version}`,
      parseJson<AgentBindingInput[]>(target.bindings, [])
    );
  }

  createDraft(agentId: string, input: AgentAdaptiveDraftCreateInput): AgentAdaptiveDraft {
    const profile = this.requireProfile(agentId);
    const now = Date.now();
    const id = randomUUID();
    this.database
      .prepare(
        `
        INSERT INTO agent_adaptive_drafts (
          id, agent_id, base_version, adaptive_profile, reason, source_asset_ids,
          status, actor, reviewed_by, reviewed_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, NULL, NULL, ?, ?)
      `
      )
      .run(
        id,
        agentId,
        profile.currentVersion,
        input.adaptiveProfile.trim(),
        input.reason.trim(),
        JSON.stringify(input.sourceAssetIds || []),
        input.actor || 'user',
        now,
        now
      );
    return this.requireDraft(id);
  }

  getDraft(id: string): AgentAdaptiveDraft | null {
    const row = this.database
      .prepare('SELECT * FROM agent_adaptive_drafts WHERE id = ?')
      .get(id) as DraftRow | undefined;
    return row ? this.draftFromRow(row) : null;
  }

  listDrafts(agentId?: string, status?: AgentAdaptiveDraft['status']): AgentAdaptiveDraft[] {
    const where: string[] = [];
    const values: string[] = [];
    if (agentId) {
      where.push('agent_id = ?');
      values.push(agentId);
    }
    if (status) {
      where.push('status = ?');
      values.push(status);
    }
    const rows = this.database
      .prepare(
        `SELECT * FROM agent_adaptive_drafts ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY updated_at DESC`
      )
      .all(...values) as DraftRow[];
    return rows.map((row) => this.draftFromRow(row));
  }

  reviewDraft(
    id: string,
    status: 'published' | 'rejected',
    actor: string,
    reviewedAt = Date.now()
  ): AgentAdaptiveDraft {
    const draft = this.requireDraft(id);
    if (draft.status !== 'draft') throw new Error(`Adaptive draft is already ${draft.status}`);
    this.database
      .prepare(
        `
        UPDATE agent_adaptive_drafts
        SET status = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ?
        WHERE id = ?
      `
      )
      .run(status, actor, reviewedAt, reviewedAt, id);
    return this.requireDraft(id);
  }

  private profileFromRow(row: AgentRow): AgentProfile {
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      protectedConstitution: row.protected_constitution,
      toolPolicy: row.tool_policy,
      adaptiveProfile: row.adaptive_profile,
      scope: row.scope,
      workspaceKey: row.workspace_key,
      isDefault: row.is_default === 1,
      status: row.status,
      currentVersion: row.current_version,
      contentHash: row.content_hash,
      bindings: this.listBindings(row.id),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private listBindings(agentId: string): AgentBinding[] {
    const rows = this.database
      .prepare(
        'SELECT * FROM agent_bindings WHERE agent_id = ? ORDER BY priority DESC, created_at ASC'
      )
      .all(agentId) as BindingRow[];
    return rows.map(bindingFromRow);
  }

  private materializeBindings(
    agentId: string,
    inputs: AgentBindingInput[],
    existing: AgentBinding[],
    now: number
  ): AgentBinding[] {
    const existingByKey = new Map(
      existing.map((binding) => [`${binding.kind}:${binding.targetId}`, binding])
    );
    return inputs
      .map((input) => {
        const previous = existingByKey.get(`${input.kind}:${input.targetId}`);
        return {
          id: input.id || previous?.id || randomUUID(),
          agentId,
          kind: input.kind,
          targetId: input.targetId.trim(),
          priority: Math.max(-1000, Math.min(1000, Math.round(input.priority ?? 0))),
          mode: input.mode || 'relevant',
          enabled: input.enabled !== false,
          createdAt: previous?.createdAt || now,
          updatedAt: now,
        };
      })
      .sort((a, b) => b.priority - a.priority || a.createdAt - b.createdAt);
  }

  private replaceBindingRows(agentId: string, bindings: AgentBinding[]): void {
    this.database.prepare('DELETE FROM agent_bindings WHERE agent_id = ?').run(agentId);
    const insert = this.database.prepare(`
      INSERT INTO agent_bindings (
        id, agent_id, kind, target_id, priority, mode, enabled, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const binding of bindings) {
      insert.run(
        binding.id,
        binding.agentId,
        binding.kind,
        binding.targetId,
        binding.priority,
        binding.mode,
        binding.enabled ? 1 : 0,
        binding.createdAt,
        binding.updatedAt
      );
    }
  }

  private writeProfile(profile: AgentProfile): void {
    this.database
      .prepare(
        `
        UPDATE agent_profiles SET
          name = ?, description = ?, protected_constitution = ?, tool_policy = ?,
          adaptive_profile = ?, scope = ?, workspace_key = ?, is_default = ?, status = ?,
          current_version = ?, content_hash = ?, updated_at = ?
        WHERE id = ?
      `
      )
      .run(
        profile.name,
        profile.description,
        profile.protectedConstitution,
        profile.toolPolicy,
        profile.adaptiveProfile,
        profile.scope,
        profile.workspaceKey,
        profile.isDefault ? 1 : 0,
        profile.status,
        profile.currentVersion,
        profile.contentHash,
        profile.updatedAt,
        profile.id
      );
  }

  private insertVersion(profile: AgentProfile, actor: string, changeReason: string): void {
    this.database
      .prepare(
        `
        INSERT INTO agent_profile_versions (
          id, agent_id, version, name, description, protected_constitution, tool_policy,
          adaptive_profile, scope, workspace_key, is_default, status, bindings,
          change_reason, actor, content_hash, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
      )
      .run(
        randomUUID(),
        profile.id,
        profile.currentVersion,
        profile.name,
        profile.description,
        profile.protectedConstitution,
        profile.toolPolicy,
        profile.adaptiveProfile,
        profile.scope,
        profile.workspaceKey,
        profile.isDefault ? 1 : 0,
        profile.status,
        JSON.stringify(profile.bindings),
        changeReason,
        actor,
        profile.contentHash,
        profile.updatedAt
      );
  }

  private unsetOtherDefaults(exceptId: string, actor: string, now: number): void {
    const rows = this.database
      .prepare('SELECT * FROM agent_profiles WHERE is_default = 1 AND id <> ?')
      .all(exceptId) as AgentRow[];
    for (const row of rows) {
      const existing = this.profileFromRow(row);
      const next = {
        ...existing,
        isDefault: false,
        currentVersion: existing.currentVersion + 1,
        updatedAt: now,
        contentHash: '',
      };
      next.contentHash = hashProfile(next, next.bindings);
      this.writeProfile(next);
      this.insertVersion(next, actor, 'Default Agent changed');
    }
  }

  private draftFromRow(row: DraftRow): AgentAdaptiveDraft {
    return {
      id: row.id,
      agentId: row.agent_id,
      baseVersion: row.base_version,
      adaptiveProfile: row.adaptive_profile,
      reason: row.reason,
      sourceAssetIds: parseJson(row.source_asset_ids, []),
      status: row.status,
      actor: row.actor,
      reviewedBy: row.reviewed_by,
      reviewedAt: row.reviewed_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private requireProfile(id: string): AgentProfile {
    const profile = this.get(id);
    if (!profile) throw new Error(`Agent profile not found: ${id}`);
    return profile;
  }

  private requireDraft(id: string): AgentAdaptiveDraft {
    const draft = this.getDraft(id);
    if (!draft) throw new Error(`Agent adaptive draft not found: ${id}`);
    return draft;
  }
}
