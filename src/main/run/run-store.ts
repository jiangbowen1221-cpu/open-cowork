import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import type { AgentFailureCategory } from '../claude/tool-failure-classifier';
import type { TaskKind, WorkflowPhase } from '../workflow/task-workflow';

export type AgentRunStatus =
  | 'queued'
  | 'running'
  | 'awaiting_permission'
  | 'cancelling'
  | 'interrupted'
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
  task_kind: TaskKind | null;
  workflow_phase: WorkflowPhase | null;
  workflow_attempt: number;
  workflow_summary_json: string | null;
  parent_run_id: string | null;
  attempt_number: number;
  checkpoint_reason: string | null;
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
  taskKind?: TaskKind | null;
  parentRunId?: string | null;
  attemptNumber?: number;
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

export interface UpdateWorkflowInput {
  taskKind?: TaskKind | null;
  workflowPhase?: WorkflowPhase | null;
  workflowAttempt?: number;
  workflowSummary?: unknown;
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
      task_kind TEXT,
      workflow_phase TEXT,
      workflow_attempt INTEGER NOT NULL DEFAULT 0,
      workflow_summary_json TEXT,
      parent_run_id TEXT,
      attempt_number INTEGER NOT NULL DEFAULT 1,
      checkpoint_reason TEXT,
      FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
    )
  `);

  for (const statement of [
    'ALTER TABLE agent_runs ADD COLUMN task_kind TEXT',
    'ALTER TABLE agent_runs ADD COLUMN workflow_phase TEXT',
    'ALTER TABLE agent_runs ADD COLUMN workflow_attempt INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE agent_runs ADD COLUMN workflow_summary_json TEXT',
    'ALTER TABLE agent_runs ADD COLUMN parent_run_id TEXT',
    'ALTER TABLE agent_runs ADD COLUMN attempt_number INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE agent_runs ADD COLUMN checkpoint_reason TEXT',
  ]) {
    try {
      database.exec(statement);
    } catch {
      // Existing installs may already have the column. SQLite has no broad
      // ADD COLUMN IF NOT EXISTS support, so duplicate-column errors are safe.
    }
  }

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

  database.exec(`
    CREATE INDEX IF NOT EXISTS idx_run_snapshots_run_created
    ON run_snapshots(run_id, created_at)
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
      task_kind: input.taskKind ?? null,
      workflow_phase: input.taskKind && input.taskKind !== 'general' ? 'plan' : null,
      workflow_attempt: 0,
      workflow_summary_json: null,
      parent_run_id: input.parentRunId ?? null,
      attempt_number: input.attemptNumber ?? 1,
      checkpoint_reason: 'run_started',
    };

    this.database
      .prepare(
        `INSERT INTO agent_runs (
          id, session_id, user_message_id, status, phase, model, prompt_preview,
          error_category, error_message, retryable, started_at, updated_at, ended_at,
          task_kind, workflow_phase, workflow_attempt, workflow_summary_json,
          parent_run_id, attempt_number, checkpoint_reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
        run.ended_at,
        run.task_kind,
        run.workflow_phase,
        run.workflow_attempt,
        run.workflow_summary_json,
        run.parent_run_id,
        run.attempt_number,
        run.checkpoint_reason
      );

    return run;
  }

  startLinkedAttempt(parentRunId: string, input: StartRunInput): AgentRunRow {
    const parent = this.get(parentRunId);
    if (!parent) throw new Error(`Parent run not found: ${parentRunId}`);
    if (parent.session_id !== input.sessionId) {
      throw new Error('Linked attempt must use the same session as its parent run');
    }
    return this.start({
      ...input,
      parentRunId,
      attemptNumber: parent.attempt_number + 1,
      taskKind: input.taskKind ?? parent.task_kind,
      model: input.model ?? parent.model,
    });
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

  getLatestBySession(sessionId: string): AgentRunRow | undefined {
    return this.database
      .prepare(
        `SELECT * FROM agent_runs
         WHERE session_id = ?
         ORDER BY updated_at DESC, rowid DESC
         LIMIT 1`
      )
      .get(sessionId) as AgentRunRow | undefined;
  }

  recoverInterruptedRuns(): AgentRunRow[] {
    const active = this.database
      .prepare(
        `SELECT * FROM agent_runs
         WHERE status IN ('queued', 'running', 'awaiting_permission', 'cancelling')`
      )
      .all() as AgentRunRow[];
    const now = Date.now();
    const statement = this.database.prepare(
      `UPDATE agent_runs
       SET status = 'interrupted',
           phase = 'interrupted',
           error_message = COALESCE(error_message, 'Application stopped before the run completed'),
           retryable = 1,
           checkpoint_reason = 'startup_recovery',
           updated_at = ?,
           ended_at = ?
       WHERE id = ?`
    );
    for (const run of active) statement.run(now, now, run.id);
    return active.map((run) => this.get(run.id)).filter((run): run is AgentRunRow => Boolean(run));
  }

  checkpoint(id: string, reason: string): void {
    this.database
      .prepare('UPDATE agent_runs SET checkpoint_reason = ?, updated_at = ? WHERE id = ?')
      .run(reason, Date.now(), id);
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

  updateWorkflow(id: string, updates: UpdateWorkflowInput): void {
    const existing = this.get(id);
    if (!existing) return;
    const workflowSummary =
      updates.workflowSummary === undefined
        ? existing.workflow_summary_json
        : JSON.stringify(updates.workflowSummary);

    this.database
      .prepare(
        `UPDATE agent_runs
         SET task_kind = ?,
             workflow_phase = ?,
             workflow_attempt = ?,
             workflow_summary_json = ?,
             updated_at = ?
         WHERE id = ?`
      )
      .run(
        updates.taskKind === undefined ? existing.task_kind : updates.taskKind,
        updates.workflowPhase === undefined ? existing.workflow_phase : updates.workflowPhase,
        updates.workflowAttempt === undefined ? existing.workflow_attempt : updates.workflowAttempt,
        workflowSummary,
        Date.now(),
        id
      );
  }

  complete(id: string): void {
    const now = Date.now();
    this.database
      .prepare(
        `UPDATE agent_runs
         SET status = 'completed', phase = 'completed', checkpoint_reason = 'completed', updated_at = ?, ended_at = ?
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
             checkpoint_reason = 'failed',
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
             checkpoint_reason = 'cancelled',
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
         ORDER BY created_at DESC, rowid DESC
         LIMIT 1`
      )
      .get(sessionId) as AgentRunSnapshotRow | undefined;
    return row ? this.mapSnapshot(row) : undefined;
  }

  getLatestSnapshotByRun(runId: string): AgentRunSnapshot | undefined {
    const row = this.database
      .prepare(
        `SELECT * FROM run_snapshots
         WHERE run_id = ?
         ORDER BY created_at DESC, rowid DESC
         LIMIT 1`
      )
      .get(runId) as AgentRunSnapshotRow | undefined;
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
