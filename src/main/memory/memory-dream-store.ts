import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type {
  MemoryAssetLevel,
  MemoryAssetScope,
  MemoryAssetType,
  MemoryDreamCandidate,
  MemoryDreamCandidateKind,
  MemoryDreamCandidateQuery,
  MemoryDreamCandidateStatus,
  MemoryDreamRisk,
  MemoryDreamRun,
  MemoryDreamStats,
  MemoryDreamTrigger,
} from '../../shared/memory-contracts';

interface DreamRunRow {
  id: string;
  trigger: MemoryDreamTrigger;
  status: MemoryDreamRun['status'];
  workspace_key: string | null;
  stats: string;
  error: string | null;
  started_at: number;
  completed_at: number | null;
}

interface DreamCandidateRow {
  id: string;
  run_id: string;
  fingerprint: string;
  kind: MemoryDreamCandidateKind;
  status: MemoryDreamCandidateStatus;
  risk: MemoryDreamRisk;
  requires_review: number;
  title: string;
  content: string;
  reason: string;
  confidence: number;
  source_asset_ids: string;
  target_asset_id: string | null;
  proposed_type: MemoryAssetType | null;
  proposed_level: MemoryAssetLevel | null;
  proposed_scope: MemoryAssetScope | null;
  workspace_key: string | null;
  agent_id: string | null;
  metadata: string;
  reviewed_by: string | null;
  reviewed_at: number | null;
  review_note: string | null;
  applied_asset_id: string | null;
  created_at: number;
  updated_at: number;
}

export interface DreamCandidateCreateInput {
  fingerprint: string;
  kind: MemoryDreamCandidateKind;
  risk: MemoryDreamRisk;
  requiresReview: boolean;
  title: string;
  content: string;
  reason: string;
  confidence: number;
  sourceAssetIds?: string[];
  targetAssetId?: string | null;
  proposedType?: MemoryAssetType | null;
  proposedLevel?: MemoryAssetLevel | null;
  proposedScope?: MemoryAssetScope | null;
  workspaceKey?: string | null;
  agentId?: string | null;
  metadata?: Record<string, unknown>;
}

const EMPTY_STATS: MemoryDreamStats = {
  scanned: 0,
  expired: 0,
  protectedSkipped: 0,
  candidatesCreated: 0,
  candidatesReused: 0,
  autoApplied: 0,
};

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function runFromRow(row: DreamRunRow): MemoryDreamRun {
  return {
    id: row.id,
    trigger: row.trigger,
    status: row.status,
    workspaceKey: row.workspace_key,
    stats: parseJson(row.stats, EMPTY_STATS),
    error: row.error,
    startedAt: row.started_at,
    completedAt: row.completed_at,
  };
}

function candidateFromRow(row: DreamCandidateRow): MemoryDreamCandidate {
  return {
    id: row.id,
    runId: row.run_id,
    fingerprint: row.fingerprint,
    kind: row.kind,
    status: row.status,
    risk: row.risk,
    requiresReview: row.requires_review === 1,
    title: row.title,
    content: row.content,
    reason: row.reason,
    confidence: row.confidence,
    sourceAssetIds: parseJson(row.source_asset_ids, []),
    targetAssetId: row.target_asset_id,
    proposedType: row.proposed_type,
    proposedLevel: row.proposed_level,
    proposedScope: row.proposed_scope,
    workspaceKey: row.workspace_key,
    agentId: row.agent_id,
    metadata: parseJson(row.metadata, {}),
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    reviewNote: row.review_note,
    appliedAssetId: row.applied_asset_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class MemoryDreamStore {
  constructor(private readonly database: Database.Database) {
    this.ensureSchema();
  }

  private ensureSchema(): void {
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS memory_dream_runs (
        id TEXT PRIMARY KEY,
        trigger TEXT NOT NULL,
        status TEXT NOT NULL,
        workspace_key TEXT,
        stats TEXT NOT NULL,
        error TEXT,
        started_at INTEGER NOT NULL,
        completed_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS memory_dream_candidates (
        id TEXT PRIMARY KEY,
        run_id TEXT NOT NULL,
        fingerprint TEXT UNIQUE NOT NULL,
        kind TEXT NOT NULL,
        status TEXT NOT NULL,
        risk TEXT NOT NULL,
        requires_review INTEGER NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        reason TEXT NOT NULL,
        confidence REAL NOT NULL,
        source_asset_ids TEXT NOT NULL,
        target_asset_id TEXT,
        proposed_type TEXT,
        proposed_level TEXT,
        proposed_scope TEXT,
        workspace_key TEXT,
        agent_id TEXT,
        metadata TEXT NOT NULL,
        reviewed_by TEXT,
        reviewed_at INTEGER,
        review_note TEXT,
        applied_asset_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY(run_id) REFERENCES memory_dream_runs(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_memory_dream_runs_started
        ON memory_dream_runs(started_at DESC);
      CREATE INDEX IF NOT EXISTS idx_memory_dream_candidates_review
        ON memory_dream_candidates(status, kind, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_memory_dream_candidates_workspace
        ON memory_dream_candidates(workspace_key, status, updated_at DESC);
    `);
  }

  startRun(
    trigger: MemoryDreamTrigger,
    workspaceKey: string | null,
    startedAt = Date.now()
  ): MemoryDreamRun {
    const id = randomUUID();
    this.database
      .prepare(
        `
        INSERT INTO memory_dream_runs (
          id, trigger, status, workspace_key, stats, error, started_at, completed_at
        ) VALUES (?, ?, 'running', ?, ?, NULL, ?, NULL)
      `
      )
      .run(id, trigger, workspaceKey, JSON.stringify(EMPTY_STATS), startedAt);
    return this.getRun(id)!;
  }

  completeRun(id: string, stats: MemoryDreamStats, completedAt = Date.now()): MemoryDreamRun {
    this.database
      .prepare(
        `
        UPDATE memory_dream_runs
        SET status = 'completed', stats = ?, error = NULL, completed_at = ?
        WHERE id = ?
      `
      )
      .run(JSON.stringify(stats), completedAt, id);
    return this.requireRun(id);
  }

  failRun(
    id: string,
    error: string,
    stats: MemoryDreamStats,
    completedAt = Date.now()
  ): MemoryDreamRun {
    this.database
      .prepare(
        `
        UPDATE memory_dream_runs
        SET status = 'failed', stats = ?, error = ?, completed_at = ?
        WHERE id = ?
      `
      )
      .run(JSON.stringify(stats), error, completedAt, id);
    return this.requireRun(id);
  }

  getRun(id: string): MemoryDreamRun | null {
    const row = this.database.prepare('SELECT * FROM memory_dream_runs WHERE id = ?').get(id) as
      | DreamRunRow
      | undefined;
    return row ? runFromRow(row) : null;
  }

  listRuns(limit = 50): MemoryDreamRun[] {
    const bounded = Math.max(1, Math.min(200, limit));
    const rows = this.database
      .prepare('SELECT * FROM memory_dream_runs ORDER BY started_at DESC LIMIT ?')
      .all(bounded) as DreamRunRow[];
    return rows.map(runFromRow);
  }

  upsertCandidate(
    runId: string,
    input: DreamCandidateCreateInput,
    now = Date.now()
  ): { candidate: MemoryDreamCandidate; created: boolean } {
    const existing = this.getCandidateByFingerprint(input.fingerprint);
    if (existing) return { candidate: existing, created: false };
    const id = randomUUID();
    this.database
      .prepare(
        `
        INSERT INTO memory_dream_candidates (
          id, run_id, fingerprint, kind, status, risk, requires_review, title, content,
          reason, confidence, source_asset_ids, target_asset_id, proposed_type, proposed_level,
          proposed_scope, workspace_key, agent_id, metadata, reviewed_by, reviewed_at,
          review_note, applied_asset_id, created_at, updated_at
        ) VALUES (
          ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          NULL, NULL, NULL, NULL, ?, ?
        )
      `
      )
      .run(
        id,
        runId,
        input.fingerprint,
        input.kind,
        input.risk,
        input.requiresReview ? 1 : 0,
        input.title.trim(),
        input.content.trim(),
        input.reason.trim(),
        Math.max(0, Math.min(1, input.confidence)),
        JSON.stringify(input.sourceAssetIds || []),
        input.targetAssetId ?? null,
        input.proposedType ?? null,
        input.proposedLevel ?? null,
        input.proposedScope ?? null,
        input.workspaceKey ?? null,
        input.agentId ?? null,
        JSON.stringify(input.metadata || {}),
        now,
        now
      );
    return { candidate: this.requireCandidate(id), created: true };
  }

  getCandidate(id: string): MemoryDreamCandidate | null {
    const row = this.database
      .prepare('SELECT * FROM memory_dream_candidates WHERE id = ?')
      .get(id) as DreamCandidateRow | undefined;
    return row ? candidateFromRow(row) : null;
  }

  getCandidateByFingerprint(fingerprint: string): MemoryDreamCandidate | null {
    const row = this.database
      .prepare('SELECT * FROM memory_dream_candidates WHERE fingerprint = ?')
      .get(fingerprint) as DreamCandidateRow | undefined;
    return row ? candidateFromRow(row) : null;
  }

  listCandidates(query: MemoryDreamCandidateQuery = {}): MemoryDreamCandidate[] {
    const where: string[] = [];
    const values: unknown[] = [];
    const addIn = (column: string, items: string[] | undefined) => {
      if (!items?.length) return;
      where.push(`${column} IN (${items.map(() => '?').join(', ')})`);
      values.push(...items);
    };
    addIn('status', query.statuses);
    addIn('kind', query.kinds);
    if (query.workspaceKey !== undefined) {
      where.push(query.workspaceKey === null ? 'workspace_key IS NULL' : 'workspace_key = ?');
      if (query.workspaceKey !== null) values.push(query.workspaceKey);
    }
    values.push(Math.max(1, Math.min(500, query.limit ?? 100)));
    const rows = this.database
      .prepare(
        `
        SELECT * FROM memory_dream_candidates
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY updated_at DESC LIMIT ?
      `
      )
      .all(...values) as DreamCandidateRow[];
    return rows.map(candidateFromRow);
  }

  setCandidateReview(
    id: string,
    input: {
      status: MemoryDreamCandidateStatus;
      actor: string;
      note?: string | null;
      appliedAssetId?: string | null;
      now?: number;
    }
  ): MemoryDreamCandidate {
    const now = input.now ?? Date.now();
    this.requireCandidate(id);
    this.database
      .prepare(
        `
        UPDATE memory_dream_candidates
        SET status = ?, reviewed_by = ?, reviewed_at = ?, review_note = ?,
            applied_asset_id = ?, updated_at = ?
        WHERE id = ?
      `
      )
      .run(
        input.status,
        input.actor,
        now,
        input.note ?? null,
        input.appliedAssetId ?? null,
        now,
        id
      );
    return this.requireCandidate(id);
  }

  markApplied(id: string, appliedAssetId: string, actor: string, now = Date.now()) {
    return this.setCandidateReview(id, {
      status: 'applied',
      actor,
      appliedAssetId,
      now,
    });
  }

  private requireRun(id: string): MemoryDreamRun {
    const run = this.getRun(id);
    if (!run) throw new Error(`Memory dream run not found: ${id}`);
    return run;
  }

  private requireCandidate(id: string): MemoryDreamCandidate {
    const candidate = this.getCandidate(id);
    if (!candidate) throw new Error(`Memory dream candidate not found: ${id}`);
    return candidate;
  }
}
