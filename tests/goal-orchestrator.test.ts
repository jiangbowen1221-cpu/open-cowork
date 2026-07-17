import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GoalOrchestrator } from '../src/main/goal/goal-orchestrator';
import type { GoalPlan, GoalStrategy, GoalVerifierVerdict } from '../src/main/goal/goal-types';
import { AgentRunStore } from '../src/main/run/run-store';

describe('GoalOrchestrator', () => {
  let database: Database.Database;
  let store: AgentRunStore;

  beforeEach(() => {
    database = new Database(':memory:');
    database.exec('CREATE TABLE sessions (id TEXT PRIMARY KEY)');
    database.prepare('INSERT INTO sessions (id) VALUES (?)').run('session-1');
    store = new AgentRunStore(database);
  });

  afterEach(() => database.close());

  it('rejects a worker completion claim, repairs the gap, and completes only after verification', async () => {
    const worker = vi
      .fn()
      .mockResolvedValueOnce({
        output: '全部完成，可以直接交付。',
        summary: '执行者宣称完成',
        evidence: [],
        tokensUsed: 100,
      })
      .mockResolvedValueOnce({
        output: '已真实运行测试并修复。',
        summary: '完成返工',
        evidence: [
          {
            kind: 'test_result' as const,
            summary: '测试通过',
            source: 'npm test',
            passed: true,
          },
        ],
        tokensUsed: 150,
      });
    const verifier = vi
      .fn()
      .mockResolvedValueOnce(verdict(false, ['缺少真实测试输出']))
      .mockResolvedValueOnce(verdict(true));

    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker,
      verifier,
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '实现并真实测试目标运行时',
      name: '目标运行时',
    });

    expect(result.status).toBe('completed');
    expect(result.workerRounds).toBe(2);
    expect(result.verifierRounds).toBe(2);
    expect(worker).toHaveBeenCalledTimes(2);
    expect(worker.mock.calls[1][0].gaps[0].summary).toBe('缺少真实测试输出');
    expect(store.listGoalEvidence(result.id)).toMatchObject([
      { kind: 'test_result', source: 'npm test', passed: true },
    ]);
    expect(store.listGoalEvents(result.id).map((event) => event.type)).toContain(
      'verification_rejected'
    );
  });

  it('does not accept a passing verdict that skipped a required criterion', async () => {
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker: async () => ({
        output: 'done',
        summary: 'done',
        evidence: [],
        tokensUsed: 10,
      }),
      verifier: async () => ({
        passed: true,
        summary: '只检查了部分内容',
        gaps: [],
        checkedCriterionIds: [],
      }),
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '必须真实测试',
      name: '不可假通过',
      maxWorkerRounds: 1,
      maxVerifierRounds: 1,
    });

    expect(result.status).toBe('budget_limited');
    expect(result.gaps[0].summary).toMatch(/未检查/);
  });

  it('does not accept a passing verdict when no real evidence was recorded', async () => {
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker: async () => ({
        output: '我说测试通过了',
        summary: '只有口头声明',
        evidence: [],
        tokensUsed: 10,
      }),
      verifier: async () => verdict(true),
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '必须用真实证据完成',
      name: '证据门槛',
      maxWorkerRounds: 1,
      maxVerifierRounds: 1,
    });

    expect(result.status).toBe('budget_limited');
    expect(result.gaps[0].summary).toMatch(/真实证据/);
  });

  it('does not treat a checkpoint alone as the required test-output evidence', async () => {
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker: async () => ({
        output: '完成',
        summary: '只有工作区检查点',
        evidence: [
          {
            kind: 'checkpoint' as const,
            summary: '已保存检查点',
            source: 'workspace',
            hash: 'abc',
          },
        ],
        tokensUsed: 10,
      }),
      verifier: async () => verdict(true),
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '测试必须真实运行',
      name: '证据类型门槛',
      maxWorkerRounds: 1,
      maxVerifierRounds: 1,
    });

    expect(result.status).toBe('budget_limited');
    expect(result.gaps.map((gap) => gap.summary).join(' ')).toMatch(/测试.*证据|test_result/i);
  });

  it('requires every evidence kind named by one mandatory criterion', async () => {
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => ({
        ...plan(),
        criteria: [
          {
            id: 'tests-and-startup',
            description: '实际运行测试并启动 Electron 确认界面可见',
            kind: 'required',
            evidenceRequired: ['真实测试命令结果', '真实启动输出'],
          },
        ],
      }),
      worker: async () => ({
        output: '只有测试证据',
        summary: '尚未启动应用',
        evidence: [
          {
            kind: 'test_result' as const,
            summary: '测试通过',
            source: 'npm test',
            passed: true,
          },
        ],
        tokensUsed: 10,
      }),
      verifier: async () => ({
        ...verdict(true),
        checkedCriterionIds: ['tests-and-startup'],
      }),
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '测试并真实启动 Electron',
      name: '复合证据门槛',
      maxWorkerRounds: 1,
      maxVerifierRounds: 1,
    });

    expect(result.status).toBe('budget_limited');
    expect(result.gaps.map((gap) => gap.summary).join(' ')).toMatch(/startup_result/);
  });

  it('persists a failed state when planning cannot produce valid structured output', async () => {
    const worker = vi.fn();
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => {
        throw new Error('Model returned invalid structured JSON after bounded retry');
      },
      worker,
      verifier: async () => verdict(true),
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '规划失败也要可恢复地记录',
      name: '规划失败',
    });

    expect(result.status).toBe('failed');
    expect(result.currentAction).toMatch(/计划器/);
    expect(worker).not.toHaveBeenCalled();
    expect(store.listGoalEvents(result.id).map((event) => event.type)).toContain('planner_failed');
  });

  it('cannot complete when the isolated verifier fails after bounded retries', async () => {
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker: async () => ({
        output: 'done',
        summary: 'done',
        evidence: [
          {
            kind: 'test_result' as const,
            summary: '测试通过',
            source: 'npm test',
            passed: true,
          },
        ],
        tokensUsed: 10,
      }),
      verifier: async () => {
        throw new Error('Invalid verifier verdict after bounded retry');
      },
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '验收失败不能完成',
      name: '验收失败',
    });

    expect(result.status).toBe('failed');
    expect(result.currentAction).toMatch(/验收器/);
    expect(store.listGoalEvents(result.id).map((event) => event.type)).toContain('verifier_failed');
  });

  it('does not accept a passing verdict while the latest real test evidence is failing', async () => {
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker: async () => ({
        output: '测试失败但我认为可以完成',
        summary: '错误完成声明',
        evidence: [
          {
            kind: 'test_result',
            summary: '测试失败',
            source: 'npm test',
            passed: false,
          },
        ],
        tokensUsed: 10,
      }),
      verifier: async () => verdict(true),
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '测试必须通过',
      name: '失败证据门槛',
      maxWorkerRounds: 1,
      maxVerifierRounds: 1,
    });

    expect(result.status).toBe('budget_limited');
    expect(result.gaps[0].summary).toMatch(/失败证据/);
  });

  it('triggers a strategy reframe after the same gap repeats', async () => {
    const strategist = vi.fn(async () => strategy());
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker: async () => ({
        output: '尝试完成',
        summary: '仍未解决',
        evidence: [],
        tokensUsed: 10,
      }),
      verifier: async () => verdict(false, ['Electron 仍未真实启动']),
      strategist,
      strategyThreshold: 2,
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '启动 Electron',
      name: '启动验证',
      maxWorkerRounds: 2,
      maxVerifierRounds: 2,
    });

    expect(strategist).toHaveBeenCalledTimes(1);
    expect(result.strategy?.changedApproach).toEqual(['改用真实入口验证']);
    expect(result.status).toBe('budget_limited');
  });

  it('stops before another worker write when the user cancels', async () => {
    let goalId = '';
    const worker = vi.fn(async ({ goal }: { goal: { id: string } }) => {
      goalId = goal.id;
      store.transitionGoal(goal.id, 'cancelled');
      return { output: 'cancelled', summary: 'cancelled', evidence: [], tokensUsed: 0 };
    });
    const verifier = vi.fn(async () => verdict(true));
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker,
      verifier,
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '可取消目标',
      name: '取消目标',
    });

    expect(goalId).toBe(result.id);
    expect(result.status).toBe('cancelled');
    expect(worker).toHaveBeenCalledTimes(1);
    expect(verifier).not.toHaveBeenCalled();
  });

  it('resumes the same interrupted goal without replacing its immutable baseline', async () => {
    const existing = store.createGoal({
      sessionId: 'session-1',
      objective: '恢复原始目标',
      name: '恢复目标',
    });
    store.transitionGoal(existing.id, 'planning');
    store.saveGoalPlan(existing.id, plan(), { freezeBaseline: true });
    store.transitionGoal(existing.id, 'executing');
    store.recoverInterruptedGoals();
    const planner = vi.fn(async () => plan());
    const worker = vi.fn(async () => ({
      output: '已恢复并完成真实测试',
      summary: '恢复完成',
      evidence: [
        {
          kind: 'test_result' as const,
          summary: '恢复测试通过',
          source: 'npm test',
          passed: true,
        },
      ],
      tokensUsed: 20,
    }));
    const verifier = vi.fn(async () => verdict(true));
    const orchestrator = new GoalOrchestrator({
      store,
      planner,
      worker,
      verifier,
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '继续未完成目标：恢复原始目标',
      name: '恢复目标',
      goalId: existing.id,
    });

    expect(result.id).toBe(existing.id);
    expect(result.status).toBe('completed');
    expect(result.planBaseline).toEqual(plan());
    expect(planner).not.toHaveBeenCalled();
    expect(worker.mock.calls[0][0].objective).toBe('恢复原始目标');
    expect(verifier.mock.calls[0][0].objective).toBe('恢复原始目标');
  });

  it('passes the real workspace diff from the worker to the isolated verifier', async () => {
    const verifier = vi.fn(async () => verdict(true));
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker: async () => ({
        output: 'done',
        summary: 'done',
        evidence: [
          {
            kind: 'test_result' as const,
            summary: '测试通过',
            source: 'npm test',
            passed: true,
          },
        ],
        workspaceDiff: 'diff --git a/src/a.ts b/src/a.ts',
        tokensUsed: 10,
      }),
      verifier,
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '读取真实差异',
      name: '差异验收',
    });

    expect(result.status).toBe('completed');
    expect(verifier.mock.calls[0][0].workspaceDiff).toBe('diff --git a/src/a.ts b/src/a.ts');
  });

  it('recovers from a loop-guard stop by feeding a concrete gap into the next worker round', async () => {
    const worker = vi
      .fn()
      .mockRejectedValueOnce(new Error('Stopped: tool-call loop detected'))
      .mockResolvedValueOnce({
        output: '改变方法后完成',
        summary: '已改用新方法',
        evidence: [
          {
            kind: 'test_result',
            summary: '验证通过',
            source: 'npm test',
            passed: true,
          },
        ],
        tokensUsed: 20,
      });
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker,
      verifier: async () => verdict(true),
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '从循环中自救',
      name: '循环恢复',
      maxWorkerRounds: 3,
      maxVerifierRounds: 3,
    });

    expect(result.status).toBe('completed');
    expect(worker).toHaveBeenCalledTimes(2);
    expect(worker.mock.calls[1][0].gaps[0].summary).toMatch(/重复调用/);
    expect(store.listGoalEvents(result.id).map((event) => event.type)).toContain(
      'worker_recovery_requested'
    );
  });

  it('escalates repeated loop guards through correction, replanning, strategy, then pauses', async () => {
    const worker = vi.fn().mockRejectedValue(new Error('Stopped: tool-call loop detected'));
    const strategist = vi.fn(async () => strategy());
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker,
      verifier: async () => verdict(true),
      strategist,
      strategyThreshold: 3,
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '重复失败时必须分层自救并可继续',
      name: '循环分层恢复',
      maxWorkerRounds: 3,
      maxVerifierRounds: 3,
    });

    expect(result.status).toBe('paused');
    expect(result.stallCount).toBe(3);
    expect(result.currentAction).toMatch(/暂停/);
    expect(worker).toHaveBeenCalledTimes(3);
    expect(strategist).toHaveBeenCalledTimes(1);
    const recoveryStages = store
      .listGoalEvents(result.id)
      .filter((event) => event.type === 'worker_recovery_requested')
      .map((event) => event.payload.recoveryStage);
    expect(recoveryStages).toEqual(['correct', 'replan', 'reframe']);
    expect(store.listGoalEvents(result.id).map((event) => event.type)).toContain(
      'goal_paused_after_stall'
    );
  });

  it('stops on non-recoverable worker errors instead of replaying side effects', async () => {
    const worker = vi.fn().mockRejectedValue(new Error('invalid argument: missing --cwd'));
    const verifier = vi.fn(async () => verdict(true));
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker,
      verifier,
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '不能盲目重放',
      name: '错误处理',
    });

    expect(result.status).toBe('blocked');
    expect(worker).toHaveBeenCalledTimes(1);
    expect(verifier).not.toHaveBeenCalled();
  });

  it('uses bounded exponential backoff for transient worker failures', async () => {
    const worker = vi
      .fn()
      .mockRejectedValueOnce(new Error('fetch failed: ECONNRESET'))
      .mockRejectedValueOnce(new Error('fetch failed: ECONNRESET'))
      .mockResolvedValueOnce({
        output: '恢复后完成',
        summary: '恢复后完成',
        evidence: [
          {
            kind: 'test_result' as const,
            summary: '测试通过',
            source: 'npm test',
            passed: true,
          },
        ],
        tokensUsed: 10,
      });
    const wait = vi.fn(async () => undefined);
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker,
      verifier: async () => verdict(true),
      strategist: async () => strategy(),
      wait,
      retryBaseDelayMs: 100,
      maxTransientRetries: 3,
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '临时网络错误后继续',
      name: '有限退避',
      maxWorkerRounds: 4,
      maxVerifierRounds: 4,
    });

    expect(result.status).toBe('completed');
    expect(worker).toHaveBeenCalledTimes(3);
    expect(wait.mock.calls).toEqual([[100], [200]]);
  });

  it('can continue a budget-limited goal with additional persisted rounds', async () => {
    const worker = vi
      .fn()
      .mockResolvedValueOnce({
        output: '第一轮未完成',
        summary: '缺少结果',
        evidence: [],
        tokensUsed: 10,
      })
      .mockResolvedValueOnce({
        output: '第二轮完成',
        summary: '已完成',
        evidence: [
          {
            kind: 'test_result',
            summary: '测试通过',
            source: 'npm test',
            passed: true,
          },
        ],
        tokensUsed: 10,
      });
    const verifier = vi
      .fn()
      .mockResolvedValueOnce(verdict(false, ['第一轮缺口']))
      .mockResolvedValueOnce(verdict(true));
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker,
      verifier,
      strategist: async () => strategy(),
    });

    const limited = await orchestrator.run({
      sessionId: 'session-1',
      objective: '分轮完成',
      name: '预算恢复',
      maxWorkerRounds: 1,
      maxVerifierRounds: 1,
    });
    expect(limited.status).toBe('budget_limited');

    const completed = await orchestrator.run({
      goalId: limited.id,
      sessionId: 'session-1',
      objective: '分轮完成',
      name: '预算恢复',
      maxWorkerRounds: 1,
      maxVerifierRounds: 1,
    });

    expect(completed.status).toBe('completed');
    expect(completed.workerRounds).toBe(2);
    expect(completed.budget.maxWorkerRounds).toBe(2);
  });
});

function plan(): GoalPlan {
  return {
    title: '真实交付计划',
    summary: '以真实入口和测试验收',
    steps: [
      {
        id: 'implement',
        description: '实现功能',
        criterionIds: ['tests'],
        status: 'pending',
      },
    ],
    criteria: [
      {
        id: 'tests',
        description: '实际运行测试并通过',
        kind: 'required',
        evidenceRequired: ['真实命令及退出码'],
      },
    ],
    deviations: [],
  };
}

function verdict(passed: boolean, gaps: string[] = []): GoalVerifierVerdict {
  return {
    passed,
    summary: passed ? '验收通过' : '验收不通过',
    checkedCriterionIds: ['tests'],
    gaps: gaps.map((summary) => ({
      criterionId: 'tests',
      summary,
      evidence: [],
      severity: 'blocking',
    })),
  };
}

function strategy(): GoalStrategy {
  return {
    reason: '同一缺口重复',
    changedApproach: ['改用真实入口验证'],
    nextActions: ['启动应用并记录结果'],
  };
}
