import type { GoalAcceptanceCriterion, GoalPlan } from './goal-types';

export interface PrecisionSkillContext {
  id: string;
  name: string;
  displayName?: string;
  rootPath?: string;
  instructions?: string;
  artifactPatterns?: string[];
}

export interface PrecisionExecutionContext {
  platform: NodeJS.Platform;
  taskKind: string;
  workspaceRoot?: string;
  availableTools: string[];
  skill?: PrecisionSkillContext;
}

const DOCUMENT_GOAL =
  /(?:word|docx|\.docx|作文|论文文档|报告文档|文档文件|(?:生成|创建|制作|导出|保存).{0,6}文档)/i;
const SPREADSHEET_GOAL =
  /(?:excel|xlsx|\.xlsx|电子表格|生成.{0,6}表格|导出.{0,6}表格|台账文件|清单文件)/i;
const PRESENTATION_GOAL = /(?:powerpoint|pptx|\.pptx|幻灯片|演示文稿)/i;
const PDF_GOAL = /(?:pdf|\.pdf)/i;
const RESEARCH_GOAL = /(?:研究|调研|检索|搜索|搜集|查找资料|真实资料|来源|引用|research)/i;
const NUMERIC_GOAL = /(?:发票|金额|税额|价税|合计|总计|报销|核算|计算|汇总数字)/i;
const CODE_GOAL = /(?:实现|修改|修复|代码|编译|测试|typecheck|lint|build|code)/i;
const UI_GOAL = /(?:界面|窗口|黑屏|页面|前端|启动应用|启动程序|electron|gui|ui\b)/i;
const GIT_GOAL = /(?:git|提交|commit|分支|branch|仓库|代码)/i;
const PLACEHOLDER_LOCATOR =
  /(?:required_tool|ui_structure_check|placeholder|example_tool|待填写|占位|<[^>]+>)/i;
const LINUX_ONLY_ON_WINDOWS =
  /(?:^|&&|;|\s)(?:command\s+-v|which\s+|test\s+-[efd]\s+|df\s+-h|free\s+-h|ls\s|cat\s)/i;

export function buildPrecisionPlanningContext(context?: PrecisionExecutionContext): string {
  if (!context) return '';
  const skill = context.skill;
  return [
    '<precision_execution_context>',
    `Operating system: ${context.platform}`,
    `Task kind: ${context.taskKind}`,
    `Workspace: ${context.workspaceRoot || '(not set)'}`,
    `Actually available tools: ${context.availableTools.length ? context.availableTools.join(', ') : '(unknown)'}`,
    skill
      ? [
          `Selected skill: ${skill.name} (${skill.displayName || skill.name})`,
          `Skill root: ${skill.rootPath || '(not set)'}`,
          `Skill artifact patterns: ${(skill.artifactPatterns || []).join(', ') || '(not declared)'}`,
          `Skill SOP excerpt:\n${(skill.instructions || '').slice(0, 12_000) || '(not available)'}`,
        ].join('\n')
      : 'Selected skill: none; use only the registered general tools.',
    'Never invent tools, commands, files, or evidence locators outside this context.',
    '</precision_execution_context>',
  ].join('\n');
}

export function buildPrecisionFallbackPlan(
  objective: string,
  context?: PrecisionExecutionContext
): GoalPlan {
  const criteria = buildCoreCriteria(objective, context);
  return {
    title: '精准交付计划',
    summary:
      '结构化计划不可用时采用的安全降级计划：先完成用户真实交付，再按任务类型和 Skill 产物规范核验。',
    steps: [
      {
        id: 'precision-delivery',
        description: context?.skill
          ? `读取并严格执行 ${context.skill.displayName || context.skill.name} Skill，生成用户要求的真实结果`
          : '使用当前实际可用工具完成用户要求的真实结果',
        criterionIds: criteria.map((criterion) => criterion.id),
        status: 'pending',
      },
    ],
    criteria,
    deviations: ['模型结构化计划不可用，已切换到确定性精准计划，避免任务在执行前失败。'],
  };
}

export function preparePrecisionPlan(
  plan: GoalPlan,
  objective: string,
  context?: PrecisionExecutionContext
): GoalPlan {
  const deviations = [...plan.deviations];
  const sanitized = plan.criteria.map((criterion) => {
    if (criterion.kind !== 'required') return cloneCriterion(criterion);
    const reason = unsupportedCriterionReason(criterion, objective, context);
    if (!reason) return cloneCriterion(criterion);
    deviations.push(`验收项 ${criterion.id} 已降级为 supporting：${reason}`);
    return { ...cloneCriterion(criterion), kind: 'supporting' as const };
  });

  const coreCriteria = buildCoreCriteria(objective, context);
  const existingText = sanitized
    .filter((criterion) => criterion.kind === 'required')
    .map((criterion) => `${criterion.description} ${criterion.evidenceRequired.join(' ')}`)
    .join('\n');
  const hasRequiredCriterion = sanitized.some((criterion) => criterion.kind === 'required');
  const additions = coreCriteria.filter(
    (criterion) =>
      !(criterion.id === 'precision-result' && hasRequiredCriterion) &&
      !criterionCovered(criterion, existingText)
  );
  const criteria = relaxAmbiguousSameKindCriteria([...sanitized, ...additions], deviations);
  const requiredIds = criteria
    .filter((criterion) => criterion.kind === 'required')
    .map((criterion) => criterion.id);
  const referencedIds = new Set(plan.steps.flatMap((step) => step.criterionIds));
  const missingStepIds = requiredIds.filter((id) => !referencedIds.has(id));
  const steps = plan.steps.map((step) => ({
    ...step,
    criterionIds: step.criterionIds.filter((id) =>
      criteria.some((criterion) => criterion.id === id)
    ),
  }));
  if (missingStepIds.length > 0) {
    steps.push({
      id: uniqueId(
        'precision-delivery',
        steps.map((step) => step.id)
      ),
      description: '完成并核验用户要求的核心真实交付结果',
      criterionIds: missingStepIds,
      status: 'pending',
    });
  }

  return {
    ...plan,
    steps,
    criteria,
    deviations: [...new Set(deviations)],
  };
}

function buildCoreCriteria(
  objective: string,
  context?: PrecisionExecutionContext
): GoalAcceptanceCriterion[] {
  const criteria: GoalAcceptanceCriterion[] = [];
  const artifactPatterns = context?.skill?.artifactPatterns || [];
  const expectedArtifact = inferExpectedArtifact(objective, artifactPatterns);
  if (RESEARCH_GOAL.test(objective)) {
    criteria.push({
      id: 'precision-sources',
      description: '研究中的关键事实来自真实来源，来源可追溯并对关键结论完成交叉核验',
      kind: 'required',
      evidenceLocator: 'research_sources',
      evidenceRequired: ['runtime trace with source URLs, titles, dates, and cross-check results'],
    });
  }
  if (expectedArtifact) {
    criteria.push({
      id: 'precision-artifact',
      description: expectedArtifact.description,
      kind: 'required',
      evidenceLocator: expectedArtifact.locator,
      evidenceRequired: ['artifact exists and its content can be parsed and validated'],
    });
  }
  if (NUMERIC_GOAL.test(objective)) {
    criteria.push({
      id: 'precision-numeric-validation',
      description: '金额、税额、合计等关键数字来自真实输入，并经过逐项重算和总计复核',
      kind: 'required',
      evidenceLocator: 'numeric_recalculation',
      evidenceRequired: [
        'runtime trace with source values, formulas, recomputed totals, and discrepancy results',
      ],
    });
  }
  if (CODE_GOAL.test(objective) || context?.taskKind === 'code') {
    criteria.push({
      id: 'precision-code-validation',
      description: '代码变更已通过与任务直接相关的真实测试或构建检查',
      kind: 'required',
      evidenceLocator: 'code_validation',
      evidenceRequired: ['test result with the real command, output, and exit code'],
    });
  }
  if (criteria.length === 0) {
    criteria.push({
      id: 'precision-result',
      description: '最终结果直接满足用户原始要求，关键结论和交付位置清晰可核对',
      kind: 'required',
      evidenceLocator: 'assistant_response',
      evidenceRequired: ['runtime trace of the final assistant response'],
    });
  }
  return criteria;
}

function inferExpectedArtifact(
  objective: string,
  skillPatterns: string[]
): { description: string; locator: string } | undefined {
  const patterns = skillPatterns.join(' ').toLowerCase();
  if (SPREADSHEET_GOAL.test(objective) || patterns.includes('.xlsx')) {
    return {
      description: 'Excel 或表格产物真实存在、可以打开，关键字段和金额汇总经过确定性校验',
      locator: '.xlsx',
    };
  }
  if (DOCUMENT_GOAL.test(objective) || patterns.includes('.docx')) {
    return {
      description: 'Word 或文档产物真实存在、可以解析，正文内容满足用户明确要求',
      locator: '.docx',
    };
  }
  if (PRESENTATION_GOAL.test(objective) || patterns.includes('.pptx')) {
    return {
      description: '演示文稿产物真实存在、可以打开并包含用户要求的页面内容',
      locator: '.pptx',
    };
  }
  if (PDF_GOAL.test(objective) || patterns.includes('.pdf')) {
    return {
      description: 'PDF 产物真实存在、可以解析并包含用户要求的正文内容',
      locator: '.pdf',
    };
  }
  if (skillPatterns.length > 0) {
    return {
      description: `Skill 声明的产物真实存在并通过自身产物契约：${skillPatterns.join(', ')}`,
      locator: skillPatterns[0],
    };
  }
  return undefined;
}

function unsupportedCriterionReason(
  criterion: GoalAcceptanceCriterion,
  objective: string,
  context?: PrecisionExecutionContext
): string | undefined {
  const text = `${criterion.description} ${criterion.evidenceLocator || ''} ${criterion.evidenceRequired.join(' ')}`;
  if (PLACEHOLDER_LOCATOR.test(text)) return '引用了占位符或当前不存在的工具';
  if (context?.platform === 'win32' && LINUX_ONLY_ON_WINDOWS.test(text)) {
    return '包含仅适用于 Linux 的命令，不能作为 Windows 验收基线';
  }
  if (!UI_GOAL.test(objective) && /(?:gui_verify_vision|截图|黑屏|界面结构|启动界面)/i.test(text)) {
    return '用户任务不涉及界面，不应强加界面或截图验收';
  }
  if (!GIT_GOAL.test(objective) && /(?:git\s+diff|git差异|git 差异)/i.test(text)) {
    return '用户任务不涉及代码仓库，不应强加 Git 验收';
  }
  const toolName = criterion.evidenceLocator?.match(/^(?:tool|mcp)\s*:\s*([\w.-]+)/i)?.[1];
  if (toolName && context && !hasAvailableTool(context.availableTools, toolName)) {
    return `工具 ${toolName} 不在当前实际工具注册表中`;
  }
  return undefined;
}

function hasAvailableTool(available: string[], requested: string): boolean {
  const normalized = requested.toLowerCase();
  return available.some((tool) => {
    const candidate = tool.toLowerCase();
    return candidate === normalized || candidate.endsWith(`__${normalized}`);
  });
}

function criterionCovered(core: GoalAcceptanceCriterion, existingText: string): boolean {
  if (core.id === 'precision-artifact')
    return /(?:artifact|产物|文件存在|\.docx|\.xlsx|\.pptx|\.pdf)/i.test(existingText);
  if (core.id === 'precision-sources')
    return /(?:source url|真实来源|来源可追溯|引用链接|交叉核验)/i.test(existingText);
  if (core.id === 'precision-code-validation')
    return /(?:test result|测试(?:命令)?.*结果|测试命令|退出码|typecheck|lint|build)/i.test(
      existingText
    );
  if (core.id === 'precision-numeric-validation')
    return /(?:recomputed totals|逐项重算|总计复核|金额.*校验|税额.*校验)/i.test(existingText);
  return /(?:assistant response|最终回复|runtime trace)/i.test(existingText);
}

function relaxAmbiguousSameKindCriteria(
  criteria: GoalAcceptanceCriterion[],
  deviations: string[]
): GoalAcceptanceCriterion[] {
  const groups = new Map<string, GoalAcceptanceCriterion[]>();
  for (const criterion of criteria.filter((item) => item.kind === 'required')) {
    const kind = primaryEvidenceKind(criterion);
    const group = groups.get(kind) || [];
    group.push(criterion);
    groups.set(kind, group);
  }
  const downgrade = new Set<string>();
  for (const [kind, group] of groups) {
    if (group.length < 2) continue;
    const locators = group.map((item) => normalizeLocator(item.evidenceLocator || ''));
    const invalid =
      locators.some((locator) => locator.length < 2) || new Set(locators).size !== locators.length;
    if (!invalid) continue;
    const preferred = group.find((criterion) => criterion.id.startsWith('precision-')) || group[0];
    for (const criterion of group) {
      if (criterion.id !== preferred.id) downgrade.add(criterion.id);
    }
    deviations.push(
      `多个 ${kind} 验收项缺少可区分定位，保留用户核心结果项 ${preferred.id}，其余改为 supporting。`
    );
  }
  return criteria.map((criterion) =>
    downgrade.has(criterion.id) ? { ...criterion, kind: 'supporting' as const } : criterion
  );
}

function primaryEvidenceKind(criterion: GoalAcceptanceCriterion): string {
  const text = `${criterion.description} ${criterion.evidenceRequired.join(' ')}`;
  if (/(?:artifact|产物|文件存在|\.docx|\.xlsx|\.pptx|\.pdf)/i.test(text)) return 'artifact';
  if (/(?:test result|测试结果|退出码|vitest|lint|typecheck|build)/i.test(text))
    return 'test_result';
  if (/(?:startup|启动结果|黑屏|gui_verify)/i.test(text)) return 'startup_result';
  if (/(?:changed file|变更文件)/i.test(text)) return 'changed_file';
  if (/(?:git diff|git 差异)/i.test(text)) return 'git_diff';
  return 'runtime_trace';
}

function normalizeLocator(value: string): string {
  return value.trim().toLowerCase().replace(/\\/g, '/').replace(/\s+/g, ' ');
}

function cloneCriterion(criterion: GoalAcceptanceCriterion): GoalAcceptanceCriterion {
  return { ...criterion, evidenceRequired: [...criterion.evidenceRequired] };
}

function uniqueId(base: string, existing: string[]): string {
  if (!existing.includes(base)) return base;
  let suffix = 2;
  while (existing.includes(`${base}-${suffix}`)) suffix += 1;
  return `${base}-${suffix}`;
}
