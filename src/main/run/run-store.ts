import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import type { AgentFailureCategory } from '../claude/tool-failure-classifier';
import { assertGoalTransition, recoverGoalStatus } from '../goal/goal-state-machine';
import type {
  GoalBudget,
  GoalEvidence,
  GoalEvidenceKind,
  GoalGap,
  GoalPhase,
  GoalPlan,
  GoalRecord,
  GoalStatus,
  GoalStrategy,
} from '../goal/goal-types';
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
  goal_id: string | null;
}

interface AgentGoalRow {
  id: string;
  session_id: string;
  root_run_id: string | null;
  parent_goal_id: string | null;
  recovery_goal_id: string | null;
  evidence_epoch: number;
  objective: string;
  name: string;
  status: GoalStatus;
  phase: GoalPhase;
  current_plan_json: string | null;
  plan_baseline_json: string | null;
  worker_rounds: number;
  verifier_rounds: number;
  gaps_json: string;
  gap_fingerprint: string | null;
  stall_count: number;
  strategy_json: string | null;
  token_limit: number | null;
  tokens_used: number;
  time_limit_ms: number | null;
  elapsed_ms: number;
  max_worker_rounds: number;
  max_verifier_rounds: number;
  current_action: string | null;
  created_at: number;
  updated_at: number;
  completed_at: number | null;
}

interface GoalEvidenceRow {
  id: string;
  goal_id: string;
  kind: GoalEvidenceKind;
  criterion_ids_json: string;
  evidence_epoch: number;
  summary: string;
  source: string;
  hash: string | null;
  passed: number | null;
  metadata_json: string | null;
  created_at: number;
}

interface GoalEventRow {
  id: string;
  goal_id: string;
  event_type: string;
  payload_json: string | null;
  created_at: number;
}

export interface GoalEvent {
  id: string;
  goalId: string;
  type: string;
  payload?: Record<string, unknown>;
  createdAt: string;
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
  goalId?: string | null;
}

export interface CreateGoalInput {
  sessionId: string;
  objective: string;
  name: string;
  rootRunId?: string;
  parentGoalId?: string;
  recoveryGoalId?: string;
  budget?: Partial<
    Pick<GoalBudget, 'tokenLimit' | 'timeLimitMs' | 'maxWorkerRounds' | 'maxVerifierRounds'>
  >;
}

export interface GoalTransitionUpdate {
  phase?: GoalPhase;
  currentAction?: string | null;
}

export interface GoalProgressUpdate {
  rootRunId?: string | null;
  workerRounds?: number;
  verifierRounds?: number;
  gaps?: GoalGap[];
  gapFingerprint?: string | null;
  stallCount?: number;
  strategy?: GoalStrategy | null;
  tokensUsed?: number;
  elapsedMs?: number;
  currentAction?: string | null;
}

export interface AddGoalEvidenceInput {
  kind: GoalEvidenceKind;
  criterionIds?: string[];
  summary: string;
  source: string;
  hash?: string;
  passed?: boolean;
  metadata?: Record<string, unknown>;
}

export interface AddGoalEvidenceOptions {
  expectedEvidenceEpoch?: number;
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

function parseJson<T>(value: string | null, fallback: T): T {
  if (!value) return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function isoTime(value: number): string {
  return new Date(value).toISOString();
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
      goal_id TEXT,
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
    'ALTER TABLE agent_runs ADD COLUMN goal_id TEXT',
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
    CREATE TABLE IF NOT EXISTS agent_goals (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      root_run_id TEXT,
      parent_goal_id TEXT,
      recovery_goal_id TEXT,
      evidence_epoch INTEGER NOT NULL DEFAULT 0,
      objective TEXT NOT NULL,
      name TEXT NOT NULL,
      status TEXT NOT NULL,
      phase TEXT NOT NULL,
      current_plan_json TEXT,
      plan_baseline_json TEXT,
      worker_rounds INTEGER NOT NULL DEFAULT 0,
      verifier_rounds INTEGER NOT NULL DEFAULT 0,
      gaps_json TEXT NOT NULL DEFAULT '[]',
      gap_fingerprint TEXT,
      stall_count INTEGER NOT NULL DEFAULT 0,
      strategy_json TEXT,
      token_limit INTEGER,
      tokens_used INTEGER NOT NULL DEFAULT 0,
      time_limit_ms INTEGER,
      elapsed_ms INTEGER NOT NULL DEFAULT 0,
      max_worker_rounds INTEGER NOT NULL DEFAULT 8,
      max_verifier_rounds INTEGER NOT NULL DEFAULT 8,
      current_action TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      completed_at INTEGER,
      FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE,
      FOREIGN KEY (parent_goal_id) REFERENCES agent_goals(id) ON DELETE SET NULL,
      FOREIGN KEY (recovery_goal_id) REFERENCES agent_goals(id) ON DELETE SET NULL
    )
  `);

  database.exec(`
    CREATE TABLE IF NOT EXISTS goal_events (
      id TEXT PRIMARY KEY,
      goal_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      payload_json TEXT,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (goal_id) REFERENCES agent_goals(id) ON DELETE CASCADE
    )
  `);

  database.exec(`
    CREATE TABLE IF NOT EXISTS goal_evidence (
      id TEXT PRIMARY KEY,
      goal_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      criterion_ids_json TEXT NOT NULL DEFAULT '[]',
      evidence_epoch INTEGER NOT NULL DEFAULT 0,
      summary TEXT NOT NULL,
      source TEXT NOT NULL,
      hash TEXT,
      passed INTEGER,
      metadata_json TEXT,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (goal_id) REFERENCES agent_goals(id) ON DELETE CASCADE
    )
  `);

  try {
    database.exec(
      "ALTER TABLE goal_evidence ADD COLUMN criterion_ids_json TEXT NOT NULL DEFAULT '[]'"
    );
  } catch {
    // Existing or newly-created databases already contain the compatible column.
  }
  for (const statement of [
    'ALTER TABLE agent_goals ADD COLUMN evidence_epoch INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE goal_evidence ADD COLUMN evidence_epoch INTEGER NOT NULL DEFAULT 0',
  ]) {
    try {
      database.exec(statement);
    } catch {
      // Existing or newly-created databases already contain the compatible column.
    }
  }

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

  database.exec(`
    CREATE INDEX IF NOT EXISTS idx_agent_runs_goal_updated
    ON agent_runs(goal_id, updated_at)
  `);

  database.exec(`
    CREATE INDEX IF NOT EXISTS idx_agent_goals_session_status
    ON agent_goals(session_id, status, updated_at)
  `);

  database.exec(`
    CREATE INDEX IF NOT EXISTS idx_goal_events_goal_created
    ON goal_events(goal_id, created_at)
  `);

  database.exec(`
    CREATE INDEX IF NOT EXISTS idx_goal_evidence_goal_created
    ON goal_evidence(goal_id, created_at)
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
      goal_id: input.goalId ?? null,
    };

    this.database
      .prepare(
        `INSERT INTO agent_runs (
          id, session_id, user_message_id, status, phase, model, prompt_preview,
          error_category, error_message, retryable, started_at, updated_at, ended_at,
          task_kind, workflow_phase, workflow_attempt, workflow_summary_json,
          parent_run_id, attempt_number, checkpoint_reason, goal_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
        run.checkpoint_reason,
        run.goal_id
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
      goalId: input.goalId ?? parent.goal_id,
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

  getLatestByGoal(goalId: string): AgentRunRow | undefined {
    return this.database
      .prepare(
        `SELECT * FROM agent_runs
         WHERE goal_id = ?
         ORDER BY updated_at DESC, rowid DESC
         LIMIT 1`
      )
      .get(goalId) as AgentRunRow | undefined;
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

  createGoal(input: CreateGoalInput): GoalRecord {
    const now = Date.now();
    const id = randomUUID();
    this.database
      .prepare(
        `INSERT INTO agent_goals (
          id, session_id, root_run_id, parent_goal_id, recovery_goal_id,
          evidence_epoch, objective, name, status, phase, current_plan_json, plan_baseline_json,
          worker_rounds, verifier_rounds, gaps_json, gap_fingerprint, stall_count,
          strategy_json, token_limit, tokens_used, time_limit_ms, elapsed_ms,
          max_worker_rounds, max_verifier_rounds, current_action,
          created_at, updated_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.sessionId,
        input.rootRunId ?? null,
        input.parentGoalId ?? null,
        input.recoveryGoalId ?? null,
        0,
        input.objective,
        input.name,
        'active',
        'classification',
        null,
        null,
        0,
        0,
        '[]',
        null,
        0,
        null,
        input.budget?.tokenLimit ?? null,
        0,
        input.budget?.timeLimitMs ?? null,
        0,
        input.budget?.maxWorkerRounds ?? 8,
        input.budget?.maxVerifierRounds ?? 8,
        null,
        now,
        now,
        null
      );

    this.addGoalEvent(id, 'goal_created', { objective: input.objective });
    const goal = this.getGoal(id);
    if (!goal) throw new Error(`Failed to create goal: ${id}`);
    return goal;
  }

  getGoal(id: string): GoalRecord | undefined {
    const row = this.database.prepare('SELECT * FROM agent_goals WHERE id = ?').get(id) as
      | AgentGoalRow
      | undefined;
    return row ? this.mapGoal(row) : undefined;
  }

  getActiveGoalBySession(sessionId: string): GoalRecord | undefined {
    const row = this.database
      .prepare(
        `SELECT * FROM agent_goals
         WHERE session_id = ?
           AND status NOT IN ('completed', 'cancelled', 'failed')
         ORDER BY updated_at DESC, rowid DESC
         LIMIT 1`
      )
      .get(sessionId) as AgentGoalRow | undefined;
    return row ? this.mapGoal(row) : undefined;
  }

  getLatestGoalBySession(sessionId: string): GoalRecord | undefined {
    const row = this.database
      .prepare(
        `SELECT * FROM agent_goals
         WHERE session_id = ?
         ORDER BY updated_at DESC, rowid DESC
         LIMIT 1`
      )
      .get(sessionId) as AgentGoalRow | undefined;
    return row ? this.mapGoal(row) : undefined;
  }

  transitionGoal(id: string, status: GoalStatus, update: GoalTransitionUpdate = {}): GoalRecord {
    const existing = this.getGoal(id);
    if (!existing) throw new Error(`Goal not found: ${id}`);
    assertGoalTransition(existing.status, status);
    const now = Date.now();
    this.database
      .prepare(
        `UPDATE agent_goals
         SET status = ?, phase = ?, current_action = ?, updated_at = ?, completed_at = ?
         WHERE id = ?`
      )
      .run(
        status,
        update.phase ?? existing.phase,
        update.currentAction === undefined
          ? (existing.currentAction ?? null)
          : update.currentAction,
        now,
        status === 'completed' ? now : null,
        id
      );
    this.addGoalEvent(id, 'status_changed', {
      from: existing.status,
      to: status,
      phase: update.phase ?? existing.phase,
    });
    return this.getGoal(id) as GoalRecord;
  }

  claimGoalForResume(id: string, update: GoalTransitionUpdate = {}): GoalRecord {
    const existing = this.getGoal(id);
    if (!existing) throw new Error(`Goal not found: ${id}`);
    if (!['paused', 'interrupted', 'blocked', 'budget_limited'].includes(existing.status)) {
      throw new Error(`Goal ${id} is not resumable from status ${existing.status}.`);
    }
    assertGoalTransition(existing.status, 'executing');
    const now = Date.now();
    const result = this.database
      .prepare(
        `UPDATE agent_goals
         SET status = 'executing', phase = ?, current_action = ?,
             evidence_epoch = evidence_epoch + 1, updated_at = ?
         WHERE id = ? AND status = ?`
      )
      .run(
        update.phase ?? 'execution',
        update.currentAction === undefined
          ? (existing.currentAction ?? null)
          : update.currentAction,
        now,
        id,
        existing.status
      );
    if (result.changes !== 1) {
      throw new Error(`Goal ${id} is not resumable because another request already claimed it.`);
    }
    this.addGoalEvent(id, 'goal_resume_claimed', {
      from: existing.status,
      evidenceEpoch: existing.evidenceEpoch + 1,
    });
    return this.getGoal(id) as GoalRecord;
  }

  updateGoalProgress(id: string, update: GoalProgressUpdate): GoalRecord {
    const existing = this.getGoal(id);
    if (!existing) throw new Error(`Goal not found: ${id}`);
    this.database
      .prepare(
        `UPDATE agent_goals
         SET root_run_id = ?, worker_rounds = ?, verifier_rounds = ?, gaps_json = ?,
             gap_fingerprint = ?, stall_count = ?, strategy_json = ?, tokens_used = ?,
             elapsed_ms = ?, current_action = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        update.rootRunId === undefined ? (existing.rootRunId ?? null) : update.rootRunId,
        update.workerRounds ?? existing.workerRounds,
        update.verifierRounds ?? existing.verifierRounds,
        JSON.stringify(update.gaps ?? existing.gaps),
        update.gapFingerprint === undefined
          ? (existing.gapFingerprint ?? null)
          : update.gapFingerprint,
        update.stallCount ?? existing.stallCount,
        update.strategy === undefined
          ? existing.strategy
            ? JSON.stringify(existing.strategy)
            : null
          : update.strategy
            ? JSON.stringify(update.strategy)
            : null,
        update.tokensUsed ?? existing.budget.tokensUsed,
        update.elapsedMs ?? existing.budget.elapsedMs,
        update.currentAction === undefined
          ? (existing.currentAction ?? null)
          : update.currentAction,
        Date.now(),
        id
      );
    return this.getGoal(id) as GoalRecord;
  }

  extendGoalBudget(
    id: string,
    additional: { workerRounds: number; verifierRounds: number }
  ): GoalRecord {
    const existing = this.getGoal(id);
    if (!existing) throw new Error(`Goal not found: ${id}`);
    const workerRounds = Math.max(0, Math.floor(additional.workerRounds));
    const verifierRounds = Math.max(0, Math.floor(additional.verifierRounds));
    this.database
      .prepare(
        `UPDATE agent_goals
         SET max_worker_rounds = max_worker_rounds + ?,
             max_verifier_rounds = max_verifier_rounds + ?,
             updated_at = ?
         WHERE id = ?`
      )
      .run(workerRounds, verifierRounds, Date.now(), id);
    this.addGoalEvent(id, 'budget_extended', { workerRounds, verifierRounds });
    return this.getGoal(id) as GoalRecord;
  }

  saveGoalPlan(id: string, plan: GoalPlan, options: { freezeBaseline?: boolean } = {}): GoalRecord {
    const row = this.database.prepare('SELECT * FROM agent_goals WHERE id = ?').get(id) as
      | AgentGoalRow
      | undefined;
    if (!row) throw new Error(`Goal not found: ${id}`);
    if (options.freezeBaseline && row.plan_baseline_json) {
      throw new Error('The immutable goal plan baseline has already been frozen.');
    }
    const serialized = JSON.stringify(plan);
    this.database
      .prepare(
        `UPDATE agent_goals
         SET current_plan_json = ?,
             plan_baseline_json = CASE WHEN ? = 1 THEN ? ELSE plan_baseline_json END,
             updated_at = ?
         WHERE id = ?`
      )
      .run(serialized, options.freezeBaseline ? 1 : 0, serialized, Date.now(), id);
    this.addGoalEvent(id, options.freezeBaseline ? 'plan_baseline_frozen' : 'plan_updated', {
      title: plan.title,
      deviations: plan.deviations,
    });
    return this.getGoal(id) as GoalRecord;
  }

  recoverInterruptedGoals(): GoalRecord[] {
    const rows = this.database
      .prepare(
        `SELECT * FROM agent_goals
         WHERE status IN ('active', 'planning', 'executing', 'verifying', 'repairing')`
      )
      .all() as AgentGoalRow[];
    const update = this.database.prepare(
      `UPDATE agent_goals
       SET status = ?, current_action = ?, updated_at = ?
       WHERE id = ?`
    );
    const now = Date.now();
    for (const row of rows) {
      update.run(
        recoverGoalStatus(row.status),
        '应用上次退出前任务尚未完成，等待继续并重新核验证据',
        now,
        row.id
      );
      this.addGoalEvent(row.id, 'startup_interrupted', { previousStatus: row.status });
    }
    return rows
      .map((row) => this.getGoal(row.id))
      .filter((goal): goal is GoalRecord => Boolean(goal));
  }

  addGoalEvidence(
    goalId: string,
    input: AddGoalEvidenceInput,
    options: AddGoalEvidenceOptions = {}
  ): GoalEvidence {
    const goal = this.getGoal(goalId);
    if (!goal) throw new Error(`Goal not found: ${goalId}`);
    if (
      options.expectedEvidenceEpoch !== undefined &&
      goal.evidenceEpoch !== options.expectedEvidenceEpoch
    ) {
      throw new Error(
        `Stale evidence epoch for goal ${goalId}: expected ${options.expectedEvidenceEpoch}, current ${goal.evidenceEpoch}.`
      );
    }
    const row: GoalEvidenceRow = {
      id: randomUUID(),
      goal_id: goalId,
      kind: input.kind,
      criterion_ids_json: JSON.stringify(
        [...new Set(input.criterionIds || [])].filter((id) => typeof id === 'string' && id.trim())
      ),
      evidence_epoch: goal.evidenceEpoch,
      summary: input.summary,
      source: input.source,
      hash: input.hash ?? null,
      passed: input.passed === undefined ? null : input.passed ? 1 : 0,
      metadata_json: input.metadata ? JSON.stringify(input.metadata) : null,
      created_at: Date.now(),
    };
    this.database
      .prepare(
        `INSERT INTO goal_evidence (
          id, goal_id, kind, criterion_ids_json, evidence_epoch,
          summary, source, hash, passed, metadata_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        row.id,
        row.goal_id,
        row.kind,
        row.criterion_ids_json,
        row.evidence_epoch,
        row.summary,
        row.source,
        row.hash,
        row.passed,
        row.metadata_json,
        row.created_at
      );
    return this.mapGoalEvidence(row);
  }

  listGoalEvidence(goalId: string, options: { evidenceEpoch?: number } = {}): GoalEvidence[] {
    const rows =
      options.evidenceEpoch === undefined
        ? (this.database
            .prepare(
              `SELECT * FROM goal_evidence
               WHERE goal_id = ?
               ORDER BY created_at ASC, rowid ASC`
            )
            .all(goalId) as GoalEvidenceRow[])
        : (this.database
            .prepare(
              `SELECT * FROM goal_evidence
               WHERE goal_id = ? AND evidence_epoch = ?
               ORDER BY created_at ASC, rowid ASC`
            )
            .all(goalId, options.evidenceEpoch) as GoalEvidenceRow[]);
    return rows.map((row) => this.mapGoalEvidence(row));
  }

  addGoalEvent(goalId: string, type: string, payload?: Record<string, unknown>): GoalEvent {
    const row: GoalEventRow = {
      id: randomUUID(),
      goal_id: goalId,
      event_type: type,
      payload_json: payload ? JSON.stringify(payload) : null,
      created_at: Date.now(),
    };
    this.database
      .prepare(
        `INSERT INTO goal_events (id, goal_id, event_type, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(row.id, row.goal_id, row.event_type, row.payload_json, row.created_at);
    return this.mapGoalEvent(row);
  }

  listGoalEvents(goalId: string): GoalEvent[] {
    const rows = this.database
      .prepare(
        `SELECT * FROM goal_events
         WHERE goal_id = ?
         ORDER BY created_at ASC, rowid ASC`
      )
      .all(goalId) as GoalEventRow[];
    return rows.map((row) => this.mapGoalEvent(row));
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

  private mapGoal(row: AgentGoalRow): GoalRecord {
    const currentPlan = parseJson<GoalPlan | undefined>(row.current_plan_json, undefined);
    const planBaseline = parseJson<GoalPlan | undefined>(row.plan_baseline_json, undefined);
    const strategy = parseJson<GoalStrategy | undefined>(row.strategy_json, undefined);
    return {
      id: row.id,
      sessionId: row.session_id,
      rootRunId: row.root_run_id ?? undefined,
      parentGoalId: row.parent_goal_id ?? undefined,
      recoveryGoalId: row.recovery_goal_id ?? undefined,
      evidenceEpoch: row.evidence_epoch,
      objective: row.objective,
      name: row.name,
      status: row.status,
      phase: row.phase,
      currentPlan,
      planBaseline,
      workerRounds: row.worker_rounds,
      verifierRounds: row.verifier_rounds,
      gaps: parseJson<GoalGap[]>(row.gaps_json, []),
      gapFingerprint: row.gap_fingerprint ?? undefined,
      stallCount: row.stall_count,
      strategy,
      budget: {
        tokenLimit: row.token_limit ?? undefined,
        tokensUsed: row.tokens_used,
        timeLimitMs: row.time_limit_ms ?? undefined,
        elapsedMs: row.elapsed_ms,
        maxWorkerRounds: row.max_worker_rounds,
        maxVerifierRounds: row.max_verifier_rounds,
      },
      currentAction: row.current_action ?? undefined,
      createdAt: isoTime(row.created_at),
      updatedAt: isoTime(row.updated_at),
      completedAt: row.completed_at === null ? undefined : isoTime(row.completed_at),
    };
  }

  private mapGoalEvidence(row: GoalEvidenceRow): GoalEvidence {
    return {
      id: row.id,
      evidenceEpoch: row.evidence_epoch,
      kind: row.kind,
      criterionIds: parseJson<string[]>(row.criterion_ids_json, []),
      summary: row.summary,
      source: row.source,
      hash: row.hash ?? undefined,
      passed: row.passed === null ? undefined : row.passed === 1,
      recordedAt: isoTime(row.created_at),
      metadata: parseJson<Record<string, unknown> | undefined>(row.metadata_json, undefined),
    };
  }

  private mapGoalEvent(row: GoalEventRow): GoalEvent {
    return {
      id: row.id,
      goalId: row.goal_id,
      type: row.event_type,
      payload: parseJson<Record<string, unknown> | undefined>(row.payload_json, undefined),
      createdAt: isoTime(row.created_at),
    };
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
