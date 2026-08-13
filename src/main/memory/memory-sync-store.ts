import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type {
  MemoryAsset,
  MemoryGrant,
  MemoryGrantPermission,
  MemoryGrantSubjectType,
  MemorySyncChange,
  MemorySyncConflict,
  MemorySyncOperation,
  MemorySyncRun,
} from '../../shared/memory-contracts';

function parseJson<T>(value: string | null, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export class MemorySyncStore {
  readonly deviceId: string;

  constructor(
    private readonly database: Database.Database,
    options: { deviceId?: string } = {}
  ) {
    this.ensureSchema();
    const existing = this.database
      .prepare("SELECT value FROM memory_sync_meta WHERE key = 'device_id'")
      .get() as { value: string } | undefined;
    this.deviceId = existing?.value || options.deviceId || randomUUID();
    this.database
      .prepare("INSERT OR REPLACE INTO memory_sync_meta (key, value) VALUES ('device_id', ?)")
      .run(this.deviceId);
  }

  private ensureSchema(): void {
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS memory_sync_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS memory_grants (
        id TEXT PRIMARY KEY,
        asset_id TEXT NOT NULL,
        subject_type TEXT NOT NULL,
        subject_id TEXT NOT NULL,
        permissions TEXT NOT NULL,
        granted_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        UNIQUE(asset_id, subject_type, subject_id)
      );
      CREATE TABLE IF NOT EXISTS memory_sync_changes (
        id TEXT PRIMARY KEY,
        device_id TEXT NOT NULL,
        sequence INTEGER NOT NULL,
        asset_id TEXT NOT NULL,
        operation TEXT NOT NULL,
        base_version INTEGER NOT NULL,
        asset_version INTEGER NOT NULL,
        content_hash TEXT NOT NULL,
        snapshot TEXT,
        grants TEXT NOT NULL DEFAULT '[]',
        pushed INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        UNIQUE(device_id, sequence)
      );
      CREATE TABLE IF NOT EXISTS memory_sync_conflicts (
        id TEXT PRIMARY KEY,
        asset_id TEXT NOT NULL,
        local_change_id TEXT,
        remote_change_id TEXT NOT NULL UNIQUE,
        local_snapshot TEXT,
        remote_snapshot TEXT,
        reason TEXT NOT NULL,
        status TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        resolved_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS memory_sync_runs (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        pushed INTEGER NOT NULL,
        pulled INTEGER NOT NULL,
        applied INTEGER NOT NULL,
        conflicts INTEGER NOT NULL,
        error TEXT,
        cursor TEXT,
        attempt INTEGER NOT NULL,
        next_retry_at INTEGER,
        started_at INTEGER NOT NULL,
        completed_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_memory_sync_changes_pending
        ON memory_sync_changes(pushed, device_id, sequence);
      CREATE INDEX IF NOT EXISTS idx_memory_sync_changes_asset
        ON memory_sync_changes(asset_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_memory_sync_conflicts_status
        ON memory_sync_conflicts(status, created_at DESC);
    `);
    const changeColumns = this.database
      .prepare('PRAGMA table_info(memory_sync_changes)')
      .all() as Array<{ name: string }>;
    if (!changeColumns.some((column) => column.name === 'grants')) {
      this.database.exec(
        "ALTER TABLE memory_sync_changes ADD COLUMN grants TEXT NOT NULL DEFAULT '[]'"
      );
    }
  }

  createGrant(input: {
    assetId: string;
    subjectType: MemoryGrantSubjectType;
    subjectId: string;
    permissions: MemoryGrantPermission[];
    grantedBy: string;
  }): MemoryGrant {
    const now = Date.now();
    const existing = this.database
      .prepare(
        'SELECT id, created_at FROM memory_grants WHERE asset_id = ? AND subject_type = ? AND subject_id = ?'
      )
      .get(input.assetId, input.subjectType, input.subjectId) as
      | { id: string; created_at: number }
      | undefined;
    const id = existing?.id || randomUUID();
    this.database
      .prepare(
        `
        INSERT INTO memory_grants (
          id, asset_id, subject_type, subject_id, permissions, granted_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(asset_id, subject_type, subject_id) DO UPDATE SET
          permissions = excluded.permissions, granted_by = excluded.granted_by,
          updated_at = excluded.updated_at
      `
      )
      .run(
        id,
        input.assetId,
        input.subjectType,
        input.subjectId,
        JSON.stringify([...new Set(input.permissions)]),
        input.grantedBy,
        existing?.created_at || now,
        now
      );
    return this.listGrants(input.assetId).find((grant) => grant.id === id)!;
  }

  listGrants(assetId: string): MemoryGrant[] {
    const rows = this.database
      .prepare('SELECT * FROM memory_grants WHERE asset_id = ? ORDER BY created_at ASC')
      .all(assetId) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: row.id as string,
      assetId: row.asset_id as string,
      subjectType: row.subject_type as MemoryGrantSubjectType,
      subjectId: row.subject_id as string,
      permissions: parseJson(row.permissions as string, []),
      grantedBy: row.granted_by as string,
      createdAt: row.created_at as number,
      updatedAt: row.updated_at as number,
    }));
  }

  listAllGrants(): MemoryGrant[] {
    const assetIds = this.database
      .prepare('SELECT DISTINCT asset_id FROM memory_grants ORDER BY asset_id ASC')
      .all() as Array<{ asset_id: string }>;
    return assetIds.flatMap((row) => this.listGrants(row.asset_id));
  }

  deleteGrant(id: string): boolean {
    return this.database.prepare('DELETE FROM memory_grants WHERE id = ?').run(id).changes > 0;
  }

  deleteGrantsForAsset(assetId: string): number {
    return this.database.prepare('DELETE FROM memory_grants WHERE asset_id = ?').run(assetId)
      .changes;
  }

  replaceGrants(assetId: string, grants: MemoryGrant[]): boolean {
    const normalized = grants
      .filter((grant) => grant.assetId === assetId)
      .map((grant) => ({
        ...grant,
        permissions: [...new Set(grant.permissions)].sort(),
      }))
      .sort((left, right) => left.id.localeCompare(right.id));
    const current = this.listGrants(assetId)
      .map((grant) => ({ ...grant, permissions: [...grant.permissions].sort() }))
      .sort((left, right) => left.id.localeCompare(right.id));
    if (JSON.stringify(current) === JSON.stringify(normalized)) return false;

    const insert = this.database.prepare(`
      INSERT INTO memory_grants (
        id, asset_id, subject_type, subject_id, permissions, granted_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const transaction = this.database.transaction(() => {
      this.database.prepare('DELETE FROM memory_grants WHERE asset_id = ?').run(assetId);
      for (const grant of normalized) {
        insert.run(
          grant.id,
          assetId,
          grant.subjectType,
          grant.subjectId,
          JSON.stringify(grant.permissions),
          grant.grantedBy,
          grant.createdAt,
          grant.updatedAt
        );
      }
    });
    transaction();
    return true;
  }

  appendLocalChange(input: {
    asset: MemoryAsset;
    operation: MemorySyncOperation;
    contentHash: string;
    now?: number;
  }): MemorySyncChange {
    const sequence = (
      this.database
        .prepare(
          'SELECT COALESCE(MAX(sequence), 0) + 1 AS next FROM memory_sync_changes WHERE device_id = ?'
        )
        .get(this.deviceId) as { next: number }
    ).next;
    const change: MemorySyncChange = {
      id: randomUUID(),
      deviceId: this.deviceId,
      sequence,
      assetId: input.asset.id,
      operation: input.operation,
      baseVersion: Math.max(0, input.asset.currentVersion - 1),
      assetVersion: input.asset.currentVersion,
      contentHash: input.contentHash,
      snapshot: input.asset,
      grants: this.listGrants(input.asset.id),
      createdAt: input.now ?? Date.now(),
    };
    this.insertChange(change, false);
    return change;
  }

  insertRemoteChange(change: MemorySyncChange): boolean {
    if (this.hasChange(change.id)) return false;
    this.insertChange(change, true);
    return true;
  }

  hasChange(id: string): boolean {
    return Boolean(this.database.prepare('SELECT 1 FROM memory_sync_changes WHERE id = ?').get(id));
  }

  getChange(id: string): MemorySyncChange | null {
    const row = this.database.prepare('SELECT * FROM memory_sync_changes WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.changeFromRow(row) : null;
  }

  listPendingChanges(limit = 500): MemorySyncChange[] {
    const rows = this.database
      .prepare(
        'SELECT * FROM memory_sync_changes WHERE device_id = ? AND pushed = 0 ORDER BY sequence ASC LIMIT ?'
      )
      .all(this.deviceId, Math.max(1, Math.min(1000, limit))) as Array<Record<string, unknown>>;
    return rows.map((row) => this.changeFromRow(row));
  }

  markPushed(ids: string[]): void {
    const update = this.database.prepare('UPDATE memory_sync_changes SET pushed = 1 WHERE id = ?');
    const transaction = this.database.transaction(() => ids.forEach((id) => update.run(id)));
    transaction();
  }

  getLatestLocalChange(assetId: string): MemorySyncChange | null {
    const row = this.database
      .prepare(
        'SELECT * FROM memory_sync_changes WHERE asset_id = ? AND device_id = ? ORDER BY sequence DESC LIMIT 1'
      )
      .get(assetId, this.deviceId) as Record<string, unknown> | undefined;
    return row ? this.changeFromRow(row) : null;
  }

  getCursor(): string | null {
    const row = this.database
      .prepare("SELECT value FROM memory_sync_meta WHERE key = 'remote_cursor'")
      .get() as { value: string } | undefined;
    return row?.value || null;
  }

  setCursor(cursor: string): void {
    this.database
      .prepare("INSERT OR REPLACE INTO memory_sync_meta (key, value) VALUES ('remote_cursor', ?)")
      .run(cursor);
  }

  createConflict(input: {
    assetId: string;
    localChangeId?: string | null;
    remoteChangeId: string;
    localSnapshot?: MemoryAsset | null;
    remoteSnapshot?: MemoryAsset | null;
    reason: string;
  }): MemorySyncConflict {
    const existing = this.database
      .prepare('SELECT * FROM memory_sync_conflicts WHERE remote_change_id = ?')
      .get(input.remoteChangeId) as Record<string, unknown> | undefined;
    if (existing) return this.conflictFromRow(existing);
    const id = randomUUID();
    const now = Date.now();
    this.database
      .prepare(
        `
        INSERT INTO memory_sync_conflicts (
          id, asset_id, local_change_id, remote_change_id, local_snapshot, remote_snapshot,
          reason, status, created_at, resolved_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, NULL)
      `
      )
      .run(
        id,
        input.assetId,
        input.localChangeId ?? null,
        input.remoteChangeId,
        input.localSnapshot ? JSON.stringify(input.localSnapshot) : null,
        input.remoteSnapshot ? JSON.stringify(input.remoteSnapshot) : null,
        input.reason,
        now
      );
    return this.listConflicts().find((conflict) => conflict.id === id)!;
  }

  listConflicts(status?: MemorySyncConflict['status']): MemorySyncConflict[] {
    const rows = (
      status
        ? this.database
            .prepare(
              'SELECT * FROM memory_sync_conflicts WHERE status = ? ORDER BY created_at DESC'
            )
            .all(status)
        : this.database
            .prepare('SELECT * FROM memory_sync_conflicts ORDER BY created_at DESC')
            .all()
    ) as Array<Record<string, unknown>>;
    return rows.map((row) => this.conflictFromRow(row));
  }

  getConflict(id: string): MemorySyncConflict | null {
    const row = this.database
      .prepare('SELECT * FROM memory_sync_conflicts WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.conflictFromRow(row) : null;
  }

  resolveConflict(id: string, status: 'resolved_local' | 'resolved_remote'): MemorySyncConflict {
    const result = this.database
      .prepare(
        "UPDATE memory_sync_conflicts SET status = ?, resolved_at = ? WHERE id = ? AND status = 'pending'"
      )
      .run(status, Date.now(), id);
    if (result.changes === 0) throw new Error('Memory sync conflict is not pending');
    return this.getConflict(id)!;
  }

  startRun(attempt = 1): MemorySyncRun {
    const run: MemorySyncRun = {
      id: randomUUID(),
      status: 'running',
      pushed: 0,
      pulled: 0,
      applied: 0,
      conflicts: 0,
      error: null,
      cursor: this.getCursor(),
      attempt,
      nextRetryAt: null,
      startedAt: Date.now(),
      completedAt: null,
    };
    this.database
      .prepare(
        `
        INSERT INTO memory_sync_runs (
          id, status, pushed, pulled, applied, conflicts, error, cursor, attempt,
          next_retry_at, started_at, completed_at
        ) VALUES (?, ?, 0, 0, 0, 0, NULL, ?, ?, NULL, ?, NULL)
      `
      )
      .run(run.id, run.status, run.cursor, run.attempt, run.startedAt);
    return run;
  }

  completeRun(id: string, result: Omit<MemorySyncRun, 'id' | 'startedAt'>): MemorySyncRun {
    this.database
      .prepare(
        `
        UPDATE memory_sync_runs SET status = ?, pushed = ?, pulled = ?, applied = ?,
          conflicts = ?, error = ?, cursor = ?, attempt = ?, next_retry_at = ?, completed_at = ?
        WHERE id = ?
      `
      )
      .run(
        result.status,
        result.pushed,
        result.pulled,
        result.applied,
        result.conflicts,
        result.error ?? null,
        result.cursor ?? null,
        result.attempt,
        result.nextRetryAt ?? null,
        result.completedAt ?? Date.now(),
        id
      );
    return this.getRun(id)!;
  }

  listRuns(limit = 50): MemorySyncRun[] {
    const rows = this.database
      .prepare('SELECT * FROM memory_sync_runs ORDER BY started_at DESC LIMIT ?')
      .all(Math.max(1, Math.min(500, limit))) as Array<Record<string, unknown>>;
    return rows.map((row) => this.runFromRow(row));
  }

  private getRun(id: string): MemorySyncRun | null {
    const row = this.database.prepare('SELECT * FROM memory_sync_runs WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.runFromRow(row) : null;
  }

  private insertChange(change: MemorySyncChange, pushed: boolean): void {
    this.database
      .prepare(
        `
        INSERT INTO memory_sync_changes (
          id, device_id, sequence, asset_id, operation, base_version, asset_version,
          content_hash, snapshot, grants, pushed, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
      )
      .run(
        change.id,
        change.deviceId,
        change.sequence,
        change.assetId,
        change.operation,
        change.baseVersion,
        change.assetVersion,
        change.contentHash,
        change.snapshot ? JSON.stringify(change.snapshot) : null,
        JSON.stringify(change.grants || []),
        pushed ? 1 : 0,
        change.createdAt
      );
  }

  private changeFromRow(row: Record<string, unknown>): MemorySyncChange {
    return {
      id: row.id as string,
      deviceId: row.device_id as string,
      sequence: row.sequence as number,
      assetId: row.asset_id as string,
      operation: row.operation as MemorySyncOperation,
      baseVersion: row.base_version as number,
      assetVersion: row.asset_version as number,
      contentHash: row.content_hash as string,
      snapshot: parseJson(row.snapshot as string | null, null),
      grants: parseJson(row.grants as string | null, []),
      createdAt: row.created_at as number,
    };
  }

  private conflictFromRow(row: Record<string, unknown>): MemorySyncConflict {
    return {
      id: row.id as string,
      assetId: row.asset_id as string,
      localChangeId: row.local_change_id as string | null,
      remoteChangeId: row.remote_change_id as string,
      localSnapshot: parseJson(row.local_snapshot as string | null, null),
      remoteSnapshot: parseJson(row.remote_snapshot as string | null, null),
      reason: row.reason as string,
      status: row.status as MemorySyncConflict['status'],
      createdAt: row.created_at as number,
      resolvedAt: row.resolved_at as number | null,
    };
  }

  private runFromRow(row: Record<string, unknown>): MemorySyncRun {
    return {
      id: row.id as string,
      status: row.status as MemorySyncRun['status'],
      pushed: row.pushed as number,
      pulled: row.pulled as number,
      applied: row.applied as number,
      conflicts: row.conflicts as number,
      error: row.error as string | null,
      cursor: row.cursor as string | null,
      attempt: row.attempt as number,
      nextRetryAt: row.next_retry_at as number | null,
      startedAt: row.started_at as number,
      completedAt: row.completed_at as number | null,
    };
  }
}
