import { createHash, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type {
  MemoryAsset,
  MemoryAssetCreateInput,
  MemoryAssetOverview,
  MemoryAssetQuery,
  MemoryAssetUpdateInput,
  MemoryAssetVersion,
  MemoryAuditAction,
  MemoryAuditEvent,
  MemoryMigrationReport,
  MemoryPurgeResult,
  MemorySourceRef,
} from '../../shared/memory-contracts';

interface AssetRow {
  id: string;
  external_key: string | null;
  type: MemoryAsset['type'];
  level: MemoryAsset['level'];
  scope: MemoryAsset['scope'];
  owner_id: string;
  workspace_key: string | null;
  agent_id: string | null;
  status: MemoryAsset['status'];
  title: string;
  content: string;
  summary: string;
  confidence: number;
  sensitivity: MemoryAsset['sensitivity'];
  valid_from: number | null;
  valid_to: number | null;
  source_refs: string;
  tags: string;
  metadata: string;
  current_version: number;
  content_hash: string;
  locked: number;
  created_at: number;
  updated_at: number;
  last_used_at: number | null;
  forgotten_at: number | null;
  superseded_by: string | null;
}

interface VersionRow {
  id: string;
  asset_id: string;
  version: number;
  external_key: string | null;
  type: MemoryAsset['type'];
  level: MemoryAsset['level'];
  scope: MemoryAsset['scope'];
  owner_id: string;
  workspace_key: string | null;
  agent_id: string | null;
  status: MemoryAsset['status'];
  title: string;
  content: string;
  summary: string;
  confidence: number;
  sensitivity: MemoryAsset['sensitivity'];
  valid_from: number | null;
  valid_to: number | null;
  source_refs: string;
  tags: string;
  metadata: string;
  locked: number;
  forgotten_at: number | null;
  superseded_by: string | null;
  change_reason: string;
  actor: string;
  content_hash: string;
  created_at: number;
}

interface AuditRow {
  id: string;
  asset_id: string | null;
  action: MemoryAuditAction;
  actor: string;
  details: string;
  created_at: number;
}

interface MigrationRow {
  id: string;
  migration_key: string;
  status: MemoryMigrationReport['status'];
  imported: number;
  updated: number;
  skipped: number;
  error: string | null;
  started_at: number;
  completed_at: number | null;
}

const SCHEMA_VERSION = 2;

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function clampConfidence(value: number | undefined): number {
  if (!Number.isFinite(value)) {
    return 0.7;
  }
  return Math.max(0, Math.min(1, value as number));
}

function hashAsset(title: string, content: string, summary: string): string {
  return createHash('sha256').update(`${title}\n${content}\n${summary}`, 'utf8').digest('hex');
}

function assetFromRow(row: AssetRow): MemoryAsset {
  return {
    id: row.id,
    externalKey: row.external_key,
    type: row.type,
    level: row.level,
    scope: row.scope,
    ownerId: row.owner_id,
    workspaceKey: row.workspace_key,
    agentId: row.agent_id,
    status: row.status,
    title: row.title,
    content: row.content,
    summary: row.summary,
    confidence: row.confidence,
    sensitivity: row.sensitivity,
    validFrom: row.valid_from,
    validTo: row.valid_to,
    sourceRefs: parseJson<MemorySourceRef[]>(row.source_refs, []),
    tags: parseJson<string[]>(row.tags, []),
    metadata: parseJson<Record<string, unknown>>(row.metadata, {}),
    currentVersion: row.current_version,
    contentHash: row.content_hash,
    locked: row.locked === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastUsedAt: row.last_used_at,
    forgottenAt: row.forgotten_at,
    supersededBy: row.superseded_by,
  };
}

function versionFromRow(row: VersionRow): MemoryAssetVersion {
  return {
    id: row.id,
    assetId: row.asset_id,
    version: row.version,
    externalKey: row.external_key,
    type: row.type,
    level: row.level,
    scope: row.scope,
    ownerId: row.owner_id,
    workspaceKey: row.workspace_key,
    agentId: row.agent_id,
    status: row.status,
    title: row.title,
    content: row.content,
    summary: row.summary,
    confidence: row.confidence,
    sensitivity: row.sensitivity,
    validFrom: row.valid_from,
    validTo: row.valid_to,
    sourceRefs: parseJson<MemorySourceRef[]>(row.source_refs, []),
    tags: parseJson<string[]>(row.tags, []),
    metadata: parseJson<Record<string, unknown>>(row.metadata, {}),
    locked: row.locked === 1,
    forgottenAt: row.forgotten_at,
    supersededBy: row.superseded_by,
    changeReason: row.change_reason,
    actor: row.actor,
    contentHash: row.content_hash,
    createdAt: row.created_at,
  };
}

function migrationFromRow(row: MigrationRow): MemoryMigrationReport {
  return {
    id: row.id,
    migrationKey: row.migration_key,
    status: row.status,
    imported: row.imported,
    updated: row.updated,
    skipped: row.skipped,
    error: row.error,
    startedAt: row.started_at,
    completedAt: row.completed_at,
  };
}

export class MemoryAssetStore {
  private readonly changeListeners = new Set<
    (event: { asset: MemoryAsset; operation: 'upsert' | 'tombstone'; actor: string }) => void
  >();

  constructor(private readonly database: Database.Database) {
    this.ensureSchema();
  }

  onChanged(
    listener: (event: {
      asset: MemoryAsset;
      operation: 'upsert' | 'tombstone';
      actor: string;
    }) => void
  ): () => void {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  }

  private ensureSchema(): void {
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS memory_asset_schema (
        version INTEGER PRIMARY KEY,
        applied_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS memory_assets (
        id TEXT PRIMARY KEY,
        external_key TEXT UNIQUE,
        type TEXT NOT NULL,
        level TEXT NOT NULL,
        scope TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        workspace_key TEXT,
        agent_id TEXT,
        status TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        summary TEXT NOT NULL,
        confidence REAL NOT NULL,
        sensitivity TEXT NOT NULL,
        valid_from INTEGER,
        valid_to INTEGER,
        source_refs TEXT NOT NULL,
        tags TEXT NOT NULL,
        metadata TEXT NOT NULL,
        current_version INTEGER NOT NULL,
        content_hash TEXT NOT NULL,
        locked INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        last_used_at INTEGER,
        forgotten_at INTEGER,
        superseded_by TEXT
      );

      CREATE TABLE IF NOT EXISTS memory_asset_versions (
        id TEXT PRIMARY KEY,
        asset_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        external_key TEXT,
        type TEXT NOT NULL,
        level TEXT NOT NULL,
        scope TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        workspace_key TEXT,
        agent_id TEXT,
        status TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        summary TEXT NOT NULL,
        confidence REAL NOT NULL,
        sensitivity TEXT NOT NULL,
        valid_from INTEGER,
        valid_to INTEGER,
        source_refs TEXT NOT NULL,
        tags TEXT NOT NULL,
        metadata TEXT NOT NULL,
        locked INTEGER NOT NULL DEFAULT 0,
        forgotten_at INTEGER,
        superseded_by TEXT,
        change_reason TEXT NOT NULL,
        actor TEXT NOT NULL,
        content_hash TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE(asset_id, version),
        FOREIGN KEY(asset_id) REFERENCES memory_assets(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS memory_audit_events (
        id TEXT PRIMARY KEY,
        asset_id TEXT,
        action TEXT NOT NULL,
        actor TEXT NOT NULL,
        details TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        FOREIGN KEY(asset_id) REFERENCES memory_assets(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS memory_migrations (
        id TEXT PRIMARY KEY,
        migration_key TEXT UNIQUE NOT NULL,
        status TEXT NOT NULL,
        imported INTEGER NOT NULL DEFAULT 0,
        updated INTEGER NOT NULL DEFAULT 0,
        skipped INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        started_at INTEGER NOT NULL,
        completed_at INTEGER
      );

      CREATE INDEX IF NOT EXISTS idx_memory_assets_lifecycle
        ON memory_assets(status, level, type, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_memory_assets_workspace
        ON memory_assets(workspace_key, status, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_memory_assets_agent
        ON memory_assets(agent_id, status, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_memory_asset_versions_asset
        ON memory_asset_versions(asset_id, version DESC);
      CREATE INDEX IF NOT EXISTS idx_memory_audit_asset
        ON memory_audit_events(asset_id, created_at DESC);
    `);
    this.upgradeVersionSnapshots();
    this.database
      .prepare('INSERT OR IGNORE INTO memory_asset_schema (version, applied_at) VALUES (?, ?)')
      .run(SCHEMA_VERSION, Date.now());
  }

  private upgradeVersionSnapshots(): void {
    const columns = this.database
      .prepare('PRAGMA table_info(memory_asset_versions)')
      .all() as Array<{ name: string }>;
    const existing = new Set(columns.map((column) => column.name));
    const additions: Array<[string, string]> = [
      ['external_key', 'TEXT'],
      ['type', "TEXT NOT NULL DEFAULT 'atom'"],
      ['level', "TEXT NOT NULL DEFAULT 'L1'"],
      ['scope', "TEXT NOT NULL DEFAULT 'private'"],
      ['owner_id', "TEXT NOT NULL DEFAULT 'local-user'"],
      ['workspace_key', 'TEXT'],
      ['agent_id', 'TEXT'],
      ['status', "TEXT NOT NULL DEFAULT 'active'"],
      ['confidence', 'REAL NOT NULL DEFAULT 0.7'],
      ['sensitivity', "TEXT NOT NULL DEFAULT 'internal'"],
      ['valid_from', 'INTEGER'],
      ['valid_to', 'INTEGER'],
      ['tags', "TEXT NOT NULL DEFAULT '[]'"],
      ['locked', 'INTEGER NOT NULL DEFAULT 0'],
      ['forgotten_at', 'INTEGER'],
      ['superseded_by', 'TEXT'],
    ];
    const missing = additions.filter(([name]) => !existing.has(name));
    if (!missing.length) return;

    const transaction = this.database.transaction(() => {
      for (const [name, definition] of missing) {
        this.database.exec(`ALTER TABLE memory_asset_versions ADD COLUMN ${name} ${definition}`);
      }
      this.database.exec(`
        UPDATE memory_asset_versions
        SET
          external_key = (SELECT external_key FROM memory_assets WHERE id = asset_id),
          type = (SELECT type FROM memory_assets WHERE id = asset_id),
          level = (SELECT level FROM memory_assets WHERE id = asset_id),
          scope = (SELECT scope FROM memory_assets WHERE id = asset_id),
          owner_id = (SELECT owner_id FROM memory_assets WHERE id = asset_id),
          workspace_key = (SELECT workspace_key FROM memory_assets WHERE id = asset_id),
          agent_id = (SELECT agent_id FROM memory_assets WHERE id = asset_id),
          status = (SELECT status FROM memory_assets WHERE id = asset_id),
          confidence = (SELECT confidence FROM memory_assets WHERE id = asset_id),
          sensitivity = (SELECT sensitivity FROM memory_assets WHERE id = asset_id),
          valid_from = (SELECT valid_from FROM memory_assets WHERE id = asset_id),
          valid_to = (SELECT valid_to FROM memory_assets WHERE id = asset_id),
          tags = (SELECT tags FROM memory_assets WHERE id = asset_id),
          locked = (SELECT locked FROM memory_assets WHERE id = asset_id),
          forgotten_at = (SELECT forgotten_at FROM memory_assets WHERE id = asset_id),
          superseded_by = (SELECT superseded_by FROM memory_assets WHERE id = asset_id)
      `);
    });
    transaction();
  }

  create(input: MemoryAssetCreateInput): MemoryAsset {
    const now = input.createdAt ?? Date.now();
    const id = input.id || randomUUID();
    const summary = input.summary?.trim() || input.content.trim().slice(0, 280);
    const title = input.title.trim();
    const content = input.content.trim();
    const contentHash = hashAsset(title, content, summary);
    const actor = input.actor || 'user';
    const changeReason = input.changeReason || 'Created memory asset';
    const asset: MemoryAsset = {
      id,
      externalKey: input.externalKey ?? null,
      type: input.type,
      level: input.level,
      scope: input.scope || 'private',
      ownerId: input.ownerId || 'local-user',
      workspaceKey: input.workspaceKey ?? null,
      agentId: input.agentId ?? null,
      status: input.status || 'active',
      title,
      content,
      summary,
      confidence: clampConfidence(input.confidence),
      sensitivity: input.sensitivity || 'internal',
      validFrom: input.validFrom ?? null,
      validTo: input.validTo ?? null,
      sourceRefs: input.sourceRefs || [],
      tags: input.tags || [],
      metadata: input.metadata || {},
      currentVersion: 1,
      contentHash,
      locked: input.locked === true,
      createdAt: now,
      updatedAt: now,
      lastUsedAt: null,
      forgottenAt: null,
      supersededBy: null,
    };

    const transaction = this.database.transaction(() => {
      this.database
        .prepare(
          `
          INSERT INTO memory_assets (
            id, external_key, type, level, scope, owner_id, workspace_key, agent_id, status,
            title, content, summary, confidence, sensitivity, valid_from, valid_to, source_refs,
            tags, metadata, current_version, content_hash, locked, created_at, updated_at,
            last_used_at, forgotten_at, superseded_by
          ) VALUES (
            @id, @externalKey, @type, @level, @scope, @ownerId, @workspaceKey, @agentId, @status,
            @title, @content, @summary, @confidence, @sensitivity, @validFrom, @validTo,
            @sourceRefsJson, @tagsJson, @metadataJson, @currentVersion, @contentHash, @lockedValue,
            @createdAt, @updatedAt, @lastUsedAt, @forgottenAt, @supersededBy
          )
        `
        )
        .run({
          ...asset,
          sourceRefsJson: JSON.stringify(asset.sourceRefs),
          tagsJson: JSON.stringify(asset.tags),
          metadataJson: JSON.stringify(asset.metadata),
          lockedValue: asset.locked ? 1 : 0,
        });
      this.insertVersion(asset, actor, changeReason);
      this.insertAudit(asset.id, 'create', actor, { changeReason, version: 1 });
    });
    transaction();
    this.emitChanged(asset, actor);
    return asset;
  }

  upsertByExternalKey(input: MemoryAssetCreateInput): { asset: MemoryAsset; created: boolean } {
    if (!input.externalKey) {
      return { asset: this.create(input), created: true };
    }
    const existing = this.getByExternalKey(input.externalKey);
    if (!existing) {
      return { asset: this.create(input), created: true };
    }
    const summary = input.summary?.trim() || input.content.trim().slice(0, 280);
    const nextHash = hashAsset(input.title.trim(), input.content.trim(), summary);
    const unchanged =
      existing.contentHash === nextHash &&
      existing.type === input.type &&
      existing.level === input.level &&
      existing.scope === (input.scope || 'private') &&
      existing.ownerId === (input.ownerId || 'local-user') &&
      existing.workspaceKey === (input.workspaceKey ?? null) &&
      existing.agentId === (input.agentId ?? null) &&
      existing.status === (input.status || 'active') &&
      existing.confidence === clampConfidence(input.confidence) &&
      existing.sensitivity === (input.sensitivity || 'internal') &&
      existing.validFrom === (input.validFrom ?? null) &&
      existing.validTo === (input.validTo ?? null) &&
      JSON.stringify(existing.sourceRefs) === JSON.stringify(input.sourceRefs || []) &&
      JSON.stringify(existing.tags) === JSON.stringify(input.tags || []) &&
      JSON.stringify(existing.metadata) === JSON.stringify(input.metadata || {});
    if (unchanged) {
      return { asset: existing, created: false };
    }
    return {
      asset: this.update(existing.id, {
        title: input.title,
        content: input.content,
        summary,
        scope: input.scope,
        ownerId: input.ownerId,
        workspaceKey: input.workspaceKey,
        agentId: input.agentId,
        status: input.status,
        confidence: input.confidence,
        sensitivity: input.sensitivity,
        validFrom: input.validFrom,
        validTo: input.validTo,
        sourceRefs: input.sourceRefs,
        tags: input.tags,
        metadata: input.metadata,
        actor: input.actor || 'migration',
        changeReason: input.changeReason || 'Updated imported memory asset',
      }),
      created: false,
    };
  }

  get(id: string): MemoryAsset | null {
    const row = this.database.prepare('SELECT * FROM memory_assets WHERE id = ?').get(id) as
      | AssetRow
      | undefined;
    return row ? assetFromRow(row) : null;
  }

  getByExternalKey(externalKey: string): MemoryAsset | null {
    const row = this.database
      .prepare('SELECT * FROM memory_assets WHERE external_key = ?')
      .get(externalKey) as AssetRow | undefined;
    return row ? assetFromRow(row) : null;
  }

  list(query: MemoryAssetQuery = {}): MemoryAsset[] {
    const where: string[] = [];
    const values: unknown[] = [];
    const addIn = (column: string, items: string[] | undefined) => {
      if (!items?.length) return;
      where.push(`${column} IN (${items.map(() => '?').join(', ')})`);
      values.push(...items);
    };
    addIn('type', query.types);
    addIn('level', query.levels);
    addIn('scope', query.scopes);
    addIn('status', query.statuses);
    if (!query.includeForgotten && !query.statuses?.includes('forgotten')) {
      where.push("status <> 'forgotten'");
    }
    if (query.workspaceKey !== undefined) {
      where.push(query.workspaceKey === null ? 'workspace_key IS NULL' : 'workspace_key = ?');
      if (query.workspaceKey !== null) values.push(query.workspaceKey);
    }
    if (query.agentId !== undefined) {
      where.push(query.agentId === null ? 'agent_id IS NULL' : 'agent_id = ?');
      if (query.agentId !== null) values.push(query.agentId);
    }
    if (query.ownerId) {
      where.push('owner_id = ?');
      values.push(query.ownerId);
    }
    if (query.search?.trim()) {
      const search = `%${query.search.trim().toLowerCase()}%`;
      where.push('(LOWER(title) LIKE ? OR LOWER(content) LIKE ? OR LOWER(summary) LIKE ?)');
      values.push(search, search, search);
    }
    const limit = Math.max(1, Math.min(500, query.limit ?? 100));
    const offset = Math.max(0, query.offset ?? 0);
    values.push(limit, offset);
    const rows = this.database
      .prepare(
        `SELECT * FROM memory_assets ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
         ORDER BY locked DESC, updated_at DESC LIMIT ? OFFSET ?`
      )
      .all(...values) as AssetRow[];
    return rows.map(assetFromRow);
  }

  update(id: string, input: MemoryAssetUpdateInput): MemoryAsset {
    const existing = this.requireMutable(id);
    const actor = input.actor || 'user';
    const now = Date.now();
    const next: MemoryAsset = {
      ...existing,
      title: input.title?.trim() ?? existing.title,
      content: input.content?.trim() ?? existing.content,
      summary: input.summary?.trim() ?? existing.summary,
      scope: input.scope ?? existing.scope,
      ownerId: input.ownerId ?? existing.ownerId,
      workspaceKey: input.workspaceKey === undefined ? existing.workspaceKey : input.workspaceKey,
      agentId: input.agentId === undefined ? existing.agentId : input.agentId,
      status: input.status ?? existing.status,
      confidence:
        input.confidence === undefined ? existing.confidence : clampConfidence(input.confidence),
      sensitivity: input.sensitivity ?? existing.sensitivity,
      validFrom: input.validFrom === undefined ? existing.validFrom : input.validFrom,
      validTo: input.validTo === undefined ? existing.validTo : input.validTo,
      sourceRefs: input.sourceRefs ?? existing.sourceRefs,
      tags: input.tags ?? existing.tags,
      metadata: input.metadata ?? existing.metadata,
      supersededBy: input.supersededBy === undefined ? existing.supersededBy : input.supersededBy,
      currentVersion: existing.currentVersion + 1,
      updatedAt: now,
      forgottenAt: input.status === 'forgotten' ? now : input.status ? null : existing.forgottenAt,
      contentHash: '',
    };
    next.contentHash = hashAsset(next.title, next.content, next.summary);
    const reason = input.changeReason || 'Updated memory asset';
    const transaction = this.database.transaction(() => {
      this.writeAsset(next);
      this.insertVersion(next, actor, reason);
      this.insertAudit(id, 'update', actor, {
        changeReason: reason,
        fromVersion: existing.currentVersion,
        toVersion: next.currentVersion,
      });
    });
    transaction();
    this.emitChanged(next, actor);
    return next;
  }

  setLocked(id: string, locked: boolean, actor = 'user'): MemoryAsset {
    const existing = this.requireAsset(id);
    if (existing.locked === locked) return existing;
    const next: MemoryAsset = {
      ...existing,
      locked,
      currentVersion: existing.currentVersion + 1,
      updatedAt: Date.now(),
    };
    const transaction = this.database.transaction(() => {
      this.writeAsset(next);
      this.insertVersion(next, actor, locked ? 'Locked memory asset' : 'Unlocked memory asset');
      this.insertAudit(id, locked ? 'lock' : 'unlock', actor, {
        fromVersion: existing.currentVersion,
        toVersion: next.currentVersion,
      });
    });
    transaction();
    this.emitChanged(next, actor);
    return next;
  }

  forget(id: string, actor = 'user', reason = 'Forgotten by user'): MemoryAsset {
    const existing = this.requireMutable(id);
    if (existing.status === 'forgotten') return existing;
    const now = Date.now();
    const next: MemoryAsset = {
      ...existing,
      status: 'forgotten',
      forgottenAt: now,
      currentVersion: existing.currentVersion + 1,
      updatedAt: now,
    };
    const transaction = this.database.transaction(() => {
      this.writeAsset(next);
      this.insertVersion(next, actor, reason);
      this.insertAudit(id, 'forget', actor, {
        reason,
        fromVersion: existing.currentVersion,
        toVersion: next.currentVersion,
      });
    });
    transaction();
    this.emitChanged(next, actor, 'tombstone');
    return next;
  }

  restore(id: string, actor = 'user'): MemoryAsset {
    const existing = this.requireAsset(id);
    if (existing.status !== 'forgotten') return existing;
    const next: MemoryAsset = {
      ...existing,
      status: 'active',
      forgottenAt: null,
      currentVersion: existing.currentVersion + 1,
      updatedAt: Date.now(),
    };
    const transaction = this.database.transaction(() => {
      this.writeAsset(next);
      this.insertVersion(next, actor, 'Restored forgotten memory asset');
      this.insertAudit(id, 'restore', actor, {
        fromVersion: existing.currentVersion,
        toVersion: next.currentVersion,
      });
    });
    transaction();
    this.emitChanged(next, actor);
    return next;
  }

  purge(id: string, actor = 'user', reason = 'Permanently purged by user'): MemoryPurgeResult {
    const existing = this.requireAsset(id);
    if (existing.locked) throw new Error('Unlock the memory asset before purging it');
    if (existing.status !== 'forgotten') {
      throw new Error('Only a forgotten memory asset can be permanently purged');
    }
    const purgedAt = Date.now();
    const transaction = this.database.transaction(() => {
      this.database.prepare('DELETE FROM memory_assets WHERE id = ?').run(id);
      this.insertAudit(null, 'purge', actor, {
        purgedAssetId: id,
        title: existing.title,
        type: existing.type,
        lastVersion: existing.currentVersion,
        contentHash: existing.contentHash,
        reason,
      });
    });
    transaction();
    return { id, purged: true, purgedAt };
  }

  expire(id: string, actor = 'auto-dream', reason = 'Validity period ended'): MemoryAsset {
    const existing = this.requireMutable(id);
    if (existing.status === 'expired') return existing;
    const expired = this.update(id, {
      status: 'expired',
      actor,
      changeReason: reason,
    });
    this.insertAudit(id, 'expire', actor, { reason, version: expired.currentVersion });
    return expired;
  }

  supersede(
    id: string,
    supersededBy: string,
    actor = 'auto-dream',
    reason = 'Superseded by consolidated memory'
  ): MemoryAsset {
    const existing = this.requireMutable(id);
    if (existing.status === 'superseded' && existing.supersededBy === supersededBy) return existing;
    const superseded = this.update(id, {
      status: 'superseded',
      supersededBy,
      actor,
      changeReason: reason,
    });
    this.insertAudit(id, 'supersede', actor, {
      reason,
      supersededBy,
      version: superseded.currentVersion,
    });
    return superseded;
  }

  markUsed(ids: string[], actor = 'runtime'): void {
    const uniqueIds = [...new Set(ids.filter(Boolean))];
    if (!uniqueIds.length) return;
    const now = Date.now();
    const update = this.database.prepare(
      "UPDATE memory_assets SET last_used_at = ? WHERE id = ? AND status = 'active'"
    );
    const transaction = this.database.transaction(() => {
      for (const id of uniqueIds) {
        const result = update.run(now, id);
        if (result.changes > 0) this.insertAudit(id, 'use', actor, {});
      }
    });
    transaction();
  }

  applySyncedSnapshot(snapshot: MemoryAsset, actor = 'sync'): MemoryAsset {
    const existing = this.get(snapshot.id);
    if (!existing) {
      const created = this.create({
        id: snapshot.id,
        externalKey: snapshot.externalKey,
        type: snapshot.type,
        level: snapshot.level,
        scope: snapshot.scope,
        ownerId: snapshot.ownerId,
        workspaceKey: snapshot.workspaceKey,
        agentId: snapshot.agentId,
        status: snapshot.status,
        title: snapshot.title,
        content: snapshot.content,
        summary: snapshot.summary,
        confidence: snapshot.confidence,
        sensitivity: snapshot.sensitivity,
        validFrom: snapshot.validFrom,
        validTo: snapshot.validTo,
        sourceRefs: snapshot.sourceRefs,
        tags: snapshot.tags,
        metadata: snapshot.metadata,
        locked: snapshot.locked,
        actor,
        changeReason: 'Imported synced memory asset',
        createdAt: snapshot.createdAt,
      });
      if (snapshot.currentVersion <= 1) return created;
      const imported = { ...snapshot };
      const transaction = this.database.transaction(() => {
        this.writeAsset(imported);
        this.insertVersion(imported, actor, 'Imported synced memory version');
        this.insertAudit(snapshot.id, 'sync', actor, {
          fromVersion: 1,
          toVersion: snapshot.currentVersion,
        });
      });
      transaction();
      return imported;
    }

    if (snapshot.currentVersion <= existing.currentVersion) return existing;
    const next: MemoryAsset = {
      ...snapshot,
      createdAt: existing.createdAt,
      lastUsedAt: existing.lastUsedAt,
    };
    const transaction = this.database.transaction(() => {
      this.writeAsset(next);
      this.insertVersion(next, actor, 'Applied synced memory version');
      this.insertAudit(snapshot.id, 'sync', actor, {
        fromVersion: existing.currentVersion,
        toVersion: next.currentVersion,
      });
    });
    transaction();
    return next;
  }

  resolveSyncConflictSnapshot(snapshot: MemoryAsset, actor = 'user'): MemoryAsset {
    const existing = this.get(snapshot.id);
    if (!existing) return this.applySyncedSnapshot(snapshot, actor);
    const next: MemoryAsset = {
      ...snapshot,
      currentVersion: existing.currentVersion + 1,
      createdAt: existing.createdAt,
      updatedAt: Date.now(),
      lastUsedAt: existing.lastUsedAt,
      contentHash: hashAsset(snapshot.title, snapshot.content, snapshot.summary),
    };
    const transaction = this.database.transaction(() => {
      this.writeAsset(next);
      this.insertVersion(next, actor, 'Resolved memory sync conflict');
      this.insertAudit(snapshot.id, 'sync', actor, {
        resolution: 'manual',
        fromVersion: existing.currentVersion,
        toVersion: next.currentVersion,
      });
    });
    transaction();
    return next;
  }

  listVersions(assetId: string): MemoryAssetVersion[] {
    const rows = this.database
      .prepare('SELECT * FROM memory_asset_versions WHERE asset_id = ? ORDER BY version DESC')
      .all(assetId) as VersionRow[];
    return rows.map(versionFromRow);
  }

  rollback(assetId: string, version: number, actor = 'user'): MemoryAsset {
    const target = this.database
      .prepare('SELECT * FROM memory_asset_versions WHERE asset_id = ? AND version = ?')
      .get(assetId, version) as VersionRow | undefined;
    if (!target) throw new Error(`Memory asset version not found: ${assetId}@${version}`);
    const existing = this.requireMutable(assetId);
    const snapshot = versionFromRow(target);
    const next: MemoryAsset = {
      ...existing,
      externalKey: snapshot.externalKey,
      type: snapshot.type,
      level: snapshot.level,
      scope: snapshot.scope,
      ownerId: snapshot.ownerId,
      workspaceKey: snapshot.workspaceKey,
      agentId: snapshot.agentId,
      status: snapshot.status,
      title: snapshot.title,
      content: snapshot.content,
      summary: snapshot.summary,
      confidence: snapshot.confidence,
      sensitivity: snapshot.sensitivity,
      validFrom: snapshot.validFrom,
      validTo: snapshot.validTo,
      sourceRefs: snapshot.sourceRefs,
      tags: snapshot.tags,
      metadata: snapshot.metadata,
      locked: snapshot.locked,
      forgottenAt: snapshot.forgottenAt,
      supersededBy: snapshot.supersededBy,
      currentVersion: existing.currentVersion + 1,
      contentHash: snapshot.contentHash,
      updatedAt: Date.now(),
    };
    const reason = `Rolled back to version ${version}`;
    const transaction = this.database.transaction(() => {
      this.writeAsset(next);
      this.insertVersion(next, actor, reason);
      this.insertAudit(assetId, 'rollback', actor, {
        targetVersion: version,
        fromVersion: existing.currentVersion,
        toVersion: next.currentVersion,
      });
    });
    transaction();
    this.emitChanged(next, actor);
    return next;
  }

  listAudit(assetId?: string, limit = 200): MemoryAuditEvent[] {
    const bounded = Math.max(1, Math.min(1000, limit));
    const rows = (
      assetId
        ? this.database
            .prepare(
              'SELECT * FROM memory_audit_events WHERE asset_id = ? ORDER BY created_at DESC LIMIT ?'
            )
            .all(assetId, bounded)
        : this.database
            .prepare('SELECT * FROM memory_audit_events ORDER BY created_at DESC LIMIT ?')
            .all(bounded)
    ) as AuditRow[];
    return rows.map((row) => ({
      id: row.id,
      assetId: row.asset_id,
      action: row.action,
      actor: row.actor,
      details: parseJson<Record<string, unknown>>(row.details, {}),
      createdAt: row.created_at,
    }));
  }

  recordAudit(
    assetId: string,
    action: MemoryAuditAction,
    actor: string,
    details: Record<string, unknown>
  ): void {
    this.requireAsset(assetId);
    this.insertAudit(assetId, action, actor, details);
  }

  getOverview(): MemoryAssetOverview {
    const rows = this.database
      .prepare('SELECT type, level, scope, status, locked, updated_at FROM memory_assets')
      .all() as Array<
      Pick<AssetRow, 'type' | 'level' | 'scope' | 'status' | 'locked' | 'updated_at'>
    >;
    const overview: MemoryAssetOverview = {
      total: rows.length,
      active: 0,
      candidate: 0,
      locked: 0,
      forgotten: 0,
      expired: 0,
      byLevel: { L0: 0, L1: 0, L2: 0, L3: 0 },
      byType: {},
      byScope: {},
      latestUpdatedAt: null,
    };
    for (const row of rows) {
      if (row.status === 'active') overview.active += 1;
      if (row.status === 'candidate') overview.candidate += 1;
      if (row.status === 'forgotten') overview.forgotten += 1;
      if (row.status === 'expired') overview.expired += 1;
      if (row.locked === 1) overview.locked += 1;
      overview.byLevel[row.level] += 1;
      overview.byType[row.type] = (overview.byType[row.type] || 0) + 1;
      overview.byScope[row.scope] = (overview.byScope[row.scope] || 0) + 1;
      overview.latestUpdatedAt = Math.max(overview.latestUpdatedAt || 0, row.updated_at);
    }
    return overview;
  }

  runMigration(
    migrationKey: string,
    migrate: (helpers: {
      upsert: (input: MemoryAssetCreateInput) => { asset: MemoryAsset; created: boolean };
    }) => void
  ): MemoryMigrationReport {
    const existing = this.getMigration(migrationKey);
    if (existing?.status === 'completed') return existing;
    const id = existing?.id || randomUUID();
    const startedAt = Date.now();
    let imported = 0;
    let updated = 0;
    let skipped = 0;
    this.database
      .prepare(
        `
        INSERT INTO memory_migrations (
          id, migration_key, status, imported, updated, skipped, error, started_at, completed_at
        ) VALUES (?, ?, 'running', 0, 0, 0, NULL, ?, NULL)
        ON CONFLICT(migration_key) DO UPDATE SET
          status = 'running', error = NULL, started_at = excluded.started_at, completed_at = NULL
      `
      )
      .run(id, migrationKey, startedAt);
    try {
      const transaction = this.database.transaction(() => {
        migrate({
          upsert: (input) => {
            const before = input.externalKey ? this.getByExternalKey(input.externalKey) : null;
            const result = this.upsertByExternalKey(input);
            if (result.created) imported += 1;
            else if (before && before.contentHash !== result.asset.contentHash) updated += 1;
            else skipped += 1;
            return result;
          },
        });
      });
      transaction();
      const completedAt = Date.now();
      this.database
        .prepare(
          `
          UPDATE memory_migrations
          SET status = 'completed', imported = ?, updated = ?, skipped = ?, completed_at = ?
          WHERE migration_key = ?
        `
        )
        .run(imported, updated, skipped, completedAt, migrationKey);
      this.insertAudit(null, 'migrate', 'migration', {
        migrationKey,
        imported,
        updated,
        skipped,
      });
      return this.getMigration(migrationKey)!;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.database
        .prepare(
          `
          UPDATE memory_migrations SET status = 'failed', error = ?, completed_at = ?
          WHERE migration_key = ?
        `
        )
        .run(message, Date.now(), migrationKey);
      throw error;
    }
  }

  getMigration(migrationKey: string): MemoryMigrationReport | null {
    const row = this.database
      .prepare('SELECT * FROM memory_migrations WHERE migration_key = ?')
      .get(migrationKey) as MigrationRow | undefined;
    return row ? migrationFromRow(row) : null;
  }

  private requireAsset(id: string): MemoryAsset {
    const asset = this.get(id);
    if (!asset) throw new Error(`Memory asset not found: ${id}`);
    return asset;
  }

  private requireMutable(id: string): MemoryAsset {
    const asset = this.requireAsset(id);
    if (asset.locked) throw new Error('Locked memory assets must be unlocked before modification');
    return asset;
  }

  private writeAsset(asset: MemoryAsset): void {
    this.database
      .prepare(
        `
        UPDATE memory_assets SET
          type = @type, level = @level, scope = @scope, owner_id = @ownerId,
          workspace_key = @workspaceKey, agent_id = @agentId, status = @status,
          title = @title, content = @content, summary = @summary, confidence = @confidence,
          sensitivity = @sensitivity, valid_from = @validFrom, valid_to = @validTo,
          source_refs = @sourceRefsJson, tags = @tagsJson, metadata = @metadataJson,
          current_version = @currentVersion, content_hash = @contentHash, locked = @lockedValue,
          updated_at = @updatedAt, last_used_at = @lastUsedAt, forgotten_at = @forgottenAt,
          superseded_by = @supersededBy
        WHERE id = @id
      `
      )
      .run({
        ...asset,
        sourceRefsJson: JSON.stringify(asset.sourceRefs),
        tagsJson: JSON.stringify(asset.tags),
        metadataJson: JSON.stringify(asset.metadata),
        lockedValue: asset.locked ? 1 : 0,
      });
  }

  private insertVersion(asset: MemoryAsset, actor: string, changeReason: string): void {
    this.database
      .prepare(
        `
        INSERT INTO memory_asset_versions (
          id, asset_id, version, external_key, type, level, scope, owner_id, workspace_key,
          agent_id, status, title, content, summary, confidence, sensitivity, valid_from,
          valid_to, source_refs, tags, metadata, locked, forgotten_at, superseded_by,
          change_reason, actor, content_hash, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
      )
      .run(
        randomUUID(),
        asset.id,
        asset.currentVersion,
        asset.externalKey ?? null,
        asset.type,
        asset.level,
        asset.scope,
        asset.ownerId,
        asset.workspaceKey ?? null,
        asset.agentId ?? null,
        asset.status,
        asset.title,
        asset.content,
        asset.summary,
        asset.confidence,
        asset.sensitivity,
        asset.validFrom ?? null,
        asset.validTo ?? null,
        JSON.stringify(asset.sourceRefs),
        JSON.stringify(asset.tags),
        JSON.stringify(asset.metadata),
        asset.locked ? 1 : 0,
        asset.forgottenAt ?? null,
        asset.supersededBy ?? null,
        changeReason,
        actor,
        asset.contentHash,
        asset.updatedAt
      );
  }

  private insertAudit(
    assetId: string | null,
    action: MemoryAuditAction,
    actor: string,
    details: Record<string, unknown>
  ): void {
    this.database
      .prepare(
        `
        INSERT INTO memory_audit_events (id, asset_id, action, actor, details, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `
      )
      .run(randomUUID(), assetId, action, actor, JSON.stringify(details), Date.now());
  }

  private emitChanged(
    asset: MemoryAsset,
    actor: string,
    operation: 'upsert' | 'tombstone' = asset.status === 'forgotten' ? 'tombstone' : 'upsert'
  ): void {
    for (const listener of this.changeListeners) listener({ asset, operation, actor });
  }
}
