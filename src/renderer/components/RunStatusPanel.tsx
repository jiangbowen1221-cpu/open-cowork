import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Square,
  Undo2,
} from 'lucide-react';
import type { AgentGoal, AgentRun, ArtifactValidationReport } from '../types';

interface RunStatusPanelProps {
  run?: AgentRun;
  goal?: AgentGoal | null;
  onResumed?: () => void | Promise<void>;
  onGoalChanged?: (goal: AgentGoal) => void;
  onReturnToChat?: () => void;
}

const statusLabels: Record<AgentRun['status'], string> = {
  queued: '等待执行',
  running: '执行中',
  awaiting_permission: '等待授权',
  cancelling: '正在停止',
  interrupted: '意外中断',
  completed: '已完成',
  failed: '执行失败',
  cancelled: '已取消',
};

const failureLabels: Record<string, string> = {
  provider_config: '模型配置',
  auth: '身份认证',
  rate_limit: '调用频率限制',
  network: '网络连接',
  timeout: '执行超时',
  permission_denied: '权限不足',
  mcp: 'MCP 工具',
  sandbox: '沙盒环境',
  tool_runtime: '工具执行',
  command_not_found: '命令不存在',
  invalid_arguments: '参数错误',
  file_conflict: '文件冲突',
  model_format: '模型格式',
  loop_guard: '重复调用保护',
  cancelled: '用户取消',
  unknown: '未知错误',
};

function getValidation(run?: AgentRun): ArtifactValidationReport | null {
  if (!run) return null;
  const summary = run.workflowSummary;
  if (!summary || typeof summary !== 'object') return null;
  const validation = (summary as { artifactValidation?: unknown }).artifactValidation;
  if (!validation || typeof validation !== 'object') return null;
  return validation as ArtifactValidationReport;
}

const goalStatusLabels: Record<AgentGoal['status'], string> = {
  active: '已创建',
  planning: '正在规划',
  executing: '正在执行',
  verifying: '独立验收',
  repairing: '自动返工',
  paused: '已暂停',
  interrupted: '意外中断',
  blocked: '存在阻断',
  budget_limited: '达到预算限制',
  completed: '验收完成',
  cancelled: '已取消',
  failed: '执行失败',
};

export function RunStatusPanel({
  run,
  goal,
  onResumed,
  onGoalChanged,
  onReturnToChat,
}: RunStatusPanelProps) {
  const [isResuming, setIsResuming] = useState(false);
  const [goalAction, setGoalAction] = useState<'pause' | 'resume' | 'cancel' | null>(null);
  const [resumeError, setResumeError] = useState('');
  const validation = getValidation(run);
  const canResume =
    run !== undefined &&
    (run.status === 'interrupted' || (run.status === 'failed' && Boolean(run.retryable)));

  const handleResume = async () => {
    if (isResuming || !run) return;
    setIsResuming(true);
    setResumeError('');
    try {
      await window.electronAPI.runs.resume(run.id);
      await onResumed?.();
    } catch (error) {
      setResumeError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsResuming(false);
    }
  };

  const handleGoalAction = async (action: 'pause' | 'resume' | 'cancel') => {
    if (!goal || goalAction) return;
    setGoalAction(action);
    setResumeError('');
    try {
      const updated = await window.electronAPI.goals[action](goal.id);
      onGoalChanged?.(updated);
    } catch (error) {
      setResumeError(error instanceof Error ? error.message : String(error));
    } finally {
      setGoalAction(null);
    }
  };

  const StatusIcon =
    goal?.status === 'completed' || run?.status === 'completed'
      ? CheckCircle2
      : goal && ['failed', 'interrupted', 'blocked'].includes(goal.status)
        ? AlertTriangle
        : run?.status === 'failed' || run?.status === 'interrupted'
          ? AlertTriangle
          : Activity;

  if (goal) {
    const canPause = ['active', 'planning', 'executing', 'verifying', 'repairing'].includes(
      goal.status
    );
    const canContinue = ['paused', 'interrupted', 'blocked', 'budget_limited'].includes(
      goal.status
    );
    const canCancel = !['completed', 'cancelled', 'failed'].includes(goal.status);
    const elapsedMs = ['completed', 'cancelled', 'failed', 'paused', 'blocked'].includes(
      goal.status
    )
      ? goal.budget.elapsedMs
      : Math.max(goal.budget.elapsedMs, Date.now() - new Date(goal.createdAt).getTime());
    return (
      <section className="mb-3 rounded-xl border border-accent/25 bg-accent/5 px-4 py-3 text-sm">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="flex min-w-0 items-center gap-2 font-medium text-text-primary">
            <StatusIcon className="h-4 w-4 shrink-0 text-accent" />
            <span className="truncate">长期目标 · {goal.name}</span>
          </span>
          <span className="rounded-full bg-background px-2 py-0.5 text-xs text-text-secondary">
            {goalStatusLabels[goal.status]}
          </span>
          <span className="text-xs text-text-muted">阶段：{goal.phase}</span>
          <span className="text-xs text-text-muted">工作 {goal.workerRounds} 轮</span>
          <span className="text-xs text-text-muted">验收 {goal.verifierRounds} 轮</span>
          <span className="text-xs text-text-muted">
            已运行 {Math.max(0, Math.round(elapsedMs / 1000))} 秒
          </span>
        </div>
        {goal.currentAction && (
          <div className="mt-2 text-xs leading-5 text-text-secondary">
            正在做：{goal.currentAction}
          </div>
        )}
        {goal.gaps.length > 0 && (
          <div className="mt-2 text-xs leading-5 text-error">
            最近验收缺口：
            {goal.gaps
              .slice(0, 3)
              .map((gap) => gap.summary)
              .join('；')}
          </div>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {canPause && (
            <button
              type="button"
              disabled={Boolean(goalAction)}
              onClick={() => void handleGoalAction('pause')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border-muted bg-background px-3 py-1.5 text-xs text-text-secondary hover:bg-surface-hover disabled:opacity-60"
            >
              {goalAction === 'pause' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Pause className="h-3.5 w-3.5" />
              )}
              暂停
            </button>
          )}
          {canContinue && (
            <button
              type="button"
              disabled={Boolean(goalAction)}
              onClick={() => void handleGoalAction('resume')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-hover disabled:opacity-60"
            >
              {goalAction === 'resume' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              继续
            </button>
          )}
          {canCancel && (
            <button
              type="button"
              disabled={Boolean(goalAction)}
              onClick={() => void handleGoalAction('cancel')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-error/30 px-3 py-1.5 text-xs text-error hover:bg-error/10 disabled:opacity-60"
            >
              <Square className="h-3.5 w-3.5" />
              取消
            </button>
          )}
          <button
            type="button"
            onClick={onReturnToChat}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border-muted px-3 py-1.5 text-xs text-text-secondary hover:bg-surface-hover"
          >
            <Undo2 className="h-3.5 w-3.5" />
            返回普通对话
          </button>
        </div>
        {resumeError && <div className="mt-2 text-xs text-error">操作失败：{resumeError}</div>}
      </section>
    );
  }

  if (!run) return null;

  return (
    <section className="mb-3 rounded-xl border border-border-muted bg-surface-secondary/70 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="flex items-center gap-2 font-medium text-text-primary">
          <StatusIcon className="h-4 w-4 text-accent" />
          执行进度
        </span>
        <span className="rounded-full bg-background px-2 py-0.5 text-xs text-text-secondary">
          {statusLabels[run.status]}
        </span>
        <span className="text-xs text-text-muted">阶段：{run.workflowPhase || run.phase}</span>
        <span className="text-xs text-text-muted">第 {run.attemptNumber || 1} 次执行</span>
      </div>

      {validation && !validation.passed && (
        <div className="mt-2 text-xs leading-5 text-error">
          产物校验未通过：{validation.errors.slice(0, 2).join('；') || '输出不符合技能契约'}
        </div>
      )}

      {run.errorMessage && (
        <div className="mt-2 text-xs leading-5 text-text-secondary">
          {run.errorCategory ? `${failureLabels[run.errorCategory] || run.errorCategory}：` : ''}
          {run.errorMessage}
          {run.retryable ? '（可恢复）' : ''}
        </div>
      )}

      {canResume && (
        <button
          type="button"
          onClick={handleResume}
          disabled={isResuming}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-accent/30 bg-accent/10 px-3 py-1.5 text-xs font-medium text-accent hover:bg-accent/15 disabled:opacity-60"
        >
          {isResuming ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RotateCcw className="h-3.5 w-3.5" />
          )}
          从检查点恢复
        </button>
      )}

      {resumeError && <div className="mt-2 text-xs text-error">恢复失败：{resumeError}</div>}
    </section>
  );
}
