import { useState } from 'react';
import { AlertTriangle, Check, MoonStar, Play, X } from 'lucide-react';
import type {
  MemoryDreamCandidate,
  MemoryDreamReviewInput,
  MemoryDreamRun,
} from '../../../shared/memory-contracts';

interface MemoryDreamPanelProps {
  busy: boolean;
  runs: MemoryDreamRun[];
  candidates: MemoryDreamCandidate[];
  onRun: () => void;
  onReview: (candidate: MemoryDreamCandidate, input: Omit<MemoryDreamReviewInput, 'actor'>) => void;
}

const riskLabels = {
  low: '低风险',
  medium: '中风险',
  high: '高风险',
} as const;

const kindLabels = {
  derive: '事实提炼',
  promote: '层级晋升',
  merge: '重复合并',
  conflict: '冲突裁决',
  agent_update: 'Agent 草案',
  skill_update: 'Skill 草案',
} as const;

export function MemoryDreamPanel({
  busy,
  runs,
  candidates,
  onRun,
  onReview,
}: MemoryDreamPanelProps) {
  const [resolutions, setResolutions] = useState<Record<string, string>>({});
  const latestRun = runs[0];

  return (
    <section
      aria-labelledby="memory-dream-title"
      className="rounded-2xl border border-border-subtle bg-surface/55"
    >
      <header className="flex items-start justify-between gap-4 border-b border-border-muted px-5 py-4">
        <div>
          <div className="flex items-center gap-2">
            <MoonStar className="h-4 w-4 text-accent" aria-hidden="true" />
            <h2 id="memory-dream-title" className="font-semibold text-text-primary">
              Auto Dream
            </h2>
          </div>
          <p className="mt-1 text-xs leading-5 text-text-muted">
            在空闲时整理 L0→L3、识别重复与冲突；高风险变更始终由你批准。
          </p>
        </div>
        <button
          type="button"
          onClick={onRun}
          disabled={busy}
          className="flex flex-none items-center gap-2 rounded-xl bg-accent px-3 py-2 text-sm font-medium text-white transition-opacity disabled:cursor-wait disabled:opacity-60"
        >
          <Play className="h-3.5 w-3.5" aria-hidden="true" />
          {busy ? '正在整理' : '立即整理'}
        </button>
      </header>

      {latestRun ? (
        <div className="grid grid-cols-2 gap-px border-b border-border-muted bg-border-muted sm:grid-cols-4">
          <Metric label="扫描" value={`已扫描 ${latestRun.stats.scanned} 条`} />
          <Metric label="自动派生" value={`${latestRun.stats.autoApplied} 条`} />
          <Metric label="已过期" value={`${latestRun.stats.expired} 条`} />
          <Metric
            label={latestRun.status === 'failed' ? '失败原因' : '待审核'}
            value={
              latestRun.status === 'failed'
                ? latestRun.error || '未知错误'
                : `${latestRun.stats.candidatesCreated - latestRun.stats.autoApplied} 条`
            }
            danger={latestRun.status === 'failed'}
          />
        </div>
      ) : null}

      <div className="max-h-[28rem] overflow-y-auto p-4 [content-visibility:auto]">
        {candidates.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border px-4 py-8 text-center">
            <p className="text-sm font-medium text-text-primary">当前没有待审核候选</p>
            <p className="mt-1 text-xs text-text-muted">
              运行整理后，系统只会把需要你判断的内容放在这里。
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {candidates.map((candidate) => {
              const resolution = resolutions[candidate.id] || '';
              const conflictNeedsResolution = candidate.kind === 'conflict';
              return (
                <article
                  key={candidate.id}
                  data-dream-candidate={candidate.id}
                  className="rounded-xl border border-border-subtle bg-background/65 p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="rounded-md bg-surface-hover px-2 py-1 text-text-secondary">
                          {kindLabels[candidate.kind]}
                        </span>
                        <span
                          className={`rounded-md px-2 py-1 ${
                            candidate.risk === 'high'
                              ? 'bg-error/10 text-error'
                              : candidate.risk === 'medium'
                                ? 'bg-warning/10 text-warning'
                                : 'bg-success/10 text-success'
                          }`}
                        >
                          {riskLabels[candidate.risk]}
                        </span>
                      </div>
                      <h3 className="mt-2 text-sm font-semibold text-text-primary">
                        {candidate.title}
                      </h3>
                      <p className="mt-1 text-xs leading-5 text-text-secondary">
                        {candidate.reason}
                      </p>
                    </div>
                    <span className="flex-none text-[11px] tabular-nums text-text-muted">
                      {Math.round(candidate.confidence * 100)}% 置信度
                    </span>
                  </div>

                  <div className="mt-3 whitespace-pre-wrap rounded-lg bg-surface/70 px-3 py-2 text-xs leading-5 text-text-secondary">
                    {candidate.content}
                  </div>
                  <div className="mt-2 text-[11px] text-text-muted">
                    查看 {candidate.sourceAssetIds.length} 条来源
                  </div>

                  {conflictNeedsResolution ? (
                    <label className="mt-3 block text-xs text-text-secondary">
                      <span className="mb-1.5 flex items-center gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
                        冲突候选必须填写裁决内容
                      </span>
                      <textarea
                        value={resolution}
                        onChange={(event) =>
                          setResolutions((current) => ({
                            ...current,
                            [candidate.id]: event.target.value,
                          }))
                        }
                        rows={2}
                        placeholder="填写确认后的事实；原版本会保留在历史中"
                        className="w-full resize-y rounded-lg border border-border bg-background px-3 py-2 text-xs text-text-primary outline-none focus:border-accent"
                      />
                    </label>
                  ) : null}

                  <div className="mt-3 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => onReview(candidate, { decision: 'reject' })}
                      className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-text-secondary hover:bg-surface-hover"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      拒绝
                    </button>
                    <button
                      type="button"
                      disabled={conflictNeedsResolution && !resolution.trim()}
                      onClick={() =>
                        onReview(candidate, {
                          decision: 'approve',
                          resolutionContent: conflictNeedsResolution
                            ? resolution.trim()
                            : undefined,
                        })
                      }
                      className="flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      批准
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

function Metric({
  label,
  value,
  danger = false,
}: {
  label: string;
  value: string;
  danger?: boolean;
}) {
  return (
    <div className="min-w-0 bg-surface/90 px-4 py-3">
      <div className="text-[10px] uppercase tracking-wide text-text-muted">{label}</div>
      <div
        className={`mt-1 truncate text-xs font-medium ${danger ? 'text-error' : 'text-text-primary'}`}
        title={value}
      >
        {value}
      </div>
    </div>
  );
}
