import { describe, expect, it } from 'vitest';

import {
  buildPrecisionFallbackPlan,
  buildPrecisionPlanningContext,
  preparePrecisionPlan,
  type PrecisionExecutionContext,
} from '../src/main/goal/precision-mode-policy';
import type { GoalPlan } from '../src/main/goal/goal-types';

const windowsContext: PrecisionExecutionContext = {
  platform: 'win32',
  taskKind: 'general',
  workspaceRoot: 'C:/workspace',
  availableTools: ['bash', 'read', 'write', 'skill_list'],
};

describe('precision mode planning policy', () => {
  it('replaces an impossible Excel plan with a real artifact delivery baseline', () => {
    const prepared = preparePrecisionPlan(
      planWithCriterion({
        id: 'fake-ui-check',
        description: '调用不存在的界面结构工具完成验收',
        kind: 'required',
        evidenceLocator: 'tool: ui_structure_check',
        evidenceRequired: ['运行轨迹'],
      }),
      '把这些发票整理成一个 Excel 表，金额和税额不能算错',
      windowsContext
    );

    expect(prepared.criteria).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'required',
          description: expect.stringMatching(/Excel|表格|发票/),
          evidenceRequired: expect.arrayContaining([expect.stringMatching(/产物|artifact/i)]),
        }),
        expect.objectContaining({ id: 'fake-ui-check', kind: 'supporting' }),
      ])
    );
    expect(prepared.deviations.join('\n')).toMatch(/不存在|不可用|降级/);
  });

  it('does not freeze Linux-only shell checks on Windows', () => {
    const prepared = preparePrecisionPlan(
      planWithCriterion({
        id: 'linux-check',
        description: '检查系统资源',
        kind: 'required',
        evidenceLocator: 'command -v required_tool && df -h . && free -h',
        evidenceRequired: ['运行轨迹'],
      }),
      '生成一份真实资料可追溯的研究报告 Word 文档',
      windowsContext
    );

    expect(prepared.criteria.find((criterion) => criterion.id === 'linux-check')?.kind).toBe(
      'supporting'
    );
    expect(
      prepared.criteria.some(
        (criterion) =>
          criterion.kind === 'required' && /真实来源|可追溯/.test(criterion.description)
      )
    ).toBe(true);
  });

  it('builds a deterministic fallback when the model cannot return structured JSON', () => {
    const fallback = buildPrecisionFallbackPlan(
      '搜索真实资料，交叉核验后生成一份 Word 调研报告',
      windowsContext
    );

    expect(fallback.title).toContain('精准交付');
    expect(fallback.criteria).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'required',
          description: expect.stringMatching(/真实来源/),
        }),
        expect.objectContaining({
          kind: 'required',
          description: expect.stringMatching(/Word|文档/),
        }),
      ])
    );
  });

  it('includes the bound skill SOP and artifact contract in planning context', () => {
    const context = buildPrecisionPlanningContext({
      ...windowsContext,
      skill: {
        id: 'invoice-xlsx',
        name: 'invoice-xlsx',
        displayName: '发票整理',
        rootPath: 'C:/skills/invoice-xlsx',
        instructions: '逐张提取发票号码、金额、税额，并校验价税合计。',
        artifactPatterns: ['*.xlsx'],
      },
    });

    expect(context).toContain('发票整理');
    expect(context).toContain('逐张提取发票号码');
    expect(context).toContain('*.xlsx');
    expect(context).toContain('win32');
  });

  it('requires deterministic recalculation for invoice numbers without forcing an Excel file', () => {
    const fallback = buildPrecisionFallbackPlan(
      '核对这些发票金额和税额，告诉我价税合计',
      windowsContext
    );

    expect(fallback.criteria).toEqual([
      expect.objectContaining({
        id: 'precision-numeric-validation',
        kind: 'required',
        evidenceLocator: 'numeric_recalculation',
      }),
    ]);
    expect(fallback.criteria.some((criterion) => /Excel 产物/.test(criterion.description))).toBe(
      false
    );
  });
});

function planWithCriterion(criterion: GoalPlan['criteria'][number]): GoalPlan {
  return {
    title: '模型生成的计划',
    summary: '等待精准模式预检',
    steps: [
      {
        id: 'work',
        description: '执行任务',
        criterionIds: [criterion.id],
        status: 'pending',
      },
    ],
    criteria: [criterion],
    deviations: [],
  };
}
