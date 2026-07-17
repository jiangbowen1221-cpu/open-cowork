import { describe, expect, it } from 'vitest';

import {
  assertGoalTransition,
  buildGapFingerprint,
  classifyPrematureStop,
  computeRetryDecision,
  recoverGoalStatus,
  updateGoalStall,
} from '../src/main/goal/goal-state-machine';
import type { GoalGap, GoalStatus } from '../src/main/goal/goal-types';

describe('goal state machine', () => {
  it('allows the planned lifecycle and explicit user controls', () => {
    const allowed: Array<[GoalStatus, GoalStatus]> = [
      ['active', 'planning'],
      ['planning', 'executing'],
      ['executing', 'verifying'],
      ['executing', 'repairing'],
      ['verifying', 'repairing'],
      ['repairing', 'verifying'],
      ['verifying', 'completed'],
      ['executing', 'paused'],
      ['paused', 'executing'],
      ['interrupted', 'executing'],
      ['budget_limited', 'executing'],
      ['blocked', 'executing'],
      ['active', 'cancelled'],
    ];

    for (const [from, to] of allowed) {
      expect(() => assertGoalTransition(from, to)).not.toThrow();
    }
  });

  it('does not allow a worker to skip verification or reopen terminal goals', () => {
    expect(() => assertGoalTransition('executing', 'completed')).toThrow(/verif/i);
    expect(() => assertGoalTransition('repairing', 'completed')).toThrow(/verif/i);
    expect(() => assertGoalTransition('completed', 'executing')).toThrow(/terminal/i);
    expect(() => assertGoalTransition('cancelled', 'active')).toThrow(/terminal/i);
  });

  it('recovers in-flight work as interrupted without changing terminal states', () => {
    for (const status of ['active', 'planning', 'executing', 'verifying', 'repairing'] as const) {
      expect(recoverGoalStatus(status)).toBe('interrupted');
    }

    expect(recoverGoalStatus('completed')).toBe('completed');
    expect(recoverGoalStatus('cancelled')).toBe('cancelled');
    expect(recoverGoalStatus('failed')).toBe('failed');
    expect(recoverGoalStatus('paused')).toBe('paused');
  });
});

describe('goal gap convergence', () => {
  const gap = (criterionId: string, summary: string, evidence: string[] = []): GoalGap => ({
    criterionId,
    summary,
    evidence,
    severity: 'blocking',
  });

  it('builds a stable fingerprint independent of gap ordering and wording noise', () => {
    const a = buildGapFingerprint([
      gap('tests', '  Typecheck FAILED  ', ['npm run typecheck']),
      gap('ui', 'Window is BLACK', ['screenshot.png']),
    ]);
    const b = buildGapFingerprint([
      gap('ui', 'window is black', ['screenshot.png']),
      gap('tests', 'typecheck failed', ['npm run typecheck']),
    ]);

    expect(a).toBe(b);
    expect(a).toHaveLength(64);
  });

  it('increments repeated gaps and requests strategy reconstruction at the threshold', () => {
    const gaps = [gap('tests', 'typecheck failed')];
    const first = updateGoalStall(undefined, 0, gaps, 3);
    const second = updateGoalStall(first.fingerprint, first.repeatCount, gaps, 3);
    const third = updateGoalStall(second.fingerprint, second.repeatCount, gaps, 3);

    expect(first.repeatCount).toBe(1);
    expect(second.repeatCount).toBe(2);
    expect(second.shouldReframeStrategy).toBe(false);
    expect(third.repeatCount).toBe(3);
    expect(third.shouldReframeStrategy).toBe(true);
  });

  it('resets the repeated count when the actual gaps change', () => {
    const first = updateGoalStall(undefined, 0, [gap('tests', 'typecheck failed')], 3);
    const changed = updateGoalStall(
      first.fingerprint,
      first.repeatCount,
      [gap('ui', 'dark theme overflows')],
      3
    );

    expect(changed.repeatCount).toBe(1);
    expect(changed.shouldReframeStrategy).toBe(false);
  });
});

describe('goal recovery decisions', () => {
  it('continues past generic model stop language when actionable work remains', () => {
    expect(
      classifyPrematureStop('已经提交，请用户检查。', {
        hasUnmetCriteria: true,
        hasActionableNextStep: true,
        externalBlocker: false,
      })
    ).toEqual({ premature: true, action: 'continue' });

    expect(
      classifyPrematureStop('I cannot continue right now.', {
        hasUnmetCriteria: true,
        hasActionableNextStep: false,
        externalBlocker: true,
      })
    ).toEqual({ premature: false, action: 'block' });
  });

  it('uses bounded exponential retry only for retryable and idempotent operations', () => {
    expect(
      computeRetryDecision({ retryable: true, attempt: 0, maxAttempts: 3, idempotent: true })
    ).toEqual({ retry: true, delayMs: 1_000 });
    expect(
      computeRetryDecision({ retryable: true, attempt: 2, maxAttempts: 3, idempotent: true })
    ).toEqual({ retry: true, delayMs: 4_000 });
    expect(
      computeRetryDecision({ retryable: true, attempt: 3, maxAttempts: 3, idempotent: true })
    ).toEqual({ retry: false, delayMs: 0 });
    expect(
      computeRetryDecision({ retryable: true, attempt: 0, maxAttempts: 3, idempotent: false })
    ).toEqual({ retry: false, delayMs: 0 });
    expect(
      computeRetryDecision({ retryable: false, attempt: 0, maxAttempts: 3, idempotent: true })
    ).toEqual({ retry: false, delayMs: 0 });
  });
});
