import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AgentRunStore } from '../src/main/run/run-store';
import type { GoalPlan } from '../src/main/goal/goal-types';

describe('AgentRunStore goal persistence', () => {
  let database: Database.Database;
  let store: AgentRunStore;

  beforeEach(() => {
    database = new Database(':memory:');
    database.pragma('foreign_keys = ON');
    database.exec('CREATE TABLE sessions (id TEXT PRIMARY KEY)');
    database.prepare('INSERT INTO sessions (id) VALUES (?)').run('session-1');
    store = new AgentRunStore(database);
  });

  afterEach(() => database.close());

  it('migrates an old agent_runs table without losing old rows', () => {
    database.close();
    database = new Database(':memory:');
    database.exec(`
      CREATE TABLE sessions (id TEXT PRIMARY KEY);
      INSERT INTO sessions (id) VALUES ('session-1');
      CREATE TABLE agent_runs (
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
        ended_at INTEGER
      );
      INSERT INTO agent_runs (
        id, session_id, status, phase, prompt_preview, started_at, updated_at
      ) VALUES ('old-run', 'session-1', 'completed', 'completed', 'legacy', 1, 2);
    `);

    store = new AgentRunStore(database);

    expect(store.get('old-run')).toMatchObject({ id: 'old-run', status: 'completed' });
    const columns = database.prepare('PRAGMA table_info(agent_runs)').all() as Array<{
      name: string;
    }>;
    expect(columns.map((column) => column.name)).toContain('goal_id');
  });

  it('persists the goal lifecycle, budgets, gaps, strategy, and linked runs', () => {
    const goal = store.createGoal({
      sessionId: 'session-1',
      objective: '实现一个可以恢复的长期目标',
      name: '长期目标改造',
      budget: {
        tokenLimit: 100_000,
        timeLimitMs: 3_600_000,
        maxWorkerRounds: 8,
        maxVerifierRounds: 8,
      },
    });

    store.transitionGoal(goal.id, 'planning', {
      phase: 'planning',
      currentAction: '生成验收计划',
    });
    store.updateGoalProgress(goal.id, {
      workerRounds: 2,
      verifierRounds: 1,
      tokensUsed: 5_000,
      elapsedMs: 12_000,
      gaps: [
        {
          criterionId: 'restart',
          summary: '尚未验证重启恢复',
          evidence: [],
          severity: 'blocking',
        },
      ],
      gapFingerprint: 'abc',
      stallCount: 2,
      strategy: {
        reason: '同一缺口重复出现',
        changedApproach: ['改为真实进程重启测试'],
        nextActions: ['关闭并重新启动应用'],
      },
    });

    const run = store.start({
      sessionId: 'session-1',
      prompt: '继续执行',
      goalId: goal.id,
    });

    expect(store.getGoal(goal.id)).toMatchObject({
      id: goal.id,
      objective: '实现一个可以恢复的长期目标',
      status: 'planning',
      phase: 'planning',
      workerRounds: 2,
      verifierRounds: 1,
      gapFingerprint: 'abc',
      stallCount: 2,
      budget: {
        tokenLimit: 100_000,
        tokensUsed: 5_000,
        elapsedMs: 12_000,
      },
    });
    expect(store.get(run.id)?.goal_id).toBe(goal.id);
  });

  it('freezes the first plan baseline while allowing an auditable current plan', () => {
    const goal = store.createGoal({
      sessionId: 'session-1',
      objective: '完成真实验证',
      name: '验收目标',
    });
    const baseline = createPlan('必须真实启动 Electron');
    store.saveGoalPlan(goal.id, baseline, { freezeBaseline: true });

    const revised = createPlan('必须真实启动 Electron，并记录截图');
    revised.deviations = ['增加截图证据，不删除原验收标准'];
    store.saveGoalPlan(goal.id, revised);

    expect(store.getGoal(goal.id)?.planBaseline).toEqual(baseline);
    expect(store.getGoal(goal.id)?.currentPlan).toEqual(revised);
    expect(() =>
      store.saveGoalPlan(goal.id, createPlan('弱化后的标准'), { freezeBaseline: true })
    ).toThrow(/baseline/i);
  });

  it('recovers in-flight goals as interrupted and preserves terminal states', () => {
    const running = store.createGoal({
      sessionId: 'session-1',
      objective: '执行中目标',
      name: '执行中目标',
    });
    store.transitionGoal(running.id, 'planning');
    store.transitionGoal(running.id, 'executing');

    const done = store.createGoal({
      sessionId: 'session-1',
      objective: '已完成目标',
      name: '已完成目标',
    });
    store.transitionGoal(done.id, 'planning');
    store.transitionGoal(done.id, 'executing');
    store.transitionGoal(done.id, 'verifying');
    store.transitionGoal(done.id, 'completed');

    const recovered = store.recoverInterruptedGoals();

    expect(recovered.map((goal) => goal.id)).toContain(running.id);
    expect(store.getGoal(running.id)?.status).toBe('interrupted');
    expect(store.getGoal(done.id)?.status).toBe('completed');
  });

  it('stores immutable evidence and an auditable event stream', () => {
    const goal = store.createGoal({
      sessionId: 'session-1',
      objective: '运行测试',
      name: '测试目标',
    });

    const evidence = store.addGoalEvidence(goal.id, {
      kind: 'test_result',
      summary: '目标状态测试通过',
      source: 'npx vitest run tests/goal-state-machine.test.ts',
      criterionIds: ['criterion-1'],
      passed: true,
      hash: 'sha256:test',
      metadata: { exitCode: 0 },
    });
    store.addGoalEvent(goal.id, 'verification_started', { verifierRound: 1 });

    expect(store.listGoalEvidence(goal.id)).toEqual([evidence]);
    expect(evidence.criterionIds).toEqual(['criterion-1']);
    expect(store.listGoalEvents(goal.id)).toMatchObject([
      {
        goalId: goal.id,
        type: 'goal_created',
      },
      {
        goalId: goal.id,
        type: 'verification_started',
        payload: { verifierRound: 1 },
      },
    ]);
  });

  it('starts a fresh evidence epoch for each claimed resume', () => {
    const goal = store.createGoal({
      sessionId: 'session-1',
      objective: '恢复后重新验证真实产物',
      name: '证据代次',
    });
    store.addGoalEvidence(goal.id, {
      kind: 'artifact',
      criterionIds: ['artifact'],
      summary: '中断前产物存在',
      source: 'dist/result.zip',
      passed: true,
      metadata: { exists: true },
    });
    store.transitionGoal(goal.id, 'planning');
    store.transitionGoal(goal.id, 'executing');
    store.recoverInterruptedGoals();

    const resumed = store.claimGoalForResume(goal.id, {
      phase: 'execution',
      currentAction: '重新核验证据',
    });
    expect(resumed).toMatchObject({ status: 'executing', evidenceEpoch: 1 });
    const fresh = store.addGoalEvidence(goal.id, {
      kind: 'artifact',
      criterionIds: ['artifact'],
      summary: '恢复后产物重新确认存在',
      source: 'dist/result.zip',
      passed: true,
      metadata: { exists: true },
    });

    expect(store.listGoalEvidence(goal.id).map((item) => item.evidenceEpoch)).toEqual([0, 1]);
    expect(store.listGoalEvidence(goal.id, { evidenceEpoch: 1 })).toEqual([fresh]);
    expect(() => store.claimGoalForResume(goal.id)).toThrow(/not resumable/i);
    expect(store.getGoal(goal.id)?.evidenceEpoch).toBe(1);
  });

  it('rejects evidence written by a worker from an older resume epoch', () => {
    const goal = store.createGoal({
      sessionId: 'session-1',
      objective: '拒绝旧执行器跨代写入证据',
      name: '证据代次隔离',
    });
    store.transitionGoal(goal.id, 'planning');
    store.transitionGoal(goal.id, 'executing');
    store.transitionGoal(goal.id, 'paused');
    const resumed = store.claimGoalForResume(goal.id);

    expect(resumed.evidenceEpoch).toBe(1);
    expect(() =>
      store.addGoalEvidence(
        goal.id,
        {
          kind: 'test_result',
          summary: '旧执行器迟到的测试结果',
          source: 'npx vitest run tests/old-worker.test.ts',
          passed: true,
          metadata: { exitCode: 0 },
        },
        { expectedEvidenceEpoch: 0 }
      )
    ).toThrow(/stale evidence epoch/i);
    expect(store.listGoalEvidence(goal.id, { evidenceEpoch: 1 })).toEqual([]);
  });

  it('keeps the latest completed goal visible while active lookup excludes it', () => {
    const goal = store.createGoal({
      sessionId: 'session-1',
      objective: '完成后仍可查看',
      name: '历史目标',
    });
    store.transitionGoal(goal.id, 'planning');
    store.transitionGoal(goal.id, 'executing');
    store.transitionGoal(goal.id, 'verifying');
    store.transitionGoal(goal.id, 'completed');

    expect(store.getActiveGoalBySession('session-1')).toBeUndefined();
    expect(store.getLatestGoalBySession('session-1')?.id).toBe(goal.id);
  });
});

function createPlan(criterion: string): GoalPlan {
  return {
    title: '可靠性计划',
    summary: '以真实证据验收',
    steps: [
      {
        id: 'step-1',
        description: '实现并验证',
        criterionIds: ['criterion-1'],
        status: 'pending',
      },
    ],
    criteria: [
      {
        id: 'criterion-1',
        description: criterion,
        kind: 'required',
        evidenceRequired: ['真实启动输出'],
      },
    ],
    deviations: [],
  };
}
