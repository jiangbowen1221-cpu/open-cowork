import type {
  GoalEvidence,
  GoalGap,
  GoalPlan,
  GoalStrategy,
  GoalVerifierVerdict,
} from './goal-types';

function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]?.trim();
  const candidate = fenced || trimmed;
  try {
    return JSON.parse(candidate);
  } catch (error) {
    throw new Error(
      `Model returned invalid structured JSON: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function requiredString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim())
    throw new Error(`Missing required field: ${field}`);
  return value.trim();
}

function stringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'string')) {
    throw new Error(`Invalid string array: ${field}`);
  }
  return value.map((entry) => entry.trim()).filter(Boolean);
}

export function parseGoalPlanResponse(text: string): GoalPlan {
  const value = extractJson(text);
  if (!isRecord(value)) throw new Error('Goal plan must be an object.');
  if (!Array.isArray(value.steps) || value.steps.length === 0) {
    throw new Error('Goal plan must contain executable steps.');
  }
  if (!Array.isArray(value.criteria) || value.criteria.length === 0) {
    throw new Error('Goal plan must contain acceptance criteria.');
  }
  const steps = value.steps.map((entry, index) => {
    if (!isRecord(entry)) throw new Error(`Invalid plan step at index ${index}.`);
    const status = entry.status;
    if (!['pending', 'in_progress', 'completed', 'blocked'].includes(String(status))) {
      throw new Error(`Invalid plan step status at index ${index}.`);
    }
    return {
      id: requiredString(entry.id, `steps[${index}].id`),
      description: requiredString(entry.description, `steps[${index}].description`),
      criterionIds: stringArray(entry.criterionIds, `steps[${index}].criterionIds`),
      status: status as GoalPlan['steps'][number]['status'],
    };
  });
  const criteria = value.criteria.map((entry, index) => {
    if (!isRecord(entry)) throw new Error(`Invalid criterion at index ${index}.`);
    if (entry.kind !== 'required' && entry.kind !== 'supporting') {
      throw new Error(`Invalid criterion kind at index ${index}.`);
    }
    return {
      id: requiredString(entry.id, `criteria[${index}].id`),
      description: requiredString(entry.description, `criteria[${index}].description`),
      kind: entry.kind as 'required' | 'supporting',
      ...(entry.evidenceLocator === undefined
        ? {}
        : {
            evidenceLocator: requiredString(
              entry.evidenceLocator,
              `criteria[${index}].evidenceLocator`
            ),
          }),
      evidenceRequired: stringArray(entry.evidenceRequired, `criteria[${index}].evidenceRequired`),
    };
  });
  if (!criteria.some((criterion) => criterion.kind === 'required')) {
    throw new Error('Goal plan must contain a required criterion.');
  }
  return {
    title: requiredString(value.title, 'title'),
    summary: requiredString(value.summary, 'summary'),
    steps,
    criteria,
    deviations: stringArray(value.deviations ?? [], 'deviations'),
  };
}

export function parseGoalVerifierResponse(text: string): GoalVerifierVerdict {
  const value = extractJson(text);
  if (!isRecord(value) || typeof value.passed !== 'boolean' || !Array.isArray(value.gaps)) {
    throw new Error('Invalid verifier verdict.');
  }
  const gaps = value.gaps.map((entry, index) => {
    if (!isRecord(entry)) throw new Error(`Invalid verifier gap at index ${index}.`);
    if (entry.severity !== 'blocking' && entry.severity !== 'warning') {
      throw new Error(`Invalid verifier gap severity at index ${index}.`);
    }
    return {
      criterionId: requiredString(entry.criterionId, `gaps[${index}].criterionId`),
      summary: requiredString(entry.summary, `gaps[${index}].summary`),
      evidence: stringArray(entry.evidence, `gaps[${index}].evidence`),
      severity: entry.severity as 'blocking' | 'warning',
    };
  });
  return {
    passed: value.passed,
    summary: requiredString(value.summary, 'summary'),
    gaps,
    checkedCriterionIds: stringArray(value.checkedCriterionIds, 'checkedCriterionIds'),
  };
}

export function parseGoalStrategyResponse(text: string): GoalStrategy {
  const value = extractJson(text);
  if (!isRecord(value)) throw new Error('Invalid strategy response.');
  const strategy = {
    reason: requiredString(value.reason, 'reason'),
    changedApproach: stringArray(value.changedApproach, 'changedApproach'),
    nextActions: stringArray(value.nextActions, 'nextActions'),
  };
  if (strategy.changedApproach.length === 0 || strategy.nextActions.length === 0) {
    throw new Error('Strategy must change the approach and provide next actions.');
  }
  return strategy;
}

export function buildGoalPlannerPrompt(
  objective: string,
  replan?: { planBaseline: GoalPlan; currentPlan: GoalPlan; gaps: GoalGap[] }
): string {
  const replanContext = replan
    ? `

这是一次因重复失败触发的真实重新规划。必须改变执行步骤，但不得删除或弱化不可变验收基线。

不可变验收基线：
${JSON.stringify(replan.planBaseline, null, 2)}

当前计划：
${JSON.stringify(replan.currentPlan, null, 2)}

触发重新规划的真实缺口：
${JSON.stringify(replan.gaps, null, 2)}`
    : '';
  return `你是阿拉丁智能系统的目标计划器。请严格保留用户原始目标，不得缩小范围。

原始目标：
${objective}${replanContext}

生成少量、具体、可验证的步骤和验收标准。区分 required 与 supporting；可启动程序必须包含真实入口启动检查，界面必须包含结构测试和真实视觉验收。界面启动验收必须同时包含真实启动命令，以及通过 gui_verify_vision 取得截图并确认阿拉丁界面可见且没有黑屏；只有进程退出码不能证明界面可用。每个 required 标准的 description 或 evidenceRequired 必须明确写出至少一种可审计证据：测试结果、启动结果、产物存在性、Git 差异、变更文件或运行轨迹，不能只写“确认正确”“符合要求”等模糊表述。当多个 required 标准需要同一种证据类型时，每个标准必须填写 evidenceLocator，值为该标准唯一的具体命令或文件路径（视觉工具可填写唯一工具来源），保证真实证据可以准确归属；同类标准不得使用相同的 evidenceLocator。首次结果将成为不可变验收基线，后续不得静默删除或弱化标准。

只输出 JSON：{"title":"","summary":"","steps":[{"id":"","description":"","criterionIds":[""],"status":"pending"}],"criteria":[{"id":"","description":"","kind":"required","evidenceLocator":"同类证据标准使用的唯一完整命令、文件路径或工具来源；无同类冲突时可省略","evidenceRequired":[""]}],"deviations":[]}`;
}

interface VerifierPromptInput {
  objective: string;
  planBaseline: GoalPlan;
  currentPlan: GoalPlan;
  previousGaps: GoalGap[];
  evidence: GoalEvidence[];
  workerSummary: string;
  workspaceDiff: string;
}

export function buildGoalVerifierPrompt(input: VerifierPromptInput): string {
  return `你是隔离上下文中的独立只读验收器。不能相信执行者的总结，不能修改任何文件，也不能提出原始基线之外的新需求。只有真实证据足以证明全部 required 标准时才能通过。

原始目标：${input.objective}
不可变基线：${JSON.stringify(input.planBaseline)}
当前计划：${JSON.stringify(input.currentPlan)}
上一轮缺口：${JSON.stringify(input.previousGaps)}
执行者总结（仅线索，不是证据）：${input.workerSummary}
真实证据：${JSON.stringify(input.evidence)}
工作区差异：${input.workspaceDiff || '(无)'}

测试必须有实际命令和结果；跳过、硬编码、重新实现被测逻辑、缺失产物均不能通过。返工时先复查上一轮缺口。
只输出 JSON：{"passed":false,"summary":"","checkedCriterionIds":[""],"gaps":[{"criterionId":"","summary":"","evidence":[""],"severity":"blocking"}]}`;
}

interface StrategistPromptInput {
  objective: string;
  planBaseline: GoalPlan;
  gaps: GoalGap[];
  repeatCount: number;
}

export function buildGoalStrategistPrompt(input: StrategistPromptInput): string {
  return `你是目标停滞策略器。相同验收缺口已连续出现 ${input.repeatCount} 次。必须改变实现结构或验证方式，但不能删除、替换或弱化不可变验收基线。
原始目标：${input.objective}
基线：${JSON.stringify(input.planBaseline)}
重复缺口：${JSON.stringify(input.gaps)}
只输出 JSON：{"reason":"","changedApproach":[""],"nextActions":[""]}`;
}

interface WorkerContextInput {
  objective: string;
  planBaseline: GoalPlan;
  currentPlan: GoalPlan;
  gaps: GoalGap[];
  completedWork: string[];
  keyDecisions: string[];
  keyFiles: string[];
  evidenceSummary: string[];
  nextStep: string;
}

export function buildGoalWorkerContext(input: WorkerContextInput): string {
  return `<goal_state>
原始目标：${input.objective}
不可变验收基线：${JSON.stringify(input.planBaseline)}
当前计划：${JSON.stringify(input.currentPlan)}
未解决验收缺口：${JSON.stringify(input.gaps)}
已完成工作：${JSON.stringify(input.completedWork)}
关键决策：${JSON.stringify(input.keyDecisions)}
关键文件：${JSON.stringify(input.keyFiles)}
测试与产物证据：${JSON.stringify(input.evidenceSummary)}
当前下一步：${input.nextStep}
工作模型不能自行把整个目标标记为完成；请继续实际执行并留下可核验结果。
</goal_state>`;
}
