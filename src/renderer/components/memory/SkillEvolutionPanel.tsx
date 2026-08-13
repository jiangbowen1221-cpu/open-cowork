import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Beaker,
  CheckCircle2,
  ChevronRight,
  FlaskConical,
  GitBranch,
  History,
  Plus,
  RefreshCw,
  Rocket,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  SkillCandidate,
  SkillCandidateCreateInput,
  SkillCanaryMetrics,
  SkillEvaluation,
  SkillObservation,
  SkillVersion,
} from '../../../shared/memory-contracts';

interface SkillEvolutionViewProps {
  state: 'loading' | 'ready' | 'error';
  error?: string | null;
  candidates: SkillCandidate[];
  selected: SkillCandidate | null;
  observations: SkillObservation[];
  evaluations: SkillEvaluation[];
  metrics: SkillCanaryMetrics | null;
  versions: SkillVersion[];
  busy: boolean;
  onSelect: (candidate: SkillCandidate) => void;
  onCreate: () => void;
  onEvaluate: (candidate: SkillCandidate) => void;
  onStartCanary: (candidate: SkillCandidate, percent: number) => void;
  onCompleteCanary: (candidate: SkillCandidate) => void;
  onPromote: (candidate: SkillCandidate) => void;
  onRollback: (candidate: SkillCandidate, version: number) => void;
  onRetry: () => void;
}

const statusLabels: Record<SkillCandidate['status'], string> = {
  draft: '待评测',
  evaluating: '评测中',
  evaluation_failed: '评测未通过',
  ready_for_canary: '评测通过',
  canary: '灰度中',
  ready_for_promotion: '可发布',
  promoted: '已发布',
  rejected: '已淘汰',
  rolled_back: '已回滚',
};

export function SkillEvolutionView({
  state,
  error,
  candidates,
  selected,
  observations,
  evaluations,
  metrics,
  versions,
  busy,
  onSelect,
  onCreate,
  onEvaluate,
  onStartCanary,
  onCompleteCanary,
  onPromote,
  onRollback,
  onRetry,
}: SkillEvolutionViewProps) {
  const [canaryPercent, setCanaryPercent] = useState(10);

  if (state === 'loading') {
    return (
      <div className="grid h-full grid-cols-[16rem_minmax(0,1fr)] gap-4 p-5" aria-busy="true">
        <div className="animate-pulse rounded-2xl bg-surface/70" />
        <div className="animate-pulse rounded-2xl bg-surface/70" />
      </div>
    );
  }
  if (state === 'error') {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <div role="alert" className="max-w-md rounded-2xl border border-error/30 bg-error/5 p-5">
          <h2 className="font-semibold text-text-primary">Skill 进化暂时无法加载</h2>
          <p className="mt-2 text-sm text-text-secondary">{error || '未知错误'}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-4 flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm"
          >
            <RefreshCw className="h-4 w-4" />
            重新加载
          </button>
        </div>
      </div>
    );
  }
  if (!selected) {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <div className="max-w-md rounded-2xl border border-dashed border-border px-8 py-10 text-center">
          <Sparkles className="mx-auto h-8 w-8 text-accent" />
          <h2 className="mt-4 text-lg font-semibold text-text-primary">还没有 Skill 候选</h2>
          <p className="mt-2 text-sm leading-6 text-text-muted">
            从真实成功与失败记录出发，创建一个可评测、可灰度、可回滚的改进候选。
          </p>
          <button
            type="button"
            onClick={onCreate}
            className="mt-5 rounded-xl bg-accent px-4 py-2 text-sm font-medium text-white"
          >
            创建候选
          </button>
        </div>
      </div>
    );
  }

  const latestEvaluation = evaluations[0];
  return (
    <div className="grid h-full min-h-0 grid-cols-[16rem_minmax(0,1fr)] overflow-hidden">
      <aside className="min-h-0 border-r border-border-muted p-3">
        <div className="flex items-center justify-between px-2 py-2">
          <div>
            <h2 className="text-sm font-semibold text-text-primary">Skill 进化</h2>
            <p className="mt-0.5 text-[11px] text-text-muted">{candidates.length} 个候选</p>
          </div>
          <button
            type="button"
            onClick={onCreate}
            aria-label="创建候选"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-border"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-2 space-y-1 overflow-y-auto">
          {candidates.map((candidate) => (
            <button
              key={candidate.id}
              type="button"
              onClick={() => onSelect(candidate)}
              aria-current={candidate.id === selected.id ? 'page' : undefined}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left ${candidate.id === selected.id ? 'bg-accent/10' : 'hover:bg-surface-hover'}`}
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface">
                <FlaskConical className="h-4 w-4 text-text-secondary" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-text-primary">
                  {candidate.title}
                </span>
                <span className="block truncate text-[11px] text-text-muted">
                  {statusLabels[candidate.status]} · {candidate.skillId}
                </span>
              </span>
              <ChevronRight className="h-3.5 w-3.5 text-text-muted" />
            </button>
          ))}
        </div>
      </aside>

      <main className="min-h-0 overflow-y-auto p-5 [content-visibility:auto]">
        <section className="rounded-2xl border border-border-subtle bg-surface/55 p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold text-text-primary">{selected.title}</h2>
                <span className="rounded-md bg-accent/10 px-2 py-1 text-[11px] text-accent">
                  {statusLabels[selected.status]}
                </span>
                <span className="rounded-md bg-surface-hover px-2 py-1 text-[11px] text-text-secondary">
                  {selected.risk} risk
                </span>
              </div>
              <p className="mt-1 text-xs text-text-muted">
                {selected.skillId} · {selected.sourceObservationIds.length} 条来源
              </p>
            </div>
            <button
              type="button"
              disabled={busy || selected.status !== 'ready_for_promotion'}
              onClick={() => onPromote(selected)}
              className="flex items-center gap-2 rounded-xl bg-accent px-3 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Rocket className="h-4 w-4" />
              正式发布
            </button>
          </div>
          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            <div className="rounded-xl border border-border bg-background/70 p-4">
              <div className="text-[10px] uppercase tracking-wide text-text-muted">
                当前 SKILL.md 快照
              </div>
              <div className="mt-2 text-xs text-text-secondary">
                {selected.baseSnapshot.files.length} 个文件 ·{' '}
                {selected.baseSnapshot.hash.slice(0, 10)}
              </div>
            </div>
            <div className="rounded-xl border border-accent/25 bg-accent/5 p-4">
              <div className="text-[10px] uppercase tracking-wide text-accent">候选 SKILL.md</div>
              <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap text-xs leading-5 text-text-secondary">
                {selected.proposedSkillMd}
              </pre>
            </div>
          </div>
        </section>

        <section className="mt-4 grid gap-4 xl:grid-cols-2">
          <div className="rounded-2xl border border-border-subtle bg-surface/55 p-5">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-accent" />
              <h2 className="font-semibold text-text-primary">来源证据</h2>
            </div>
            <div className="mt-4 space-y-2">
              {observations.length ? (
                observations.map((observation) => (
                  <div
                    key={observation.id}
                    className="rounded-xl border border-border bg-background/70 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-text-primary">
                        {observation.outcome === 'failure'
                          ? '失败观察'
                          : observation.outcome === 'success'
                            ? '成功观察'
                            : '部分成功'}
                      </span>
                      <span className="text-[11px] text-text-muted">{observation.sessionId}</span>
                    </div>
                    <p className="mt-2 text-xs leading-5 text-text-secondary">
                      {observation.summary}
                    </p>
                  </div>
                ))
              ) : (
                <p className="text-xs text-text-muted">该候选由人工直接创建，没有绑定观察。</p>
              )}
            </div>
          </div>
          <div className="rounded-2xl border border-border-subtle bg-surface/55 p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Beaker className="h-4 w-4 text-accent" />
                <h2 className="font-semibold text-text-primary">评测门</h2>
              </div>
              <button
                type="button"
                disabled={busy || !['draft', 'evaluation_failed'].includes(selected.status)}
                onClick={() => onEvaluate(selected)}
                className="rounded-lg border border-border px-3 py-1.5 text-xs disabled:opacity-40"
              >
                运行评测
              </button>
            </div>
            {latestEvaluation ? (
              <div className="mt-4">
                <div
                  className={`flex items-center gap-2 text-sm font-medium ${latestEvaluation.passed ? 'text-success' : 'text-error'}`}
                >
                  {latestEvaluation.passed ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : (
                    <ShieldAlert className="h-4 w-4" />
                  )}
                  {latestEvaluation.passed ? '评测通过' : '评测未通过'} ·{' '}
                  {Math.round(latestEvaluation.score * 100)}%
                </div>
                <div className="mt-3 space-y-2">
                  {latestEvaluation.results.map((result) => (
                    <div
                      key={result.fixtureId}
                      className="rounded-lg bg-background/70 px-3 py-2 text-xs text-text-secondary"
                    >
                      {result.fixtureId}: {result.details}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="mt-4 text-xs text-text-muted">尚未运行固定用例与结构校验。</p>
            )}
          </div>
        </section>

        <section className="mt-4 rounded-2xl border border-border-subtle bg-surface/55 p-5">
          <div className="flex items-center gap-2">
            <GitBranch className="h-4 w-4 text-accent" />
            <h2 className="font-semibold text-text-primary">灰度与对照</h2>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-4">
            <Metric label="候选样本" value={String(metrics?.candidateSamples || 0)} />
            <Metric
              label="候选成功率"
              value={`${Math.round((metrics?.candidateSuccessRate || 0) * 100)}%`}
            />
            <Metric
              label="对照成功率"
              value={`${Math.round((metrics?.controlSuccessRate || 0) * 100)}%`}
            />
            <Metric
              label="安全违规"
              value={String(metrics?.safetyViolations || 0)}
              danger={Boolean(metrics?.safetyViolations)}
            />
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <input
              aria-label="灰度百分比"
              type="number"
              min={1}
              max={100}
              value={canaryPercent}
              onChange={(event) => setCanaryPercent(Number(event.target.value))}
              className="w-20 rounded-lg border border-border bg-background px-2 py-1.5 text-xs"
            />
            <button
              type="button"
              disabled={busy || selected.status !== 'ready_for_canary'}
              onClick={() => onStartCanary(selected, canaryPercent)}
              className="rounded-lg border border-accent/30 px-3 py-1.5 text-xs font-medium text-accent disabled:opacity-40"
            >
              启动灰度
            </button>
            <button
              type="button"
              disabled={busy || selected.status !== 'canary'}
              onClick={() => onCompleteCanary(selected)}
              className="rounded-lg border border-border px-3 py-1.5 text-xs disabled:opacity-40"
            >
              结束灰度并判定
            </button>
            <span className="text-[11px] text-text-muted">
              当前 {selected.canaryPercent}% 会话使用候选，其余保持原版本。
            </span>
          </div>
        </section>

        <section className="mt-4 rounded-2xl border border-border-subtle bg-surface/55 p-5">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-accent" />
            <h2 className="font-semibold text-text-primary">版本与回滚</h2>
          </div>
          <div className="mt-4 space-y-2">
            {versions.length ? (
              versions.map((version) => (
                <div
                  key={version.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/70 p-3"
                >
                  <div>
                    <div className="text-xs font-medium text-text-primary">
                      版本 {version.version} · {version.status}
                    </div>
                    <div className="mt-1 text-[11px] text-text-muted">
                      {version.changeReason} · {version.snapshot.files.length} 个文件
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={busy || version.status === 'active'}
                    onClick={() => onRollback(selected, version.version)}
                    className="rounded-lg border border-border px-3 py-1.5 text-[11px] disabled:opacity-40"
                  >
                    回滚到此版本
                  </button>
                </div>
              ))
            ) : (
              <p className="text-xs text-text-muted">首次发布后会保存完整文件快照。</p>
            )}
          </div>
        </section>
      </main>
    </div>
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
    <div className="rounded-xl bg-background/70 p-3">
      <div className="text-[10px] uppercase tracking-wide text-text-muted">{label}</div>
      <div className={`mt-1 text-sm font-semibold ${danger ? 'text-error' : 'text-text-primary'}`}>
        {value}
      </div>
    </div>
  );
}

export function SkillEvolutionPanel() {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<SkillCandidate[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [observations, setObservations] = useState<SkillObservation[]>([]);
  const [evaluations, setEvaluations] = useState<SkillEvaluation[]>([]);
  const [metrics, setMetrics] = useState<SkillCanaryMetrics | null>(null);
  const [versions, setVersions] = useState<SkillVersion[]>([]);
  const [busy, setBusy] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const selected = candidates.find((candidate) => candidate.id === selectedId) || null;

  const loadCandidates = useCallback(async (preferredId?: string) => {
    try {
      const next = await window.electronAPI.memory.listSkillCandidates(undefined, 250);
      setCandidates(next);
      setSelectedId((current) => {
        if (preferredId && next.some((candidate) => candidate.id === preferredId))
          return preferredId;
        if (current && next.some((candidate) => candidate.id === current)) return current;
        return next[0]?.id || null;
      });
      setState('ready');
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : String(nextError));
      setState('error');
    }
  }, []);

  useEffect(() => {
    void loadCandidates();
  }, [loadCandidates]);

  const loadDetail = useCallback(async () => {
    const candidate = candidates.find((item) => item.id === selectedId);
    if (!candidate) {
      setObservations([]);
      setEvaluations([]);
      setMetrics(null);
      setVersions([]);
      return;
    }
    const [nextObservations, nextEvaluations, nextMetrics, nextVersions] = await Promise.all([
      window.electronAPI.memory.listSkillObservations(candidate.skillId, 100),
      window.electronAPI.memory.listSkillEvaluations(candidate.id),
      window.electronAPI.memory.getSkillCanaryMetrics(candidate.id),
      window.electronAPI.memory.listSkillVersions(candidate.skillId),
    ]);
    setObservations(
      nextObservations.filter((observation) =>
        candidate.sourceObservationIds.includes(observation.id)
      )
    );
    setEvaluations(nextEvaluations);
    setMetrics(nextMetrics);
    setVersions(nextVersions);
  }, [candidates, selectedId]);

  useEffect(() => {
    void loadDetail().catch((nextError) =>
      setError(nextError instanceof Error ? nextError.message : String(nextError))
    );
  }, [loadDetail]);

  const mutate = useCallback(
    async (operation: () => Promise<unknown>, preferredId?: string) => {
      if (busy) return;
      setBusy(true);
      try {
        await operation();
        await loadCandidates(preferredId);
      } catch (nextError) {
        setError(nextError instanceof Error ? nextError.message : String(nextError));
        setState('error');
      } finally {
        setBusy(false);
      }
    },
    [busy, loadCandidates]
  );

  return (
    <>
      <SkillEvolutionView
        state={state}
        error={error}
        candidates={candidates}
        selected={selected}
        observations={observations}
        evaluations={evaluations}
        metrics={metrics}
        versions={versions}
        busy={busy}
        onSelect={(candidate) => setSelectedId(candidate.id)}
        onCreate={() => setShowCreate(true)}
        onEvaluate={(candidate) =>
          void mutate(
            () =>
              window.electronAPI.memory.evaluateSkillCandidate(candidate.id, [
                { id: 'structure-and-safety', title: 'SKILL.md 结构与安全校验' },
              ]),
            candidate.id
          )
        }
        onStartCanary={(candidate, percent) =>
          void mutate(
            () => window.electronAPI.memory.startSkillCanary(candidate.id, percent),
            candidate.id
          )
        }
        onCompleteCanary={(candidate) =>
          void mutate(
            () =>
              window.electronAPI.memory.completeSkillCanary(candidate.id, {
                minCandidateSamples: 5,
                minimumSuccessRate: 0.6,
              }),
            candidate.id
          )
        }
        onPromote={(candidate) =>
          void mutate(
            () => window.electronAPI.memory.promoteSkillCandidate(candidate.id),
            candidate.id
          )
        }
        onRollback={(candidate, version) =>
          void mutate(
            () => window.electronAPI.memory.rollbackSkillVersion(candidate.skillId, version),
            candidate.id
          )
        }
        onRetry={() => void loadCandidates()}
      />
      {showCreate ? (
        <SkillCandidateDialog
          onCancel={() => setShowCreate(false)}
          onSave={(input) => {
            setShowCreate(false);
            void mutate(() => window.electronAPI.memory.createSkillCandidate(input));
          }}
        />
      ) : null}
    </>
  );
}

function SkillCandidateDialog({
  onCancel,
  onSave,
}: {
  onCancel: () => void;
  onSave: (input: SkillCandidateCreateInput) => void;
}) {
  const [skillId, setSkillId] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6"
      role="dialog"
      aria-modal="true"
      aria-label="创建 Skill 候选"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSave({ skillId, title, proposedSkillMd: content, risk: 'medium' });
        }}
        className="w-full max-w-2xl rounded-2xl border border-border bg-background p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-text-primary">创建 Skill 候选</h2>
          <button type="button" onClick={onCancel}>
            <X className="h-4 w-4" />
          </button>
        </div>
        <label className="mt-4 block text-xs text-text-secondary">
          Skill ID
          <input
            required
            value={skillId}
            onChange={(event) => setSkillId(event.target.value)}
            placeholder="global-delivery"
            className="mt-1.5 w-full rounded-lg border border-border bg-background px-3 py-2"
          />
        </label>
        <label className="mt-3 block text-xs text-text-secondary">
          候选标题
          <input
            required
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            className="mt-1.5 w-full rounded-lg border border-border bg-background px-3 py-2"
          />
        </label>
        <label className="mt-3 block text-xs text-text-secondary">
          完整 SKILL.md
          <textarea
            required
            rows={12}
            value={content}
            onChange={(event) => setContent(event.target.value)}
            className="mt-1.5 w-full resize-y rounded-lg border border-border bg-background px-3 py-2 font-mono text-xs"
          />
        </label>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-border px-3 py-2 text-sm"
          >
            取消
          </button>
          <button
            type="submit"
            className="rounded-lg bg-accent px-3 py-2 text-sm font-medium text-white"
          >
            创建并保存快照
          </button>
        </div>
      </form>
    </div>
  );
}
