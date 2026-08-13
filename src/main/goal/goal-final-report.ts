import type { GoalEvidence, GoalRecord, GoalStatus } from './goal-types';

const MAX_ARTIFACTS = 8;
const MAX_VERIFICATION_ITEMS = 6;
const MAX_REMAINING_ITEMS = 5;
const MAX_POLISHED_OVERVIEW_CHARS = 240;

const STATUS_LABELS: Record<GoalStatus, string> = {
  active: '已创建',
  planning: '正在规划',
  executing: '正在执行',
  verifying: '正在验收',
  repairing: '正在返工',
  paused: '已暂停',
  interrupted: '意外中断',
  blocked: '存在阻断',
  budget_limited: '达到执行限制',
  completed: '验收通过',
  cancelled: '已取消',
  failed: '执行失败',
};

export interface GoalFinalReportFacts {
  goalId: string;
  objective: string;
  status: GoalStatus;
  statusLabel: string;
  overviewFallback: string;
  artifacts: string[];
  artifactsOmitted: number;
  verification: string[];
  verificationOmitted: number;
  remainingIssues: string[];
  remainingIssuesOmitted: number;
  nextAction: string;
  requiredCriteriaCount: number;
  workerRounds: number;
  verifierRounds: number;
}

export function buildGoalFinalReportFacts(
  goal: GoalRecord,
  evidence: readonly GoalEvidence[]
): GoalFinalReportFacts {
  const artifactCandidates = evidence
    .filter(
      (item) => item.kind === 'changed_file' || (item.kind === 'artifact' && item.passed === true)
    )
    .map((item) => item.source);
  const allArtifacts = uniqueMeaningful(artifactCandidates);

  const verificationCandidates = evidence
    .filter(
      (item) =>
        item.passed === true &&
        (item.kind === 'test_result' || item.kind === 'startup_result' || item.kind === 'artifact')
    )
    .map((item) => item.summary);
  const allVerification = uniqueMeaningful(verificationCandidates);

  const failedEvidence = evidence
    .filter((item) => item.passed === false && item.kind === 'artifact')
    .map((item) => item.summary);
  const allRemainingIssues = uniqueMeaningful([
    ...goal.gaps.map((gap) => gap.summary),
    ...(goal.status === 'completed' ? [] : failedEvidence),
  ]);
  if (
    goal.status !== 'completed' &&
    goal.status !== 'cancelled' &&
    allRemainingIssues.length === 0 &&
    goal.currentAction?.trim()
  ) {
    allRemainingIssues.push(goal.currentAction.trim());
  }

  const requiredCriteriaCount =
    goal.planBaseline?.criteria.filter((criterion) => criterion.kind === 'required').length || 0;

  return {
    goalId: goal.id,
    objective: goal.objective,
    status: goal.status,
    statusLabel: STATUS_LABELS[goal.status],
    overviewFallback: fallbackOverview(goal.status),
    artifacts: allArtifacts.slice(0, MAX_ARTIFACTS),
    artifactsOmitted: Math.max(0, allArtifacts.length - MAX_ARTIFACTS),
    verification: allVerification.slice(0, MAX_VERIFICATION_ITEMS),
    verificationOmitted: Math.max(0, allVerification.length - MAX_VERIFICATION_ITEMS),
    remainingIssues: allRemainingIssues.slice(0, MAX_REMAINING_ITEMS),
    remainingIssuesOmitted: Math.max(0, allRemainingIssues.length - MAX_REMAINING_ITEMS),
    nextAction: nextActionForStatus(goal.status),
    requiredCriteriaCount,
    workerRounds: goal.workerRounds,
    verifierRounds: goal.verifierRounds,
  };
}

export function buildGoalFinalPolishPrompt(facts: GoalFinalReportFacts): string {
  const factualInput = {
    objective: facts.objective.slice(0, 1_200),
    status: facts.statusLabel,
    fallbackOverview: facts.overviewFallback,
    artifacts: facts.artifacts,
    verification: facts.verification,
    remainingIssues: facts.remainingIssues,
  };
  return `请根据下面已核实的事实，将 fallbackOverview 改写成一段易读的中文结论。
严格要求：
- 只输出一段纯文本，1 至 2 句，不要标题、列表或 Markdown。
- 不得添加事实中没有的完成项、文件、路径、测试或验收结论。
- 不要输出 JSON、证据编号、内部角色名称或技术实现细节。

已核实事实：${JSON.stringify(factualInput)}`;
}

export function normalizeGoalFinalOverview(text: string): string | undefined {
  const normalized = text
    .trim()
    .replace(/^```(?:text|markdown)?\s*/i, '')
    .replace(/```$/i, '')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized || normalized.length > MAX_POLISHED_OVERVIEW_CHARS) return undefined;
  if (/^(?:#{1,6}\s|[-*+]\s|\d+[.)]\s)/.test(normalized)) return undefined;
  if (['{', '}', '[', ']'].some((character) => normalized.includes(character))) return undefined;
  if (/(?:[a-z]:[\\/]|(?:[\w.-]+[\\/])+[\w.-]+\.[a-z0-9]+)/i.test(normalized)) {
    return undefined;
  }
  const sentenceCount = normalized.split(/[。！？!?]+/).filter(Boolean).length;
  return sentenceCount <= 2 ? normalized : undefined;
}

export function renderGoalFinalReport(
  facts: GoalFinalReportFacts,
  polishedOverview?: string
): string {
  const overview = polishedOverview || facts.overviewFallback;
  const artifactLines =
    facts.artifacts.length > 0
      ? facts.artifacts.map((artifact) => `- ${formatInlineCode(artifact)}`)
      : ['- 本次任务未生成独立文件；主要结果已在上方执行回复中给出。'];
  if (facts.artifactsOmitted > 0) {
    artifactLines.push(`- 其余 ${facts.artifactsOmitted} 个产物或变更可在执行过程中查看。`);
  }

  const verificationLines = facts.verification.map((item) => `- ${item}`);
  if (verificationLines.length === 0) {
    verificationLines.push(
      facts.status === 'completed'
        ? `- 已完成独立验收${
            facts.requiredCriteriaCount > 0
              ? `，${facts.requiredCriteriaCount} 项必选标准全部通过`
              : ''
          }。`
        : '- 尚未取得足以完成全部验收的结果。'
    );
  }
  if (facts.verificationOmitted > 0) {
    verificationLines.push(`- 其余 ${facts.verificationOmitted} 条验证记录可在执行过程中查看。`);
  }

  const remainingLines =
    facts.remainingIssues.length > 0
      ? facts.remainingIssues.map((item) => `- ${item}`)
      : [facts.status === 'completed' ? '- 无。' : '- 未记录额外的验收缺口。'];
  if (facts.remainingIssuesOmitted > 0) {
    remainingLines.push(`- 其余 ${facts.remainingIssuesOmitted} 项可在执行过程中查看。`);
  }

  return [
    '## 精准任务结果',
    '',
    `**状态：${facts.statusLabel}**`,
    '',
    overview,
    '',
    '### 交付内容',
    ...artifactLines,
    '',
    '### 验收结果',
    ...verificationLines,
    '',
    '### 未完成事项',
    ...remainingLines,
    '',
    '### 下一步',
    facts.nextAction,
  ].join('\n');
}

function fallbackOverview(status: GoalStatus): string {
  switch (status) {
    case 'completed':
      return '任务已完成，并已通过精准模式的逐项验收。';
    case 'paused':
      return '任务已暂停，当前进度和已取得的结果已保存。';
    case 'interrupted':
      return '任务意外中断，已完成的进度仍然保留。';
    case 'blocked':
      return '任务当前无法继续，已保存现有进度和阻断原因。';
    case 'budget_limited':
      return '任务已达到当前执行限制，进度已保存，但尚未完成全部验收。';
    case 'cancelled':
      return '任务已按用户要求取消，不会继续执行或调用模型。';
    case 'failed':
      return '任务未能完成，执行过程中出现了无法自动恢复的问题。';
    default:
      return '任务尚未结束，以下是当前阶段的结果。';
  }
}

function nextActionForStatus(status: GoalStatus): string {
  switch (status) {
    case 'completed':
      return '可直接查看或使用上述交付内容。';
    case 'paused':
    case 'interrupted':
    case 'budget_limited':
      return '点击“继续”，系统会从已保存的进度恢复并重新核验。';
    case 'blocked':
      return '解决上述阻断后点击“继续”。';
    case 'cancelled':
      return '如仍需要完成该目标，请重新发起精准任务。';
    case 'failed':
      return '检查上述问题后重新发起任务，或调整条件后再试。';
    default:
      return '继续等待当前任务完成。';
  }
}

function uniqueMeaningful(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const normalized = value.trim();
    if (!normalized) continue;
    const key = normalized.replace(/\\/g, '/').toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(normalized);
  }
  return result;
}

function formatInlineCode(value: string): string {
  return value.includes('`') ? value.replace(/`/g, "'") : `\`${value}\``;
}
