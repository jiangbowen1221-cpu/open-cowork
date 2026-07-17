import { createHash } from 'node:crypto';

import type { GoalGap, GoalStatus } from './goal-types';

const TERMINAL_STATUSES = new Set<GoalStatus>(['completed', 'cancelled', 'failed']);

const TRANSITIONS: Readonly<Record<GoalStatus, ReadonlySet<GoalStatus>>> = {
  active: new Set(['planning', 'paused', 'cancelled', 'failed']),
  planning: new Set(['executing', 'paused', 'blocked', 'budget_limited', 'cancelled', 'failed']),
  executing: new Set([
    'verifying',
    'repairing',
    'paused',
    'blocked',
    'budget_limited',
    'cancelled',
    'failed',
  ]),
  verifying: new Set([
    'repairing',
    'completed',
    'paused',
    'blocked',
    'budget_limited',
    'cancelled',
    'failed',
  ]),
  repairing: new Set([
    'executing',
    'verifying',
    'paused',
    'blocked',
    'budget_limited',
    'cancelled',
    'failed',
  ]),
  paused: new Set(['planning', 'executing', 'verifying', 'repairing', 'cancelled', 'failed']),
  interrupted: new Set(['planning', 'executing', 'verifying', 'repairing', 'cancelled', 'failed']),
  blocked: new Set(['planning', 'executing', 'repairing', 'cancelled', 'failed']),
  budget_limited: new Set(['planning', 'executing', 'repairing', 'cancelled', 'failed']),
  completed: new Set(),
  cancelled: new Set(),
  failed: new Set(),
};

export function assertGoalTransition(from: GoalStatus, to: GoalStatus): void {
  if (from === to) return;
  if (TERMINAL_STATUSES.has(from)) {
    throw new Error(`Cannot leave terminal goal status "${from}".`);
  }
  if (to === 'completed' && from !== 'verifying') {
    throw new Error('A goal can only be completed by the verification phase.');
  }
  if (!TRANSITIONS[from].has(to)) {
    throw new Error(`Invalid goal status transition from "${from}" to "${to}".`);
  }
}

export function recoverGoalStatus(status: GoalStatus): GoalStatus {
  if (['active', 'planning', 'executing', 'verifying', 'repairing'].includes(status)) {
    return 'interrupted';
  }
  return status;
}

function normalizeFingerprintText(value: string): string {
  return value.trim().toLocaleLowerCase('en-US').replace(/\s+/g, ' ');
}

export function buildGapFingerprint(gaps: readonly GoalGap[]): string {
  const canonical = gaps
    .map((gap) => ({
      criterionId: normalizeFingerprintText(gap.criterionId),
      severity: gap.severity,
      summary: normalizeFingerprintText(gap.summary),
      evidence: gap.evidence.map(normalizeFingerprintText).sort(),
    }))
    .sort((a, b) =>
      `${a.criterionId}\u0000${a.summary}`.localeCompare(`${b.criterionId}\u0000${b.summary}`)
    );

  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export interface GoalStallUpdate {
  fingerprint: string;
  repeatCount: number;
  shouldReframeStrategy: boolean;
}

export function updateGoalStall(
  previousFingerprint: string | undefined,
  previousRepeatCount: number,
  gaps: readonly GoalGap[],
  strategyThreshold = 3
): GoalStallUpdate {
  const fingerprint = buildGapFingerprint(gaps);
  const repeatCount = fingerprint === previousFingerprint ? previousRepeatCount + 1 : 1;
  return {
    fingerprint,
    repeatCount,
    shouldReframeStrategy: gaps.length > 0 && repeatCount >= Math.max(1, strategyThreshold),
  };
}

export interface PrematureStopContext {
  hasUnmetCriteria: boolean;
  hasActionableNextStep: boolean;
  externalBlocker: boolean;
}

export interface PrematureStopDecision {
  premature: boolean;
  action: 'accept' | 'continue' | 'block';
}

const STOP_LANGUAGE =
  /(无法继续|稍后再试|已经提交|请用户检查|cannot continue|try again later|submitted.*check)/i;

export function classifyPrematureStop(
  output: string,
  context: PrematureStopContext
): PrematureStopDecision {
  if (context.externalBlocker && context.hasUnmetCriteria && !context.hasActionableNextStep) {
    return { premature: false, action: 'block' };
  }

  if (context.hasUnmetCriteria && context.hasActionableNextStep && STOP_LANGUAGE.test(output)) {
    return { premature: true, action: 'continue' };
  }

  if (context.hasUnmetCriteria && context.hasActionableNextStep) {
    return { premature: false, action: 'continue' };
  }

  return { premature: false, action: 'accept' };
}

export interface RetryDecisionInput {
  retryable: boolean;
  attempt: number;
  maxAttempts: number;
  idempotent: boolean;
  baseDelayMs?: number;
  maxDelayMs?: number;
}

export interface RetryDecision {
  retry: boolean;
  delayMs: number;
}

export function computeRetryDecision(input: RetryDecisionInput): RetryDecision {
  if (!input.retryable || !input.idempotent || input.attempt >= input.maxAttempts) {
    return { retry: false, delayMs: 0 };
  }

  const baseDelayMs = Math.max(0, input.baseDelayMs ?? 1_000);
  const maxDelayMs = Math.max(baseDelayMs, input.maxDelayMs ?? 30_000);
  return {
    retry: true,
    delayMs: Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, input.attempt)),
  };
}

export function isTerminalGoalStatus(status: GoalStatus): boolean {
  return TERMINAL_STATUSES.has(status);
}
