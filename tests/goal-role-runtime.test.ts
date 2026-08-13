import { describe, expect, it, vi } from 'vitest';

import { createGoalRoleRuntime } from '../src/main/goal/goal-role-runtime';
import type { AppConfig } from '../src/main/config/config-store';

describe('goal role runtime', () => {
  it('runs planner, verifier, and strategist in separate one-shot contexts', async () => {
    const runOneShot = vi
      .fn()
      .mockResolvedValueOnce({ text: JSON.stringify(plan()), hasThinking: false, durationMs: 1 })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          passed: true,
          summary: '通过',
          checkedCriterionIds: ['c1'],
          gaps: [],
        }),
        hasThinking: false,
        durationMs: 1,
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          reason: '重复失败',
          changedApproach: ['更换验证入口'],
          nextActions: ['运行真实入口'],
        }),
        hasThinking: false,
        durationMs: 1,
      });
    const runtime = createGoalRoleRuntime({
      getConfig: () => ({ model: 'test-model' }) as AppConfig,
      runOneShot,
    });

    const planned = await runtime.planner({ objective: '目标', goal: {} as never });
    const verified = await runtime.verifier({
      objective: '目标',
      planBaseline: planned,
      currentPlan: planned,
      previousGaps: [],
      evidence: [],
      workspaceDiff: 'diff --git a/src/a.ts b/src/a.ts',
      workerResult: { output: 'done', summary: 'done', evidence: [], tokensUsed: 0 },
      verifierRound: 1,
      readOnly: true,
      goal: {} as never,
    });
    const reframed = await runtime.strategist({
      goal: { objective: '目标' } as never,
      planBaseline: planned,
      gaps: [],
      gapFingerprint: 'x',
      repeatCount: 3,
    });

    expect(planned.title).toBe('计划');
    expect(verified.passed).toBe(true);
    expect(reframed.changedApproach).toEqual(['更换验证入口']);
    expect(runOneShot).toHaveBeenCalledTimes(3);
    expect(runOneShot.mock.calls.map((call) => call[1])).toEqual([
      expect.stringContaining('计划器'),
      expect.stringContaining('独立验收器'),
      expect.stringContaining('策略器'),
    ]);
    expect(runOneShot.mock.calls[1][2]).not.toBe(runOneShot.mock.calls[0][2]);
    expect(runOneShot.mock.calls[1][0]).toContain('diff --git a/src/a.ts b/src/a.ts');
  });

  it('polishes the final overview in one bounded read-only call', async () => {
    const runOneShot = vi.fn().mockResolvedValue({
      text: '任务已完成，关键产物与验收结果已确认。',
      hasThinking: false,
      durationMs: 1,
    });
    const runtime = createGoalRoleRuntime({
      getConfig: () => ({ model: 'test-model' }) as AppConfig,
      runOneShot,
    });

    await expect(runtime.summarizer(finalReportFacts())).resolves.toContain('关键产物');
    expect(runOneShot).toHaveBeenCalledTimes(1);
    expect(runOneShot.mock.calls[0][0]).toContain('已核实事实');
    expect(runOneShot.mock.calls[0][1]).toContain('不得添加任何新事实');
    expect(runOneShot.mock.calls[0][3]).toMatchObject({ temperature: 0.1, maxTokens: 320 });
  });

  it('rejects an unusable final overview without retrying the model', async () => {
    const runOneShot = vi.fn().mockResolvedValue({
      text: '- 已生成 C:\\invented\\report.docx',
      hasThinking: false,
      durationMs: 1,
    });
    const runtime = createGoalRoleRuntime({
      getConfig: () => ({ model: 'test-model' }) as AppConfig,
      runOneShot,
    });

    await expect(runtime.summarizer(finalReportFacts())).rejects.toThrow('unusable content');
    expect(runOneShot).toHaveBeenCalledTimes(1);
  });

  it('retries one malformed structured response with an explicit correction request', async () => {
    const runOneShot = vi
      .fn()
      .mockResolvedValueOnce({ text: 'not-json', hasThinking: false, durationMs: 1 })
      .mockResolvedValueOnce({
        text: JSON.stringify(plan()),
        hasThinking: false,
        durationMs: 1,
      });
    const runtime = createGoalRoleRuntime({
      getConfig: () => ({ model: 'test-model' }) as AppConfig,
      runOneShot,
    });

    await expect(runtime.planner({ objective: '目标', goal: {} as never })).resolves.toMatchObject({
      title: '计划',
    });
    expect(runOneShot).toHaveBeenCalledTimes(2);
    expect(runOneShot.mock.calls[1][0]).toContain('上一次输出');
    expect(runOneShot.mock.calls[1][0]).toContain('严格 JSON');
  });

  it('returns a structurally valid plan for environment-aware preflight in the orchestrator', async () => {
    const unauditablePlan = {
      ...plan(),
      criteria: [
        {
          id: 'criterion-1',
          description: '结果质量必须足够好',
          kind: 'required',
          evidenceRequired: ['人工主观判断'],
        },
      ],
    };
    const runOneShot = vi.fn().mockResolvedValueOnce({
      text: JSON.stringify(unauditablePlan),
      hasThinking: false,
      durationMs: 1,
    });
    const runtime = createGoalRoleRuntime({
      getConfig: () => ({ model: 'test-model' }) as AppConfig,
      runOneShot,
    });

    await expect(
      runtime.planner({ objective: '质量改进任务', goal: {} as never })
    ).resolves.toMatchObject({ criteria: [expect.objectContaining({ id: 'criterion-1' })] });
    expect(runOneShot).toHaveBeenCalledTimes(1);
  });

  it('does not retry provider failures as if they were formatting failures', async () => {
    const runOneShot = vi.fn().mockRejectedValue(new Error('401 unauthorized'));
    const runtime = createGoalRoleRuntime({
      getConfig: () => ({ model: 'test-model' }) as AppConfig,
      runOneShot,
    });

    await expect(runtime.planner({ objective: '目标', goal: {} as never })).rejects.toThrow(
      '401 unauthorized'
    );
    expect(runOneShot).toHaveBeenCalledTimes(1);
  });

  it('retries transient read-only role failures with bounded exponential backoff', async () => {
    const runOneShot = vi
      .fn()
      .mockRejectedValueOnce(new Error('ECONNRESET'))
      .mockResolvedValueOnce({ text: JSON.stringify(plan()), hasThinking: false, durationMs: 1 });
    const wait = vi.fn(async () => undefined);
    const runtime = createGoalRoleRuntime({
      getConfig: () => ({ model: 'test-model' }) as AppConfig,
      runOneShot,
      wait,
    });

    await expect(runtime.planner({ objective: '目标', goal: {} as never })).resolves.toMatchObject({
      title: '计划',
    });
    expect(runOneShot).toHaveBeenCalledTimes(2);
    expect(wait).toHaveBeenCalledWith(250);
  });

  it('passes the shared goal cancellation signal to every one-shot role call', async () => {
    const controller = new AbortController();
    const runOneShot = vi.fn().mockResolvedValue({
      text: JSON.stringify(plan()),
      hasThinking: false,
      durationMs: 1,
    });
    const runtime = createGoalRoleRuntime({
      getConfig: () => ({ model: 'test-model' }) as AppConfig,
      runOneShot,
    });

    await runtime.planner({ objective: '目标', goal: {} as never, signal: controller.signal });

    expect(runOneShot.mock.calls[0][3]).toMatchObject({ signal: controller.signal });
  });
});

function plan() {
  return {
    title: '计划',
    summary: '验收',
    steps: [{ id: 's1', description: '执行', criterionIds: ['c1'], status: 'pending' }],
    criteria: [
      {
        id: 'c1',
        description: '通过测试',
        kind: 'required',
        evidenceRequired: ['测试输出'],
      },
    ],
    deviations: [],
  };
}

function finalReportFacts() {
  return {
    goalId: 'goal-1',
    objective: '生成客户报告',
    status: 'completed' as const,
    statusLabel: '验收通过',
    overviewFallback: '任务已完成。',
    artifacts: ['report.docx'],
    artifactsOmitted: 0,
    verification: ['Word 产物可解析'],
    verificationOmitted: 0,
    remainingIssues: [],
    remainingIssuesOmitted: 0,
    nextAction: '可直接使用。',
    requiredCriteriaCount: 1,
    workerRounds: 1,
    verifierRounds: 1,
  };
}
