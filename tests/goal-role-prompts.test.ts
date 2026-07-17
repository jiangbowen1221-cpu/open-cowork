import { describe, expect, it } from 'vitest';

import {
  buildGoalPlannerPrompt,
  buildGoalStrategistPrompt,
  buildGoalVerifierPrompt,
  buildGoalWorkerContext,
  parseGoalPlanResponse,
  parseGoalStrategyResponse,
  parseGoalVerifierResponse,
} from '../src/main/goal/goal-role-prompts';

describe('goal role prompts', () => {
  it('parses fenced structured plans without inventing a fixed step count', () => {
    const plan = parseGoalPlanResponse(`\`\`\`json
      {"title":"交付","summary":"真实验收","steps":[{"id":"s1","description":"启动","criterionIds":["c1"],"status":"pending"}],"criteria":[{"id":"c1","description":"真实启动","kind":"required","evidenceLocator":"npm run dev:desktop","evidenceRequired":["退出码"]}],"deviations":[]}
    \`\`\``);

    expect(plan.steps).toHaveLength(1);
    expect(plan.criteria[0].kind).toBe('required');
    expect(plan.criteria[0].evidenceLocator).toBe('npm run dev:desktop');
  });

  it('rejects malformed plans and verifier responses that cannot be audited', () => {
    expect(() => parseGoalPlanResponse('{"title":"空计划","steps":[]}')).toThrow();
    expect(() => parseGoalVerifierResponse('{"passed":true}')).toThrow();
    expect(() => parseGoalStrategyResponse('{"reason":"x"}')).toThrow();
  });

  it('builds isolated verifier instructions that distrust summaries and forbid writes', () => {
    const prompt = buildGoalVerifierPrompt({
      objective: '完成真实交付',
      planBaseline: samplePlan(),
      currentPlan: samplePlan(),
      previousGaps: [],
      evidence: [],
      workerSummary: '执行者说全部通过',
      workspaceDiff: 'diff --git a/a.ts b/a.ts',
    });

    expect(prompt).toContain('只读');
    expect(prompt).toContain('不能相信执行者');
    expect(prompt).toContain('真实证据');
    expect(prompt).not.toMatch(/xAI|SpaceXAI/);
  });

  it('keeps the original objective and unmet criteria in compact worker context', () => {
    const context = buildGoalWorkerContext({
      objective: '原始目标不能缩小',
      planBaseline: samplePlan(),
      currentPlan: samplePlan(),
      gaps: [
        {
          criterionId: 'c1',
          summary: '尚未真实启动',
          evidence: [],
          severity: 'blocking',
        },
      ],
      completedWork: ['已实现状态机'],
      keyDecisions: ['不自动提交用户项目'],
      keyFiles: ['src/main/goal/goal-orchestrator.ts'],
      evidenceSummary: ['单元测试通过'],
      nextStep: '真实启动',
    });

    expect(context).toContain('<goal_state>');
    expect(context).toContain('原始目标不能缩小');
    expect(context).toContain('尚未真实启动');
    expect(context).toContain('不自动提交用户项目');
  });

  it('includes immutable-baseline rules in planner and strategy prompts', () => {
    expect(buildGoalPlannerPrompt('完成系统改造')).toContain('不可变验收基线');
    expect(buildGoalPlannerPrompt('完成系统改造')).toContain(
      '测试结果、启动结果、产物存在性、Git 差异、变更文件或运行轨迹'
    );
    expect(buildGoalPlannerPrompt('完成系统改造')).toContain('唯一的具体命令或文件路径');
    expect(buildGoalPlannerPrompt('完成系统改造')).toContain('gui_verify_vision');
    expect(
      buildGoalStrategistPrompt({
        objective: '完成系统改造',
        planBaseline: samplePlan(),
        gaps: [],
        repeatCount: 3,
      })
    ).toContain('不能删除');
  });
});

function samplePlan() {
  return {
    title: '交付计划',
    summary: '真实验证',
    steps: [
      {
        id: 's1',
        description: '实现',
        criterionIds: ['c1'],
        status: 'pending' as const,
      },
    ],
    criteria: [
      {
        id: 'c1',
        description: '真实启动',
        kind: 'required' as const,
        evidenceRequired: ['启动输出'],
      },
    ],
    deviations: [],
  };
}
