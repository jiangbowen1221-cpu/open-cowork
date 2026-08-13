import { describe, expect, it } from 'vitest';

import {
  buildGoalFinalPolishPrompt,
  buildGoalFinalReportFacts,
  normalizeGoalFinalOverview,
  renderGoalFinalReport,
} from '../src/main/goal/goal-final-report';
import type { GoalEvidence, GoalRecord, GoalStatus } from '../src/main/goal/goal-types';

describe('goal final report', () => {
  it('renders a readable completed report from verified facts without raw metadata', () => {
    const facts = buildGoalFinalReportFacts(goal('completed'), [
      evidence('changed_file', 'src/result.ts', '已修改文件'),
      evidence('artifact', 'dist/report.docx', '已解析 Word 产物 report.docx', true),
      evidence('changed_file', 'DIST\\REPORT.DOCX', '重复路径'),
      evidence('test_result', 'npm test', '测试通过：12 个用例', true, {
        output: '{"secret":"must-not-render"}',
      }),
    ]);

    expect(facts.artifacts).toEqual(['src/result.ts', 'dist/report.docx']);
    expect(facts.verification).toEqual(['已解析 Word 产物 report.docx', '测试通过：12 个用例']);
    const report = renderGoalFinalReport(facts, '任务已完成，产物和测试结果均已核验。');
    expect(report).toContain('## 精准任务结果');
    expect(report).toContain('**状态：验收通过**');
    expect(report).toContain('`dist/report.docx`');
    expect(report).toContain('测试通过：12 个用例');
    expect(report).toContain('### 未完成事项\n- 无。');
    expect(report).not.toContain('must-not-render');
  });

  it.each([
    ['paused', '已暂停', '点击“继续”'],
    ['blocked', '存在阻断', '解决上述阻断'],
    ['budget_limited', '达到执行限制', '点击“继续”'],
    ['failed', '执行失败', '重新发起任务'],
  ] as const)('renders the real reason and next action for %s', (status, label, nextAction) => {
    const facts = buildGoalFinalReportFacts(
      goal(status, [
        { criterionId: 'c1', summary: '缺少真实启动结果', evidence: [], severity: 'blocking' },
      ]),
      []
    );
    const report = renderGoalFinalReport(facts);
    expect(report).toContain(`状态：${label}`);
    expect(report).toContain('缺少真实启动结果');
    expect(report).toContain(nextAction);
  });

  it('limits long evidence lists and reports omitted counts', () => {
    const evidenceItems = Array.from({ length: 12 }, (_, index) =>
      evidence('changed_file', `src/file-${index}.ts`, `文件 ${index}`)
    );
    const facts = buildGoalFinalReportFacts(goal('completed'), evidenceItems);
    expect(facts.artifacts).toHaveLength(8);
    expect(facts.artifactsOmitted).toBe(4);
    expect(renderGoalFinalReport(facts)).toContain('其余 4 个产物或变更');
  });

  it('accepts only a short plain-language overview from the polishing model', () => {
    expect(normalizeGoalFinalOverview('  任务已完成，所有必选项均已验收。  ')).toBe(
      '任务已完成，所有必选项均已验收。'
    );
    expect(normalizeGoalFinalOverview('- 任务已完成')).toBeUndefined();
    expect(normalizeGoalFinalOverview('已生成 C:\\invented\\report.docx')).toBeUndefined();
    expect(normalizeGoalFinalOverview('{"overview":"已完成"}')).toBeUndefined();
  });

  it('gives the polishing model only screened facts and explicit non-invention rules', () => {
    const facts = buildGoalFinalReportFacts(goal('completed'), []);
    const prompt = buildGoalFinalPolishPrompt(facts);
    expect(prompt).toContain('已核实事实');
    expect(prompt).toContain('不得添加');
    expect(prompt).not.toContain('goal-1');
  });
});

function goal(status: GoalStatus, gaps: GoalRecord['gaps'] = []): GoalRecord {
  return {
    id: 'goal-1',
    sessionId: 'session-1',
    evidenceEpoch: 0,
    objective: '生成并验收客户报告',
    name: '客户报告',
    status,
    phase: status === 'completed' ? 'complete' : 'repair',
    planBaseline: {
      title: '客户报告计划',
      summary: '生成并验收',
      steps: [],
      criteria: [
        {
          id: 'c1',
          description: '产物可用',
          kind: 'required',
          evidenceRequired: ['产物存在并可解析'],
        },
      ],
      deviations: [],
    },
    workerRounds: 1,
    verifierRounds: status === 'completed' ? 1 : 0,
    gaps,
    stallCount: 0,
    budget: {
      tokensUsed: 100,
      elapsedMs: 1_000,
      maxWorkerRounds: 8,
      maxVerifierRounds: 8,
    },
    currentAction: status === 'completed' ? '全部验收通过' : '等待处理',
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(1_000).toISOString(),
  };
}

function evidence(
  kind: GoalEvidence['kind'],
  source: string,
  summary: string,
  passed?: boolean,
  metadata?: Record<string, unknown>
): GoalEvidence {
  return {
    id: `${kind}-${source}`,
    evidenceEpoch: 0,
    kind,
    criterionIds: ['c1'],
    summary,
    source,
    passed,
    recordedAt: new Date(0).toISOString(),
    metadata,
  };
}
