export const GOAL_STATUSES = [
  'active',
  'planning',
  'executing',
  'verifying',
  'repairing',
  'paused',
  'interrupted',
  'blocked',
  'budget_limited',
  'completed',
  'cancelled',
  'failed',
] as const;

export type GoalStatus = (typeof GOAL_STATUSES)[number];

export type GoalPhase =
  | 'classification'
  | 'planning'
  | 'execution'
  | 'verification'
  | 'repair'
  | 'strategy'
  | 'complete';

export type GoalCriterionKind = 'required' | 'supporting';

export interface GoalAcceptanceCriterion {
  id: string;
  description: string;
  kind: GoalCriterionKind;
  evidenceLocator?: string;
  evidenceRequired: string[];
}

export interface GoalPlanStep {
  id: string;
  description: string;
  criterionIds: string[];
  status: 'pending' | 'in_progress' | 'completed' | 'blocked';
}

export interface GoalPlan {
  title: string;
  summary: string;
  steps: GoalPlanStep[];
  criteria: GoalAcceptanceCriterion[];
  deviations: string[];
}

export interface GoalGap {
  criterionId: string;
  summary: string;
  evidence: string[];
  severity: 'blocking' | 'warning';
}

export type GoalEvidenceKind =
  | 'git_diff'
  | 'changed_file'
  | 'test_result'
  | 'startup_result'
  | 'artifact'
  | 'runtime_trace'
  | 'checkpoint';

export interface GoalEvidence {
  id: string;
  evidenceEpoch: number;
  kind: GoalEvidenceKind;
  criterionIds: string[];
  summary: string;
  source: string;
  hash?: string;
  passed?: boolean;
  recordedAt: string;
  metadata?: Record<string, unknown>;
}

export interface GoalVerifierVerdict {
  passed: boolean;
  summary: string;
  gaps: GoalGap[];
  checkedCriterionIds: string[];
}

export interface GoalStrategy {
  reason: string;
  changedApproach: string[];
  nextActions: string[];
}

export interface GoalBudget {
  tokenLimit?: number;
  tokensUsed: number;
  timeLimitMs?: number;
  elapsedMs: number;
  maxWorkerRounds: number;
  maxVerifierRounds: number;
}

export interface GoalRecord {
  id: string;
  sessionId: string;
  rootRunId?: string;
  parentGoalId?: string;
  recoveryGoalId?: string;
  evidenceEpoch: number;
  objective: string;
  name: string;
  status: GoalStatus;
  phase: GoalPhase;
  currentPlan?: GoalPlan;
  planBaseline?: GoalPlan;
  workerRounds: number;
  verifierRounds: number;
  gaps: GoalGap[];
  gapFingerprint?: string;
  stallCount: number;
  strategy?: GoalStrategy;
  budget: GoalBudget;
  currentAction?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}
