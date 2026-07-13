import { useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Loader2, RotateCcw } from 'lucide-react';
import type { AgentRun, ArtifactValidationReport } from '../types';

interface RunStatusPanelProps {
  run: AgentRun;
  onResumed?: () => void | Promise<void>;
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
  loop_guard: '重复调用保护',
  cancelled: '用户取消',
  unknown: '未知错误',
};

function getValidation(run: AgentRun): ArtifactValidationReport | null {
  const summary = run.workflowSummary;
  if (!summary || typeof summary !== 'object') return null;
  const validation = (summary as { artifactValidation?: unknown }).artifactValidation;
  if (!validation || typeof validation !== 'object') return null;
  return validation as ArtifactValidationReport;
}

export function RunStatusPanel({ run, onResumed }: RunStatusPanelProps) {
  const [isResuming, setIsResuming] = useState(false);
  const [resumeError, setResumeError] = useState('');
  const validation = getValidation(run);
  const canResume =
    run.status === 'interrupted' || (run.status === 'failed' && Boolean(run.retryable));

  const handleResume = async () => {
    if (isResuming) return;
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

  const StatusIcon =
    run.status === 'completed'
      ? CheckCircle2
      : run.status === 'failed' || run.status === 'interrupted'
        ? AlertTriangle
        : Activity;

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
