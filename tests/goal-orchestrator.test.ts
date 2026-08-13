import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  expectedGoalEvidenceKinds,
  GoalOrchestrator,
  validateGoalPlan,
  type GoalWorkerResult,
} from '../src/main/goal/goal-orchestrator';
import type { GoalPlan, GoalStrategy, GoalVerifierVerdict } from '../src/main/goal/goal-types';
import { buildAssistantResponseEvidence } from '../src/main/goal/goal-evidence';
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

  it('treats a reply required after tests as response evidence, not another test result', () => {
    expect(
      expectedGoalEvidenceKinds(
        "在测试通过后，系统必须回复确认消息 '长期目标链路正常'。回复内容完全等于该文本。"
      )
    ).toEqual(['runtime_trace']);
  });

  it('rejects overlapping locators that could bind one command to two criteria', () => {
    expect(() =>
      validateGoalPlan({
        title: 'Run tests',
        summary: 'Run two distinct test suites',
        steps: [
          {
            id: 'tests',
            description: 'Run both suites',
            criterionIds: ['base', 'coverage'],
            status: 'pending',
          },
        ],
        criteria: [
          {
            id: 'base',
            description: 'Base tests pass',
            kind: 'required',
            evidenceLocator: 'npx vitest run tests/a.test.ts',
            evidenceRequired: ['test result and exit code'],
          },
          {
            id: 'coverage',
            description: 'Coverage tests pass',
            kind: 'required',
            evidenceLocator: 'npx vitest run tests/a.test.ts --coverage',
            evidenceRequired: ['test result and exit code'],
          },
        ],
        deviations: [],
      })
    ).toThrow(/overlap|prefix/i);
  });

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
            metadata: { exitCode: 0, skipped: false, output: '1 passed' },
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
            metadata: { exitCode: 0, skipped: false, output: '1 passed' },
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

  it('rejects process-only startup evidence without a visible non-black renderer', async () => {
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => ({
        ...plan(),
        criteria: [
          {
            id: 'visible-startup',
            description: '启动 Electron 并确认界面可见且不是黑屏',
            kind: 'required',
            evidenceRequired: ['运行 npm run dev:desktop 并记录真实视觉启动结果'],
          },
        ],
      }),
      worker: async () => ({
        output: '进程已启动',
        summary: '仅确认进程退出码',
        evidence: [
          {
            kind: 'startup_result',
            summary: 'Electron 进程启动',
            source: 'npm run dev:desktop',
            passed: true,
            metadata: { exitCode: 0, skipped: false, output: 'Electron window ready' },
          },
        ],
        tokensUsed: 10,
      }),
      verifier: async () => ({
        passed: true,
        summary: '错误地把进程启动当作界面可见',
        checkedCriterionIds: ['visible-startup'],
        gaps: [],
      }),
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '真实启动并看见 Electron 界面',
      name: '可见启动门槛',
      maxWorkerRounds: 1,
      maxVerifierRounds: 1,
    });

    expect(result.status).toBe('budget_limited');
    expect(result.gaps.map((gap) => gap.summary).join(' ')).toMatch(/startup_result/);
  });

  it('accepts a real passing test summary that explicitly reports zero failures', async () => {
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker: async () => ({
        output: '测试完成',
        summary: '测试通过且零失败',
        evidence: [
          {
            kind: 'test_result',
            summary: '全量测试通过',
            source: 'npx vitest run',
            passed: true,
            metadata: { exitCode: 0, skipped: false, output: 'Tests 0 failed | 10 passed' },
          },
        ],
        tokensUsed: 10,
      }),
      verifier: async () => verdict(true),
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '运行全量测试',
      name: '零失败摘要',
      maxWorkerRounds: 1,
      maxVerifierRounds: 1,
    });

    expect(result.status).toBe('completed');
  });

  it('does not let evidence for one criterion satisfy a different required criterion', async () => {
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => ({
        ...plan(),
        criteria: [
          {
            id: 'unit-tests',
            description: '目标状态单元测试通过',
            kind: 'required',
            evidenceLocator: 'npx vitest run tests/goal-state-machine.test.ts',
            evidenceRequired: ['真实测试命令及退出码'],
          },
          {
            id: 'migration-tests',
            description: '旧数据库迁移测试通过',
            kind: 'required',
            evidenceLocator: 'npx vitest run tests/goal-migration.test.ts',
            evidenceRequired: ['真实测试命令及退出码'],
          },
        ],
      }),
      worker: async () => ({
        output: '只运行了目标状态测试',
        summary: '迁移测试未运行',
        evidence: [
          {
            kind: 'test_result',
            summary: '目标状态测试通过',
            source: 'npx vitest run tests/goal-state-machine.test.ts',
            passed: true,
            criterionIds: ['unit-tests'],
            metadata: { exitCode: 0, skipped: false, output: '1 passed' },
          },
        ],
        tokensUsed: 10,
      }),
      verifier: async () => ({
        passed: true,
        summary: '错误地声称两项都通过',
        gaps: [],
        checkedCriterionIds: ['unit-tests', 'migration-tests'],
      }),
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '两组测试都必须真实通过',
      name: '逐项证据绑定',
      maxWorkerRounds: 1,
      maxVerifierRounds: 1,
    });

    expect(result.status).toBe('budget_limited');
    expect(result.gaps).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ criterionId: 'migration-tests', severity: 'blocking' }),
      ])
    );
  });

  it.each([
    {
      label: 'skipped test',
      evidence: {
        kind: 'test_result' as const,
        summary: '测试命令结束但全部跳过',
        source: 'npx vitest run',
        passed: true,
        criterionIds: ['tests'],
        metadata: { exitCode: 0, skipped: true, output: '8 skipped' },
      },
    },
    {
      label: 'misleading failure output',
      evidence: {
        kind: 'test_result' as const,
        summary: '命令包装器错误标成成功',
        source: 'npm test',
        passed: true,
        criterionIds: ['tests'],
        metadata: { exitCode: 0, skipped: false, output: '1 failed' },
      },
    },
  ])('rejects $label as passing criterion evidence', async ({ evidence }) => {
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker: async () => ({
        output: '完成',
        summary: '完成',
        evidence: [evidence],
        tokensUsed: 10,
      }),
      verifier: async () => verdict(true),
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '测试必须真实通过',
      name: '拒绝假测试证据',
      maxWorkerRounds: 1,
      maxVerifierRounds: 1,
    });

    expect(result.status).toBe('budget_limited');
    expect(result.gaps.map((gap) => gap.summary).join(' ')).toMatch(/证据|失败|跳过/);
  });

  it('rejects an artifact evidence record when the artifact does not exist', async () => {
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => ({
        ...plan(),
        criteria: [
          {
            id: 'installer',
            description: '客户安装包产物必须存在',
            kind: 'required',
            evidenceRequired: ['产物存在性检查'],
          },
        ],
      }),
      worker: async () => ({
        output: '声称安装包已生成',
        summary: '实际路径不存在',
        evidence: [
          {
            kind: 'artifact',
            summary: '客户安装包检查',
            source: 'release/missing-installer.zip',
            passed: true,
            criterionIds: ['installer'],
            metadata: { exists: false },
          },
        ],
        tokensUsed: 10,
      }),
      verifier: async () => ({
        passed: true,
        summary: '错误地接受了不存在的产物',
        gaps: [],
        checkedCriterionIds: ['installer'],
      }),
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '安装包必须真实存在',
      name: '拒绝缺失产物',
      maxWorkerRounds: 1,
      maxVerifierRounds: 1,
    });

    expect(result.status).toBe('budget_limited');
    expect(result.gaps.map((gap) => gap.summary).join(' ')).toMatch(/artifact|产物|证据/i);
  });

  it('falls back to a deterministic precision plan when planning JSON is invalid', async () => {
    const worker = vi.fn(async () => ({
      output: '已按原始要求完成并交付结果',
      summary: '精准模式兜底执行完成',
      evidence: buildAssistantResponseEvidence('已按原始要求完成并交付结果'),
      tokensUsed: 10,
    }));
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => {
        throw new Error('Model returned invalid structured JSON after bounded retry');
      },
      worker,
      verifier: async ({ planBaseline }) => ({
        passed: true,
        summary: '验收通过',
        gaps: [],
        checkedCriterionIds: planBaseline.criteria
          .filter((criterion) => criterion.kind === 'required')
          .map((criterion) => criterion.id),
      }),
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '规划失败也要可恢复地记录',
      name: '规划失败',
    });

    expect(result.status).toBe('completed');
    expect(worker).toHaveBeenCalledTimes(1);
    expect(result.planBaseline?.title).toBe('精准交付计划');
    expect(store.listGoalEvents(result.id).map((event) => event.type)).toContain(
      'planner_fallback_used'
    );
  });

  it('rejects a required criterion that does not name an auditable evidence type', async () => {
    const worker = vi.fn(async () => ({
      output: '执行者声称业务结果符合要求',
      summary: '只有泛化运行轨迹，无法对应具体验收方式',
      evidence: [
        {
          kind: 'runtime_trace' as const,
          summary: '泛化运行轨迹',
          source: 'agent-runner',
          passed: true,
          hash: 'trace-hash',
          criterionIds: ['business-result'],
        },
      ],
      tokensUsed: 10,
    }));
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => ({
        ...plan(),
        criteria: [
          {
            id: 'business-result',
            description: '业务结果符合要求',
            kind: 'required',
            evidenceRequired: ['确认结果正确'],
          },
        ],
      }),
      worker,
      verifier: async () => ({
        passed: true,
        summary: '错误地接受了无法审计的验收项',
        gaps: [],
        checkedCriterionIds: ['business-result'],
      }),
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '每个强制验收项都必须绑定真实可审计证据',
      name: '拒绝模糊验收计划',
      maxWorkerRounds: 1,
      maxVerifierRounds: 1,
    });

    expect(result.status).toBe('budget_limited');
    expect(result.planBaseline?.criteria.some((criterion) => criterion.kind === 'required')).toBe(
      true
    );
    expect(worker).toHaveBeenCalledTimes(1);
  });

  it('uses deterministic evidence gates when verifier JSON is invalid', async () => {
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker: async () => ({
        output: '测试完成',
        summary: '真实测试通过',
        evidence: [
          {
            kind: 'test_result',
            summary: '测试通过',
            source: 'npm test',
            passed: true,
            metadata: { exitCode: 0, skipped: false, output: '1 passed' },
          },
        ],
        tokensUsed: 10,
      }),
      verifier: async () => {
        throw new Error('Model returned invalid structured JSON: Unexpected end of JSON input');
      },
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '真实运行测试',
      name: '验收格式兜底',
      maxWorkerRounds: 1,
      maxVerifierRounds: 1,
    });

    expect(result.status).toBe('completed');
    expect(store.listGoalEvents(result.id).map((event) => event.type)).toContain(
      'verifier_fallback_used'
    );
  });

  it('lets a later passing result supersede an earlier bound failure from another command', async () => {
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker: async () => ({
        output: '修正命令后测试通过',
        summary: '先失败后成功',
        evidence: [
          {
            kind: 'test_result',
            summary: '旧命令失败',
            source: 'npm test -- --old',
            passed: false,
            criterionIds: ['tests'],
            metadata: { exitCode: 1, skipped: false, output: '1 failed' },
          },
          {
            kind: 'test_result',
            summary: '修正后的命令通过',
            source: 'npx vitest run',
            passed: true,
            criterionIds: ['tests'],
            metadata: { exitCode: 0, skipped: false, output: '1 passed' },
          },
        ],
        tokensUsed: 10,
      }),
      verifier: async () => verdict(true),
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '真实运行测试',
      name: '失败证据可被修复',
      maxWorkerRounds: 1,
      maxVerifierRounds: 1,
    });

    expect(result.status).toBe('completed');
  });

  it('does not treat an unverified assistant calculation as numeric recalculation evidence', async () => {
    const numericPlan: GoalPlan = {
      title: '发票核算',
      summary: '逐项重算关键数字',
      steps: [
        {
          id: 'recalculate',
          description: '读取输入并重新计算',
          criterionIds: ['precision-numeric-validation'],
          status: 'pending',
        },
      ],
      criteria: [
        {
          id: 'precision-numeric-validation',
          description: '金额、税额和价税合计经过独立重算',
          kind: 'required',
          evidenceLocator: 'numeric_recalculation',
          evidenceRequired: ['runtime trace with source values and recomputed totals'],
        },
      ],
      deviations: [],
    };
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => numericPlan,
      worker: async () => ({
        output: '金额 100，税额 13，合计 113。',
        summary: '只有模型口头计算',
        evidence: buildAssistantResponseEvidence('金额 100，税额 13，合计 113。'),
        tokensUsed: 10,
      }),
      verifier: async () => ({
        passed: true,
        summary: '验收通过',
        gaps: [],
        checkedCriterionIds: ['precision-numeric-validation'],
      }),
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '核对发票金额和税额并给出价税合计',
      name: '拒绝口算冒充复核',
      maxWorkerRounds: 1,
      maxVerifierRounds: 1,
    });

    expect(result.status).toBe('budget_limited');
    expect(store.listGoalEvidence(result.id)[0].criterionIds).toEqual([]);
  });

  it('honors a pause that occurs while the planner is still awaiting a response', async () => {
    const worker = vi.fn();
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async ({ goal }) => {
        store.transitionGoal(goal.id, 'paused', { currentAction: '用户在规划期间暂停' });
        return plan();
      },
      worker,
      verifier: async () => verdict(true),
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '规划期间可以暂停',
      name: '规划暂停',
    });

    expect(result.status).toBe('paused');
    expect(worker).not.toHaveBeenCalled();
  });

  it('honors a pause that occurs while the verifier is awaiting a response', async () => {
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker: async () => ({
        output: '已完成真实测试',
        summary: '已完成真实测试',
        evidence: [
          {
            kind: 'test_result',
            summary: '测试通过',
            source: 'npm test',
            passed: true,
            metadata: { exitCode: 0, skipped: false, output: '1 passed' },
          },
        ],
        tokensUsed: 10,
      }),
      verifier: async ({ goal }) => {
        store.transitionGoal(goal.id, 'paused', { currentAction: '用户在验收期间暂停' });
        return verdict(true);
      },
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '验收期间可以暂停',
      name: '验收暂停',
    });

    expect(result.status).toBe('paused');
  });

  it('preserves previously elapsed time when resuming a persisted goal', async () => {
    const existing = store.createGoal({
      sessionId: 'session-1',
      objective: '恢复累计计时',
      name: '累计计时',
      budget: { timeLimitMs: 60_000 },
    });
    store.transitionGoal(existing.id, 'planning');
    store.saveGoalPlan(existing.id, plan(), { freezeBaseline: true });
    store.transitionGoal(existing.id, 'executing');
    store.updateGoalProgress(existing.id, { elapsedMs: 5_000 });
    store.recoverInterruptedGoals();

    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker: async () => ({
        output: '恢复完成',
        summary: '恢复完成',
        evidence: [
          {
            kind: 'test_result',
            summary: '测试通过',
            source: 'npm test',
            passed: true,
            metadata: { exitCode: 0, skipped: false, output: '1 passed' },
          },
        ],
        tokensUsed: 10,
      }),
      verifier: async () => verdict(true),
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      goalId: existing.id,
      sessionId: 'session-1',
      objective: '不能覆盖持久化原始目标',
      name: '累计计时',
    });

    expect(result.status).toBe('completed');
    expect(result.budget.elapsedMs).toBeGreaterThanOrEqual(5_000);
  });

  it('does not automatically retry a transient worker failure when retry safety is unknown', async () => {
    const worker = vi.fn(async () => {
      throw new Error('fetch failed: ECONNRESET after a possible side effect');
    });
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker,
      verifier: async () => verdict(true),
      strategist: async () => strategy(),
      retryBaseDelayMs: 0,
      maxTransientRetries: 3,
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '未知副作用不能自动重放',
      name: '安全重试',
      maxWorkerRounds: 4,
    });

    expect(result.status).toBe('paused');
    expect(worker).toHaveBeenCalledTimes(1);
  });

  it('continues after premature stop language before invoking verification', async () => {
    const worker = vi
      .fn()
      .mockResolvedValueOnce({
        output: '已经提交，请用户检查。',
        summary: '提前停止',
        evidence: [],
        tokensUsed: 10,
      })
      .mockResolvedValueOnce({
        output: '已继续执行并运行测试。',
        summary: '继续后完成',
        evidence: [
          {
            kind: 'test_result',
            summary: '测试通过',
            source: 'npm test',
            passed: true,
            metadata: { exitCode: 0, skipped: false, output: '1 passed' },
          },
        ],
        tokensUsed: 10,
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
      objective: '提前停止时继续干活',
      name: '提前停止检测',
    });

    expect(result.status).toBe('completed');
    expect(worker).toHaveBeenCalledTimes(2);
    expect(verifier).toHaveBeenCalledTimes(1);
    expect(store.listGoalEvents(result.id).map((event) => event.type)).toContain(
      'premature_stop_detected'
    );
  });

  it('persists the goal classification before planning', async () => {
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker: async () => ({
        output: '完成',
        summary: '完成',
        evidence: [
          {
            kind: 'test_result',
            summary: '测试通过',
            source: 'npm test',
            passed: true,
            metadata: { exitCode: 0, skipped: false, output: '1 passed' },
          },
        ],
        tokensUsed: 10,
      }),
      verifier: async () => verdict(true),
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '实现数据库迁移',
      name: '分类持久化',
      classification: { taskKind: 'development', source: 'session-task-classifier' },
    });

    expect(result.status).toBe('completed');
    expect(store.listGoalEvents(result.id)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'goal_classified',
          payload: { taskKind: 'development', source: 'session-task-classifier' },
        }),
      ])
    );
  });

  it('falls back to deterministic evidence when the isolated verifier format fails', async () => {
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
            metadata: { exitCode: 0, skipped: false, output: '1 passed' },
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

    expect(result.status).toBe('completed');
    expect(store.listGoalEvents(result.id).map((event) => event.type)).toContain(
      'verifier_fallback_used'
    );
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

  it('binds same-kind evidence to the criterion that names its exact command', async () => {
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => ({
        ...plan(),
        steps: [
          {
            id: 'validate-both',
            description: '分别运行两组真实测试',
            criterionIds: ['state-tests', 'migration-tests'],
            status: 'pending',
          },
        ],
        criteria: [
          {
            id: 'state-tests',
            description: '目标状态测试通过',
            kind: 'required',
            evidenceLocator: 'npx vitest run tests/goal-state-machine.test.ts',
            evidenceRequired: ['运行 npx vitest run tests/goal-state-machine.test.ts 并记录退出码'],
          },
          {
            id: 'migration-tests',
            description: '旧数据库迁移测试通过',
            kind: 'required',
            evidenceLocator: 'npx vitest run tests/goal-migration.test.ts',
            evidenceRequired: ['运行 npx vitest run tests/goal-migration.test.ts 并记录退出码'],
          },
        ],
      }),
      worker: async () => ({
        output: '两组测试均已独立运行',
        summary: '状态和迁移测试通过',
        evidence: [
          {
            kind: 'test_result',
            summary: '目标状态测试通过',
            source: 'npx vitest run tests/goal-state-machine.test.ts',
            passed: true,
            metadata: { exitCode: 0, skipped: false, output: '8 passed' },
          },
          {
            kind: 'test_result',
            summary: '旧数据库迁移测试通过',
            source: 'npx vitest run tests/goal-migration.test.ts',
            passed: true,
            metadata: { exitCode: 0, skipped: false, output: '4 passed' },
          },
        ],
        tokensUsed: 10,
      }),
      verifier: async () => ({
        passed: true,
        summary: '两项命令证据均已核对',
        checkedCriterionIds: ['state-tests', 'migration-tests'],
        gaps: [],
      }),
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '分别验证状态机和数据库迁移',
      name: '同类证据归属',
      maxWorkerRounds: 1,
      maxVerifierRounds: 1,
    });

    expect(result.status).toBe('completed');
    const evidence = store.listGoalEvidence(result.id);
    expect(
      evidence.find((item) => item.source.includes('goal-state-machine'))?.criterionIds
    ).toEqual(['state-tests']);
    expect(evidence.find((item) => item.source.includes('goal-migration'))?.criterionIds).toEqual([
      'migration-tests',
    ]);
  });

  it('repairs ambiguous same-kind criteria before freezing the precision baseline', async () => {
    const worker = vi.fn(async () => ({
      output: '第一组真实测试通过',
      summary: '已执行可归属的测试',
      evidence: [
        {
          kind: 'test_result' as const,
          summary: '测试通过',
          source: 'npm test',
          passed: true,
          metadata: { exitCode: 0, skipped: false, output: '1 passed' },
        },
      ],
      tokensUsed: 10,
    }));
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => ({
        ...plan(),
        criteria: [
          {
            id: 'first-tests',
            description: '第一组测试必须通过',
            kind: 'required',
            evidenceRequired: ['真实测试命令及退出码'],
          },
          {
            id: 'second-tests',
            description: '第二组测试必须通过',
            kind: 'required',
            evidenceRequired: ['真实测试命令及退出码'],
          },
        ],
      }),
      worker,
      verifier: async ({ planBaseline }) => ({
        passed: true,
        summary: '验收通过',
        gaps: [],
        checkedCriterionIds: planBaseline.criteria
          .filter((criterion) => criterion.kind === 'required')
          .map((criterion) => criterion.id),
      }),
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '分别验证两组测试',
      name: '拒绝模糊证据归属',
    });

    expect(result.status).toBe('completed');
    expect(worker).toHaveBeenCalledTimes(1);
    expect(result.planBaseline?.criteria).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'first-tests', kind: 'required' }),
        expect.objectContaining({ id: 'second-tests', kind: 'supporting' }),
      ])
    );
    expect(result.planBaseline?.deviations.join(' ')).toMatch(/缺少可区分定位/);
  });

  it('continues converging when consecutive verifier gaps are different', async () => {
    const worker = vi
      .fn()
      .mockResolvedValueOnce({
        output: '第一轮完成实现',
        summary: '等待检查测试',
        evidence: [],
        tokensUsed: 10,
      })
      .mockResolvedValueOnce({
        output: '第二轮补齐测试',
        summary: '等待检查产物',
        evidence: [],
        tokensUsed: 10,
      })
      .mockResolvedValueOnce({
        output: '第三轮补齐最终证据',
        summary: '测试和产物均已核验',
        evidence: [
          {
            kind: 'test_result' as const,
            summary: '测试通过',
            source: 'npm test',
            passed: true,
            metadata: { exitCode: 0, skipped: false, output: '1 passed' },
          },
        ],
        tokensUsed: 10,
      });
    const verifier = vi
      .fn()
      .mockResolvedValueOnce(verdict(false, ['缺少真实测试退出码']))
      .mockResolvedValueOnce(verdict(false, ['缺少最终产物检查']))
      .mockResolvedValueOnce(verdict(true));
    const strategist = vi.fn(async () => strategy());
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker,
      verifier,
      strategist,
      strategyThreshold: 2,
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '逐项解决不同验收缺口并完成',
      name: '不同缺口收敛',
      maxWorkerRounds: 3,
      maxVerifierRounds: 3,
    });

    expect(result.status).toBe('completed');
    expect(worker).toHaveBeenCalledTimes(3);
    expect(verifier).toHaveBeenCalledTimes(3);
    expect(strategist).not.toHaveBeenCalled();
  });

  it('reframes once then pauses when the identical verification gap still persists', async () => {
    const worker = vi.fn(async () => ({
      output: '已再次执行，但验收缺口没有变化',
      summary: '等待独立验收',
      evidence: [],
      tokensUsed: 10,
    }));
    const verifier = vi.fn(async () => verdict(false, ['缺少 test_result 类型的真实通过证据']));
    const strategist = vi.fn(async () => strategy());
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker,
      verifier,
      strategist,
      strategyThreshold: 3,
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: '真实测试已经执行后必须正确收敛',
      name: '相同缺口停滞保护',
      maxWorkerRounds: 8,
      maxVerifierRounds: 8,
    });

    expect(result.status).toBe('paused');
    expect(result.stallCount).toBe(4);
    expect(result.currentAction).toMatch(/证据识别或验收链路异常/);
    expect(worker).toHaveBeenCalledTimes(4);
    expect(verifier).toHaveBeenCalledTimes(4);
    expect(strategist).toHaveBeenCalledTimes(1);
    expect(
      store.listGoalEvents(result.id).filter((event) => event.type === 'strategy_reframed')
    ).toHaveLength(1);
    expect(store.listGoalEvents(result.id).map((event) => event.type)).toContain(
      'goal_paused_after_stall'
    );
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
          metadata: { exitCode: 0, skipped: false, output: '1 passed' },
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
            metadata: { exitCode: 0, skipped: false, output: '1 passed' },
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
            metadata: { exitCode: 0, skipped: false, output: '1 passed' },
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
    const baselinePlan = plan();
    const replanned = {
      ...plan(),
      title: '重新规划后的实施路径',
      steps: [
        {
          id: 'inspect-before-retry',
          description: '先检查真实状态，再用不同路径实现',
          criterionIds: ['tests'],
          status: 'pending' as const,
        },
      ],
      deviations: ['停止重复调用，改为先检查真实状态'],
    };
    const planner = vi.fn().mockResolvedValueOnce(baselinePlan).mockResolvedValueOnce(replanned);
    const orchestrator = new GoalOrchestrator({
      store,
      planner,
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
    expect(planner).toHaveBeenCalledTimes(2);
    expect(strategist).toHaveBeenCalledTimes(1);
    expect(result.planBaseline?.title).toBe(baselinePlan.title);
    expect(result.currentPlan?.title).toBe(replanned.title);
    const recoveryStages = store
      .listGoalEvents(result.id)
      .filter((event) => event.type === 'worker_recovery_requested')
      .map((event) => event.payload.recoveryStage);
    expect(recoveryStages).toEqual(['correct', 'replan', 'reframe']);
    expect(store.listGoalEvents(result.id).map((event) => event.type)).toContain(
      'goal_paused_after_stall'
    );
    expect(store.listGoalEvents(result.id).map((event) => event.type)).toContain('goal_replanned');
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
      .mockRejectedValueOnce(retrySafeError('fetch failed: ECONNRESET'))
      .mockRejectedValueOnce(retrySafeError('fetch failed: ECONNRESET'))
      .mockResolvedValueOnce({
        output: '恢复后完成',
        summary: '恢复后完成',
        evidence: [
          {
            kind: 'test_result' as const,
            summary: '测试通过',
            source: 'npm test',
            passed: true,
            metadata: { exitCode: 0, skipped: false, output: '1 passed' },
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
    expect(wait.mock.calls).toEqual([
      [100, undefined],
      [200, undefined],
    ]);
  });

  it('does not resume work when the user pauses during retry backoff', async () => {
    let releaseWait: (() => void) | undefined;
    const wait = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            releaseWait = resolve;
          })
      )
      .mockResolvedValue(undefined);
    const worker = vi.fn().mockRejectedValue(retrySafeError('fetch failed: ECONNRESET'));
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

    const running = orchestrator.run({
      sessionId: 'session-1',
      objective: '退避期间暂停后不能继续',
      name: '退避暂停',
      maxWorkerRounds: 4,
      maxVerifierRounds: 4,
    });

    await vi.waitFor(() => expect(wait).toHaveBeenCalledTimes(1));
    const active = store.getLatestGoalBySession('session-1');
    expect(active?.status).toBe('executing');
    store.transitionGoal(active!.id, 'paused', { currentAction: '用户暂停' });
    releaseWait?.();

    await expect(running).resolves.toMatchObject({ status: 'paused' });
    expect(worker).toHaveBeenCalledTimes(1);
  });

  it('does not let an aborted worker mutate a goal after pause and immediate resume', async () => {
    const controller = new AbortController();
    let releaseWorker: (() => void) | undefined;
    const worker = vi.fn(
      () =>
        new Promise<GoalWorkerResult>((resolve) => {
          releaseWorker = () =>
            resolve({
              output: '旧执行器迟到完成',
              summary: '旧执行器结果',
              evidence: [
                {
                  kind: 'test_result',
                  summary: '旧执行器测试通过',
                  source: 'npx vitest run tests/old-worker.test.ts',
                  passed: true,
                  metadata: { exitCode: 0, skipped: false, output: '1 passed' },
                },
              ],
              tokensUsed: 10,
            });
        })
    );
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => plan(),
      worker,
      verifier: async () => verdict(true),
      strategist: async () => strategy(),
      signal: controller.signal,
    });
    const running = orchestrator.run({
      sessionId: 'session-1',
      objective: '暂停后立即继续仍需隔离旧执行器',
      name: '快速恢复代次隔离',
      maxWorkerRounds: 2,
      maxVerifierRounds: 2,
    });

    await vi.waitFor(() => expect(worker).toHaveBeenCalledTimes(1));
    const active = store.getLatestGoalBySession('session-1')!;
    store.transitionGoal(active.id, 'paused', { currentAction: '用户暂停' });
    controller.abort();
    const resumed = store.claimGoalForResume(active.id, {
      currentAction: '新执行器已领取恢复请求',
    });
    expect(resumed.evidenceEpoch).toBe(1);
    releaseWorker?.();

    await expect(running).resolves.toMatchObject({ status: 'executing', evidenceEpoch: 1 });
    expect(store.listGoalEvidence(active.id, { evidenceEpoch: 1 })).toEqual([]);
    expect(store.getGoal(active.id)).toMatchObject({
      status: 'executing',
      evidenceEpoch: 1,
      currentAction: '新执行器已领取恢复请求',
    });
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
            metadata: { exitCode: 0, skipped: false, output: '1 passed' },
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
    expect(completed.evidenceEpoch).toBe(1);
  });

  it('binds hashed assistant-response evidence to the matching output criterion', async () => {
    const response = 'Long goal chain is healthy';
    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => ({
        title: 'Output verification',
        summary: 'Verify two independent response requirements',
        steps: [
          {
            id: 'reply',
            description: 'Return the requested result',
            criterionIds: ['healthy-reply', 'artifact-reply'],
            status: 'pending',
          },
        ],
        criteria: [
          {
            id: 'healthy-reply',
            description: 'Runtime trace contains the healthy reply',
            kind: 'required',
            evidenceLocator: 'Long goal chain is healthy',
            evidenceRequired: ['runtime trace of the assistant response'],
          },
          {
            id: 'artifact-reply',
            description: 'Runtime trace contains a separate artifact reply',
            kind: 'required',
            evidenceLocator: 'Artifact delivery is healthy',
            evidenceRequired: ['runtime trace of the assistant response'],
          },
        ],
        deviations: [],
      }),
      worker: async () => ({
        output: response,
        summary: response,
        evidence: buildAssistantResponseEvidence(response),
        tokensUsed: 1,
      }),
      verifier: async () => ({
        passed: false,
        summary: 'Only the first reply was present',
        checkedCriterionIds: ['healthy-reply', 'artifact-reply'],
        gaps: [
          {
            criterionId: 'artifact-reply',
            summary: 'Artifact reply is missing',
            evidence: [],
            severity: 'blocking',
          },
        ],
      }),
      strategist: async () => strategy(),
    });

    const result = await orchestrator.run({
      sessionId: 'session-1',
      objective: 'Return the requested replies',
      name: 'Assistant response evidence',
      maxWorkerRounds: 1,
      maxVerifierRounds: 1,
    });

    expect(result.status).toBe('budget_limited');
    expect(store.listGoalEvidence(result.id)).toEqual([
      expect.objectContaining({
        kind: 'runtime_trace',
        criterionIds: ['healthy-reply'],
        hash: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
    ]);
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

function retrySafeError(message: string): Error & { goalRetrySafe: true } {
  return Object.assign(new Error(message), { goalRetrySafe: true as const });
}
