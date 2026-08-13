import { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  Bot,
  BrainCircuit,
  FolderKanban,
  History,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserRound,
} from 'lucide-react';
import type {
  MemoryAsset,
  MemoryAssetCreateInput,
  MemoryAssetOverview,
  MemoryAssetQuery,
  MemoryAssetUpdateInput,
  MemoryAssetVersion,
  MemoryDreamCandidate,
  MemoryDreamReviewInput,
  MemoryDreamRun,
} from '../../../shared/memory-contracts';
import { MemoryAssetDetail } from './MemoryAssetDetail';
import { MemoryAssetEditor } from './MemoryAssetEditor';
import { MemoryAssetList } from './MemoryAssetList';
import { MemoryOverviewPanel } from './MemoryOverviewPanel';
import { MemoryDreamPanel } from './MemoryDreamPanel';
import { AgentStudio } from './AgentStudio';
import { SkillEvolutionPanel } from './SkillEvolutionPanel';
import { MemoryGovernancePanel } from './MemoryGovernancePanel';

export type MemoryCenterSection =
  | 'overview'
  | 'my-memory'
  | 'project-memory'
  | 'agents'
  | 'skill-evolution'
  | 'audit';

interface MemoryCenterViewProps {
  state: 'loading' | 'ready' | 'error';
  error?: string | null;
  section: MemoryCenterSection;
  overview: MemoryAssetOverview | null;
  assets: MemoryAsset[];
  selectedAsset: MemoryAsset | null;
  versions: MemoryAssetVersion[];
  dreamRuns: MemoryDreamRun[];
  dreamCandidates: MemoryDreamCandidate[];
  dreamBusy: boolean;
  search: string;
  editor?: React.ReactNode;
  onSectionChange: (section: MemoryCenterSection) => void;
  onSelectAsset: (asset: MemoryAsset) => void;
  onSearchChange: (value: string) => void;
  onCreate: () => void;
  onEdit: (asset: MemoryAsset) => void;
  onToggleLock: (asset: MemoryAsset) => void;
  onForget: (asset: MemoryAsset) => void;
  onRestore: (asset: MemoryAsset) => void;
  onPurge: (asset: MemoryAsset) => void;
  onRollback: (asset: MemoryAsset, version: number) => void;
  onRetry: () => void;
  onRunDream: () => void;
  onReviewDream: (
    candidate: MemoryDreamCandidate,
    input: Omit<MemoryDreamReviewInput, 'actor'>
  ) => void;
}

const sections: Array<{
  id: MemoryCenterSection;
  label: string;
  description: string;
  icon: typeof BrainCircuit;
}> = [
  { id: 'overview', label: '总览', description: '健康与近期学习', icon: BrainCircuit },
  { id: 'my-memory', label: '我的记忆', description: '画像与长期偏好', icon: UserRound },
  { id: 'project-memory', label: '项目经验', description: '决策、约束与成果', icon: FolderKanban },
  { id: 'agents', label: 'Agent 工作室', description: '角色、装配与版本', icon: Bot },
  { id: 'skill-evolution', label: 'Skill 进化', description: '候选、评测与发布', icon: Sparkles },
  { id: 'audit', label: '治理与审计', description: '权限、来源与历史', icon: ShieldCheck },
];

export function MemoryCenterView({
  state,
  error,
  section,
  overview,
  assets,
  selectedAsset,
  versions,
  dreamRuns,
  dreamCandidates,
  dreamBusy,
  search,
  editor,
  onSectionChange,
  onSelectAsset,
  onSearchChange,
  onCreate,
  onEdit,
  onToggleLock,
  onForget,
  onRestore,
  onPurge,
  onRollback,
  onRetry,
  onRunDream,
  onReviewDream,
}: MemoryCenterViewProps) {
  if (state === 'loading') {
    return (
      <div
        aria-busy="true"
        data-memory-state="loading"
        className="flex h-full min-h-0 flex-col overflow-hidden p-6"
      >
        <div className="h-8 w-40 animate-pulse rounded-xl bg-surface-hover" />
        <div className="mt-5 grid flex-1 grid-cols-[14rem_minmax(0,1fr)] gap-5">
          <div className="animate-pulse rounded-2xl bg-surface/70" />
          <div className="animate-pulse rounded-2xl bg-surface/70" />
        </div>
      </div>
    );
  }

  if (state === 'error') {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <div role="alert" className="max-w-md rounded-2xl border border-error/30 bg-error/5 p-5">
          <h2 className="font-semibold text-text-primary">记忆中心暂时无法加载</h2>
          <p className="mt-2 text-sm leading-6 text-text-secondary">{error || '发生未知错误'}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-4 flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm font-medium text-text-primary hover:bg-surface-hover"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            重新加载
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex h-full min-h-0 flex-col overflow-hidden bg-background">
      <header className="flex items-end justify-between gap-6 border-b border-border-muted px-6 py-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-accent">
            <History className="h-3.5 w-3.5" aria-hidden="true" />
            可追溯、可回滚、可遗忘
          </div>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-text-primary">记忆中心</h1>
          <p className="mt-1 text-sm text-text-muted">
            管理系统真正学到的内容，以及它何时、为何被使用。
          </p>
        </div>
        {overview && (
          <div className="text-right text-xs text-text-muted">
            <div className="text-base font-semibold text-text-primary">
              {overview.active} 条有效
            </div>
            <div>{overview.candidate} 条待审核</div>
          </div>
        )}
      </header>

      <div className="flex min-h-0 flex-1">
        <nav
          className="w-[14.5rem] flex-none border-r border-border-muted p-3"
          aria-label="记忆中心栏目"
        >
          {sections.map(({ id, label, description, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => onSectionChange(id)}
              aria-current={section === id ? 'page' : undefined}
              className={`mb-1 flex w-full items-start gap-3 rounded-xl px-3 py-3 text-left transition-colors ${
                section === id
                  ? 'bg-accent/10 text-text-primary'
                  : 'text-text-secondary hover:bg-surface-hover'
              }`}
            >
              <Icon className="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{label}</span>
                <span className="mt-0.5 block text-[11px] leading-4 text-text-muted">
                  {description}
                </span>
              </span>
            </button>
          ))}
        </nav>

        <main className="min-w-0 flex-1 overflow-hidden">
          {section === 'agents' ? (
            <AgentStudio />
          ) : section === 'skill-evolution' ? (
            <SkillEvolutionPanel />
          ) : section === 'audit' ? (
            <MemoryGovernancePanel assets={assets} />
          ) : section === 'overview' && overview ? (
            <div className="h-full overflow-y-auto p-6">
              <MemoryDreamPanel
                busy={dreamBusy}
                runs={dreamRuns}
                candidates={dreamCandidates}
                onRun={onRunDream}
                onReview={onReviewDream}
              />
              <div className="mt-6">
                <MemoryOverviewPanel overview={overview} />
              </div>
              <div className="mt-6 grid min-h-[24rem] overflow-hidden rounded-2xl border border-border-subtle lg:grid-cols-[minmax(17rem,0.85fr)_minmax(22rem,1.15fr)]">
                <MemoryAssetList
                  assets={assets}
                  selectedId={selectedAsset?.id}
                  search={search}
                  onSearchChange={onSearchChange}
                  onSelect={onSelectAsset}
                  onCreate={onCreate}
                />
                <div className="border-l border-border-muted">
                  <MemoryAssetDetail
                    asset={selectedAsset}
                    versions={versions}
                    onEdit={onEdit}
                    onToggleLock={onToggleLock}
                    onForget={onForget}
                    onRestore={onRestore}
                    onPurge={onPurge}
                    onRollback={onRollback}
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="grid h-full min-h-0 lg:grid-cols-[minmax(18rem,0.8fr)_minmax(24rem,1.2fr)]">
              <MemoryAssetList
                assets={assets}
                selectedId={selectedAsset?.id}
                search={search}
                onSearchChange={onSearchChange}
                onSelect={onSelectAsset}
                onCreate={onCreate}
              />
              <div className="min-h-0 border-l border-border-muted">
                <MemoryAssetDetail
                  asset={selectedAsset}
                  versions={versions}
                  onEdit={onEdit}
                  onToggleLock={onToggleLock}
                  onForget={onForget}
                  onRestore={onRestore}
                  onPurge={onPurge}
                  onRollback={onRollback}
                />
              </div>
            </div>
          )}
        </main>
      </div>
      {editor}
    </div>
  );
}

function queryForSection(section: MemoryCenterSection, search: string): MemoryAssetQuery {
  const base: MemoryAssetQuery = {
    search: search || undefined,
    includeForgotten: section === 'audit',
    limit: 250,
  };
  if (section === 'my-memory') return { ...base, levels: ['L3'], scopes: ['private'] };
  if (section === 'project-memory') return { ...base, levels: ['L0', 'L1', 'L2'] };
  if (section === 'agents') return { ...base, types: ['agent_profile'] };
  if (section === 'skill-evolution')
    return { ...base, types: ['skill_candidate', 'skill_version'] };
  return base;
}

export function MemoryCenter() {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [section, setSection] = useState<MemoryCenterSection>('overview');
  const [overview, setOverview] = useState<MemoryAssetOverview | null>(null);
  const [assets, setAssets] = useState<MemoryAsset[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [versions, setVersions] = useState<MemoryAssetVersion[]>([]);
  const [dreamRuns, setDreamRuns] = useState<MemoryDreamRun[]>([]);
  const [dreamCandidates, setDreamCandidates] = useState<MemoryDreamCandidate[]>([]);
  const [dreamBusy, setDreamBusy] = useState(false);
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [editorAsset, setEditorAsset] = useState<MemoryAsset | null | undefined>(undefined);

  const selectedAsset = useMemo(
    () => assets.find((asset) => asset.id === selectedId) || null,
    [assets, selectedId]
  );

  const load = useCallback(async () => {
    if (!window.electronAPI?.memory) {
      setError('当前环境没有可用的桌面记忆服务');
      setState('error');
      return;
    }
    setState('loading');
    setError(null);
    try {
      const [nextOverview, nextAssets] = await Promise.all([
        window.electronAPI.memory.getAssetOverview(),
        window.electronAPI.memory.listAssets(queryForSection(section, deferredSearch)),
      ]);
      setOverview(nextOverview);
      setAssets(nextAssets);
      setSelectedId((current) =>
        current && nextAssets.some((asset) => asset.id === current)
          ? current
          : nextAssets[0]?.id || null
      );
      setState('ready');
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : String(nextError));
      setState('error');
    }
  }, [deferredSearch, section]);

  useEffect(() => {
    void load();
  }, [load]);

  const loadDreamData = useCallback(async () => {
    const [nextRuns, nextCandidates] = await Promise.all([
      window.electronAPI.memory.listDreamRuns(20),
      window.electronAPI.memory.listDreamCandidates({
        statuses: ['pending', 'approved'],
        limit: 100,
      }),
    ]);
    setDreamRuns(nextRuns);
    setDreamCandidates(nextCandidates);
  }, []);

  useEffect(() => {
    if (!window.electronAPI?.memory) return;
    void loadDreamData().catch((nextError) => {
      setError(nextError instanceof Error ? nextError.message : String(nextError));
    });
  }, [loadDreamData]);

  useEffect(() => {
    if (!selectedId || state !== 'ready') {
      setVersions([]);
      return;
    }
    let cancelled = false;
    window.electronAPI.memory
      .listAssetVersions(selectedId)
      .then((nextVersions) => {
        if (!cancelled) setVersions(nextVersions);
      })
      .catch((nextError) => {
        if (!cancelled)
          setError(nextError instanceof Error ? nextError.message : String(nextError));
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, state]);

  const refreshAfterMutation = useCallback(
    async (preferredId?: string) => {
      const [nextOverview, nextAssets] = await Promise.all([
        window.electronAPI.memory.getAssetOverview(),
        window.electronAPI.memory.listAssets(queryForSection(section, deferredSearch)),
      ]);
      setOverview(nextOverview);
      setAssets(nextAssets);
      setSelectedId(
        preferredId && nextAssets.some((asset) => asset.id === preferredId)
          ? preferredId
          : nextAssets[0]?.id || null
      );
    },
    [deferredSearch, section]
  );

  const mutate = useCallback(
    async (operation: () => Promise<MemoryAsset>) => {
      try {
        const result = await operation();
        await refreshAfterMutation(result.id);
      } catch (nextError) {
        setError(nextError instanceof Error ? nextError.message : String(nextError));
        setState('error');
      }
    },
    [refreshAfterMutation]
  );

  return (
    <MemoryCenterView
      state={state}
      error={error}
      section={section}
      overview={overview}
      assets={assets}
      selectedAsset={selectedAsset}
      versions={versions}
      dreamRuns={dreamRuns}
      dreamCandidates={dreamCandidates}
      dreamBusy={dreamBusy}
      search={search}
      onSectionChange={(nextSection) => {
        setSection(nextSection);
        setSelectedId(null);
      }}
      onSelectAsset={(asset) => setSelectedId(asset.id)}
      onSearchChange={setSearch}
      onCreate={() => setEditorAsset(null)}
      onEdit={(asset) => setEditorAsset(asset)}
      onToggleLock={(asset) =>
        void mutate(() => window.electronAPI.memory.setAssetLocked(asset.id, !asset.locked))
      }
      onForget={(asset) =>
        void mutate(() => window.electronAPI.memory.forgetAsset(asset.id, '用户在记忆中心遗忘'))
      }
      onRestore={(asset) => void mutate(() => window.electronAPI.memory.restoreAsset(asset.id))}
      onPurge={(asset) => {
        const confirmed = window.confirm(
          `“${asset.title}”将被永久清除，正文和全部版本都无法恢复。确定继续吗？`
        );
        if (!confirmed) return;
        void window.electronAPI.memory
          .purgeAsset(asset.id, asset.title, '用户在记忆中心永久清除')
          .then(() => refreshAfterMutation())
          .catch((nextError) => {
            setError(nextError instanceof Error ? nextError.message : String(nextError));
            setState('error');
          });
      }}
      onRollback={(asset, version) =>
        void mutate(() => window.electronAPI.memory.rollbackAsset(asset.id, version))
      }
      onRetry={() => void load()}
      onRunDream={() => {
        if (dreamBusy) return;
        setDreamBusy(true);
        void window.electronAPI.memory
          .runDream({ trigger: 'manual', autoApplyLowRisk: true })
          .then(async () => {
            await Promise.all([loadDreamData(), refreshAfterMutation()]);
          })
          .catch((nextError) => {
            setError(nextError instanceof Error ? nextError.message : String(nextError));
          })
          .finally(() => setDreamBusy(false));
      }}
      onReviewDream={(candidate, input) => {
        void window.electronAPI.memory
          .reviewDreamCandidate(candidate.id, input)
          .then(async () => {
            await Promise.all([loadDreamData(), refreshAfterMutation()]);
          })
          .catch((nextError) => {
            setError(nextError instanceof Error ? nextError.message : String(nextError));
          });
      }}
      editor={
        editorAsset !== undefined ? (
          <MemoryAssetEditor
            asset={editorAsset}
            onCancel={() => setEditorAsset(undefined)}
            onSave={async (input) => {
              const result = editorAsset
                ? await window.electronAPI.memory.updateAsset(
                    editorAsset.id,
                    input as MemoryAssetUpdateInput
                  )
                : await window.electronAPI.memory.createAsset(input as MemoryAssetCreateInput);
              setEditorAsset(undefined);
              await refreshAfterMutation(result.id);
            }}
          />
        ) : undefined
      }
    />
  );
}
