import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import type { AgentFailureCategory } from '../claude/tool-failure-classifier';

export type AgentRunStatus =
  | 'queued'
  | 'running'
  | 'awaiting_permission'
  | 'cancelling'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface AgentRunRow {
  id: string;
  session_id: string;
  user_message_id: string | null;
  status: AgentRunStatus;
  phase: string;
  model: string | null;
  prompt_preview: string;
  error_category: AgentFailureCategory | null;
  error_message: string | null;
  retryable: number;
  started_at: number;
  updated_at: number;
  ended_at: number | null;
}

export interface AgentRunSnapshotRow {
  id: string;
  run_id: string;
  session_id: string;
  status: AgentRunStatus;
  snapshot_json: string;
  created_at: number;
}

export interface AgentRunSnapshot {
  id: string;
  runId: string;
  sessionId: string;
  status: AgentRunStatus;
  snapshot: unknown;
  createdAt: number;
}

export interface StartRunInput {
  sessionId: string;
  userMessageId?: string;
  prompt: string;
  model?: string | null;
}

export interface RunFailureInput {
  category: AgentFailureCategory;
  message: string;
  retryable: boolean;
}

export interface SaveSnapshotInput {
  runId: string;
  sessionId: string;
  status: AgentRunStatus;
  snapshot: unknown;
}

function previewPrompt(prompt: string): string {
  return prompt.replace(/\s+/g, ' ').trim().slice(0, 500);
}

export function ensureAgentRunSchema(database: Database.Database): void {
  database.exec(`
    CREATE TABLE IF NOT EXISTS agent_runs (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      user_message_id TEXT,
      status TEXT NOT NULL,
      phase TEXT NOT NULL,
      model TEXT,
      prompt_preview TEXT NOT NULL,
      error_category TEXT,
      error_message TEXT,
      retryable INTEGER NOT NULL DEFAULT 0,
      started_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      ended_at INTEGER,
      FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
    )
  `);

  database.exec(`
    CREATE TABLE IF NOT EXISTS run_snapshots (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL,
      session_id TEXT NOT NULL,
      status TEXT NOT NULL,
      snapshot_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (run_id) REFERENCES agent_runs(id) ON DELETE CASCADE,
      FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
    )
  `);

  database.exec(`
    CREATE INDEX IF NOT EXISTS idx_agent_runs_session_status
    ON agent_runs(session_id, status, updated_at)
  `);

  database.exec(`
    CREATE INDEX IF NOT EXISTS idx_run_snapshots_session_created
    ON run_snapshots(session_id, created_at)
  `);
}

export class AgentRunStore {
  constructor(private readonly database: Database.Database) {
    ensureAgentRunSchema(database);
  }

  start(input: StartRunInput): AgentRunRow {
    const now = Date.now();
    const run: AgentRunRow = {
      id: randomUUID(),
      session_id: input.sessionId,
      user_message_id: input.userMessageId ?? null,
      status: 'running',
      phase: 'queued',
      model: input.model ?? null,
      prompt_preview: previewPrompt(input.prompt),
      error_category: null,
      error_message: null,
      retryable: 0,
      started_at: now,
      updated_at: now,
      ended_at: null,
    };

    this.database
      .prepare(
        `INSERT INTO agent_runs (
          id, session_id, user_message_id, status, phase, model, prompt_preview,
          error_category, error_message, retryable, started_at, updated_at, ended_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        run.id,
        run.session_id,
        run.user_message_id,
        run.status,
        run.phase,
        run.model,
        run.prompt_preview,
        run.error_category,
        run.error_message,
        run.retryable,
        run.started_at,
        run.updated_at,
        run.ended_at
      );

    return run;
  }

  get(id: string): AgentRunRow | undefined {
    return this.database.prepare('SELECT * FROM agent_runs WHERE id = ?').get(id) as
      | AgentRunRow
      | undefined;
  }

  getActiveBySession(sessionId: string): AgentRunRow | undefined {
    return this.database
      .prepare(
        `SELECT * FROM agent_runs
         WHERE session_id = ?
           AND status IN ('queued', 'running', 'awaiting_permission', 'cancelling')
         ORDER BY updated_at DESC
         LIMIT 1`
      )
      .get(sessionId) as AgentRunRow | undefined;
  }

  update(id: string, updates: Partial<Pick<AgentRunRow, 'status' | 'phase' | 'model'>>): void {
    const existing = this.get(id);
    if (!existing) return;
    this.database
      .prepare(
        `UPDATE agent_runs
         SET status = ?, phase = ?, model = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        updates.status ?? existing.status,
        updates.phase ?? existing.phase,
        updates.model ?? existing.model,
        Date.now(),
        id
      );
  }

  complete(id: string): void {
    const now = Date.now();
    this.database
      .prepare(
        `UPDATE agent_runs
         SET status = 'completed', phase = 'completed', updated_at = ?, ended_at = ?
         WHERE id = ?`
      )
      .run(now, now, id);
  }

  fail(id: string, failure: RunFailureInput): void {
    const now = Date.now();
    this.database
      .prepare(
        `UPDATE agent_runs
         SET status = 'failed',
             phase = 'failed',
             error_category = ?,
             error_message = ?,
             retryable = ?,
             updated_at = ?,
             ended_at = ?
         WHERE id = ?`
      )
      .run(failure.category, failure.message, failure.retryable ? 1 : 0, now, now, id);
  }

  cancelActiveBySession(sessionId: string, message = 'Cancelled by user'): AgentRunRow | undefined {
    const active = this.getActiveBySession(sessionId);
    if (!active) return undefined;
    const now = Date.now();
    this.database
      .prepare(
        `UPDATE agent_runs
         SET status = 'cancelled',
             phase = 'cancelled',
             error_category = 'cancelled',
             error_message = ?,
             retryable = 0,
             updated_at = ?,
             ended_at = ?
         WHERE id = ?`
      )
      .run(message, now, now, active.id);
    return this.get(active.id);
  }

  saveSnapshot(input: SaveSnapshotInput): AgentRunSnapshot {
    const row: AgentRunSnapshotRow = {
      id: randomUUID(),
      run_id: input.runId,
      session_id: input.sessionId,
      status: input.status,
      snapshot_json: JSON.stringify(input.snapshot),
      created_at: Date.now(),
    };

    this.database
      .prepare(
        `INSERT INTO run_snapshots (id, run_id, session_id, status, snapshot_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(row.id, row.run_id, row.session_id, row.status, row.snapshot_json, row.created_at);

    return this.mapSnapshot(row);
  }

  getLatestSnapshot(sessionId: string): AgentRunSnapshot | undefined {
    const row = this.database
      .prepare(
        `SELECT * FROM run_snapshots
         WHERE session_id = ?
         ORDER BY created_at DESC
         LIMIT 1`
      )
      .get(sessionId) as AgentRunSnapshotRow | undefined;
    return row ? this.mapSnapshot(row) : undefined;
  }

  private mapSnapshot(row: AgentRunSnapshotRow): AgentRunSnapshot {
    let snapshot: unknown;
    try {
      snapshot = JSON.parse(row.snapshot_json);
    } catch {
      snapshot = {};
    }
    return {
      id: row.id,
      runId: row.run_id,
      sessionId: row.session_id,
      status: row.status,
      snapshot,
      createdAt: row.created_at,
    };
  }
}
