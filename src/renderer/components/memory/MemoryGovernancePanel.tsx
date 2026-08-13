import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DatabaseZap, Download, RefreshCw, Save, ShieldCheck, Upload, Users } from 'lucide-react';
import type {
  MemoryAsset,
  MemoryGrant,
  MemoryGrantPermission,
  MemoryGrantSubjectType,
  MemorySyncConflict,
  MemorySyncRun,
} from '../../../shared/memory-contracts';
import type { MemoryRuntimeConfig } from '../../types';
import { useAppStore } from '../../store';

interface GraphHealth {
  available: boolean;
  provider: string;
  reason?: string;
  latencyMs?: number;
}

interface MemoryGovernancePanelProps {
  assets: MemoryAsset[];
}

const fieldClass =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-text-primary outline-none focus:border-accent';

export function MemoryGovernancePanel({ assets }: MemoryGovernancePanelProps) {
  const appConfig = useAppStore((state) => state.appConfig);
  const [runtime, setRuntime] = useState<MemoryRuntimeConfig | null>(
    appConfig?.memoryRuntime ? { ...appConfig.memoryRuntime } : null
  );
  const [runs, setRuns] = useState<MemorySyncRun[]>([]);
  const [conflicts, setConflicts] = useState<MemorySyncConflict[]>([]);
  const [graphHealth, setGraphHealth] = useState<GraphHealth | null>(null);
  const [selectedAssetId, setSelectedAssetId] = useState(assets[0]?.id || '');
  const [grants, setGrants] = useState<MemoryGrant[]>([]);
  const [subjectType, setSubjectType] = useState<MemoryGrantSubjectType>('team');
  const [subjectId, setSubjectId] = useState('');
  const [permissions, setPermissions] = useState<MemoryGrantPermission[]>(['read']);
  const [query, setQuery] = useState('');
  const [graphResults, setGraphResults] = useState<Array<{ text: string; provider: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (appConfig?.memoryRuntime) setRuntime({ ...appConfig.memoryRuntime });
  }, [appConfig?.memoryRuntime]);

  useEffect(() => {
    if (!assets.some((asset) => asset.id === selectedAssetId)) {
      setSelectedAssetId(assets[0]?.id || '');
    }
  }, [assets, selectedAssetId]);

  const loadGovernance = useCallback(async () => {
    const [nextRuns, nextConflicts, nextHealth] = await Promise.all([
      window.electronAPI.memory.listMemorySyncRuns(20),
      window.electronAPI.memory.listMemorySyncConflicts('pending'),
      window.electronAPI.memory.getMemoryGraphHealth(),
    ]);
    setRuns(nextRuns);
    setConflicts(nextConflicts);
    setGraphHealth(nextHealth);
  }, []);

  useEffect(() => {
    void loadGovernance().catch((error) =>
      setMessage(error instanceof Error ? error.message : String(error))
    );
  }, [loadGovernance]);

  useEffect(() => {
    if (!selectedAssetId) {
      setGrants([]);
      return;
    }
    let cancelled = false;
    window.electronAPI.memory
      .listAssetGrants(selectedAssetId)
      .then((next) => {
        if (!cancelled) setGrants(next);
      })
      .catch((error) => {
        if (!cancelled) setMessage(error instanceof Error ? error.message : String(error));
      });
    return () => {
      cancelled = true;
    };
  }, [selectedAssetId]);

  const selectedAsset = useMemo(
    () => assets.find((asset) => asset.id === selectedAssetId) || null,
    [assets, selectedAssetId]
  );

  const runBusy = async (operation: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await operation();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const updateRuntime = (updates: Partial<MemoryRuntimeConfig>) => {
    setRuntime((current) => (current ? { ...current, ...updates } : current));
  };

  return (
    <div className="h-full overflow-y-auto p-6" data-memory-governance>
      <div className="mx-auto max-w-6xl space-y-6">
        {message ? (
          <div
            role="status"
            className="rounded-xl border border-border bg-surface px-4 py-3 text-sm text-text-secondary"
          >
            {message}
          </div>
        ) : null}

        <section className="rounded-2xl border border-border-subtle bg-surface/40 p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold text-text-primary">
                <ShieldCheck className="h-4 w-4 text-accent" aria-hidden="true" />
                自动整理与外部服务
              </h2>
              <p className="mt-1 text-xs leading-5 text-text-muted">
                Auto Dream 只生成候选；同步和知识图谱均为可选能力，关闭时本地 SQLite 继续工作。
              </p>
            </div>
            <button
              type="button"
              disabled={busy || !runtime}
              onClick={() =>
                void runBusy(async () => {
                  if (!runtime) return;
                  await window.electronAPI.config.save({ memoryRuntime: runtime });
                  setMessage('记忆治理配置已保存。');
                  await loadGovernance();
                })
              }
              className="flex items-center gap-2 rounded-lg bg-accent px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              保存配置
            </button>
          </div>

          {runtime ? (
            <div className="mt-5 grid gap-5 lg:grid-cols-3">
              <ConfigCard title="Auto Dream">
                <Toggle
                  label="启用空闲整理"
                  checked={runtime.autoDreamEnabled !== false}
                  onChange={(checked) => updateRuntime({ autoDreamEnabled: checked })}
                />
                <NumberField
                  label="空闲触发（分钟）"
                  value={runtime.autoDreamIdleMinutes || 15}
                  min={1}
                  onChange={(value) => updateRuntime({ autoDreamIdleMinutes: value })}
                />
                <NumberField
                  label="周期整理（分钟）"
                  value={runtime.autoDreamIntervalMinutes || 360}
                  min={5}
                  onChange={(value) => updateRuntime({ autoDreamIntervalMinutes: value })}
                />
              </ConfigCard>

              <ConfigCard title="跨设备同步">
                <Toggle
                  label="启用同步"
                  checked={runtime.syncEnabled === true}
                  onChange={(checked) => updateRuntime({ syncEnabled: checked })}
                />
                <TextField
                  label="服务地址"
                  value={runtime.syncBaseUrl || ''}
                  placeholder="https://sync.example.com"
                  onChange={(value) => updateRuntime({ syncBaseUrl: value })}
                />
                <TextField
                  label="访问令牌"
                  type="password"
                  value={runtime.syncToken || ''}
                  onChange={(value) => updateRuntime({ syncToken: value })}
                />
              </ConfigCard>

              <ConfigCard title="Cognee 知识图谱">
                <Toggle
                  label="启用 Cognee"
                  checked={runtime.graphProvider === 'cognee' && runtime.cogneeEnabled === true}
                  onChange={(checked) =>
                    updateRuntime({
                      graphProvider: checked ? 'cognee' : 'sqlite',
                      cogneeEnabled: checked,
                    })
                  }
                />
                <TextField
                  label="Cognee 地址"
                  value={runtime.cogneeBaseUrl || 'http://localhost:8000'}
                  onChange={(value) => updateRuntime({ cogneeBaseUrl: value })}
                />
                <TextField
                  label="API Key"
                  type="password"
                  value={runtime.cogneeApiKey || ''}
                  onChange={(value) => updateRuntime({ cogneeApiKey: value })}
                />
                <TextField
                  label="数据集"
                  value={runtime.cogneeDatasetName || 'memory-center'}
                  onChange={(value) => updateRuntime({ cogneeDatasetName: value })}
                />
              </ConfigCard>
            </div>
          ) : null}
        </section>

        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-2xl border border-border-subtle bg-surface/40 p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-base font-semibold text-text-primary">
                  <RefreshCw className="h-4 w-4 text-accent" aria-hidden="true" />
                  同步状态与冲突
                </h2>
                <p className="mt-1 text-xs text-text-muted">
                  并发修改不会静默覆盖，必须选择本地或远端版本。
                </p>
              </div>
              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runBusy(async () => {
                      const bundle = await window.electronAPI.memory.exportMemoryBundle();
                      const url = URL.createObjectURL(
                        new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' })
                      );
                      const anchor = document.createElement('a');
                      anchor.href = url;
                      anchor.download = `yuma-memory-${new Date(bundle.exportedAt).toISOString().slice(0, 10)}.json`;
                      document.body.appendChild(anchor);
                      anchor.click();
                      anchor.remove();
                      URL.revokeObjectURL(url);
                      setMessage(
                        `已导出 ${bundle.assets.length} 条记忆。文件包含原文，请妥善保管。`
                      );
                    })
                  }
                  className="flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-2 text-xs font-medium text-text-primary hover:bg-surface-hover disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  导出
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => importInputRef.current?.click()}
                  className="flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-2 text-xs font-medium text-text-primary hover:bg-surface-hover disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  导入
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = '';
                    if (!file) return;
                    void runBusy(async () => {
                      if (file.size > 50 * 1024 * 1024) throw new Error('记忆包不能超过 50 MB');
                      const result = await window.electronAPI.memory.importMemoryBundle(
                        JSON.parse(await file.text()) as unknown
                      );
                      setMessage(
                        `导入完成：新增 ${result.imported}，更新 ${result.updated}，跳过 ${result.ignored}，冲突 ${result.conflicts}。`
                      );
                      await loadGovernance();
                    });
                  }}
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void runBusy(async () => {
                      const result = await window.electronAPI.memory.syncMemory();
                      setMessage(
                        result.status === 'completed'
                          ? `同步完成：推送 ${result.pushed}，应用 ${result.applied}，冲突 ${result.conflicts}。`
                          : `同步未完成：${result.error || '未知错误'}`
                      );
                      await loadGovernance();
                    })
                  }
                  className="rounded-lg border border-border px-3 py-2 text-xs font-medium text-text-primary hover:bg-surface-hover disabled:opacity-50"
                >
                  立即同步
                </button>
              </div>
            </div>

            <div className="mt-4 space-y-3">
              {conflicts.length ? (
                conflicts.map((conflict) => (
                  <article
                    key={conflict.id}
                    className="rounded-xl border border-warning/30 bg-warning/5 p-3"
                  >
                    <div className="text-xs font-semibold text-text-primary">
                      资产 {conflict.assetId}
                    </div>
                    <p className="mt-1 text-xs text-text-muted">{conflict.reason}</p>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      <Snapshot label="本地版本" content={conflict.localSnapshot?.content} />
                      <Snapshot label="远端版本" content={conflict.remoteSnapshot?.content} />
                    </div>
                    <div className="mt-3 flex justify-end gap-2">
                      {(['local', 'remote'] as const).map((decision) => (
                        <button
                          key={decision}
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void runBusy(async () => {
                              await window.electronAPI.memory.resolveMemorySyncConflict(
                                conflict.id,
                                decision
                              );
                              await loadGovernance();
                            })
                          }
                          className="rounded-lg border border-border px-2.5 py-1.5 text-xs text-text-primary hover:bg-surface-hover"
                        >
                          保留{decision === 'local' ? '本地' : '远端'}
                        </button>
                      ))}
                    </div>
                  </article>
                ))
              ) : (
                <p className="rounded-xl border border-dashed border-border px-3 py-6 text-center text-xs text-text-muted">
                  当前没有待处理同步冲突。
                </p>
              )}
            </div>
            <div className="mt-4 border-t border-border-muted pt-3 text-xs text-text-muted">
              最近运行：
              {runs[0]
                ? `${runs[0].status} · ${new Date(runs[0].startedAt).toLocaleString()}`
                : '尚未运行'}
            </div>
          </section>

          <section className="rounded-2xl border border-border-subtle bg-surface/40 p-5">
            <h2 className="flex items-center gap-2 text-base font-semibold text-text-primary">
              <DatabaseZap className="h-4 w-4 text-accent" aria-hidden="true" />
              知识图谱查询
            </h2>
            <p className="mt-1 text-xs text-text-muted">
              当前后端：{graphHealth?.provider || '检测中'} ·{' '}
              {graphHealth?.available ? '可用' : graphHealth?.reason || '本地回退'}
            </p>
            <div className="mt-4 flex gap-2">
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="查询实体、关系或历史事实"
                className={fieldClass}
              />
              <button
                type="button"
                disabled={busy || !query.trim()}
                onClick={() =>
                  void runBusy(async () => {
                    const result = await window.electronAPI.memory.queryMemoryGraph({
                      query: query.trim(),
                      limit: 10,
                    });
                    setGraphResults(result);
                  })
                }
                className="rounded-lg bg-accent px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
              >
                查询
              </button>
            </div>
            <div className="mt-3 space-y-2">
              {graphResults.map((result, index) => (
                <div
                  key={`${result.provider}:${index}`}
                  className="rounded-xl bg-background/70 p-3 text-xs leading-5 text-text-secondary"
                >
                  <div className="mb-1 text-[11px] text-text-muted">{result.provider}</div>
                  {result.text}
                </div>
              ))}
            </div>
          </section>
        </div>

        <section className="rounded-2xl border border-border-subtle bg-surface/40 p-5">
          <h2 className="flex items-center gap-2 text-base font-semibold text-text-primary">
            <Users className="h-4 w-4 text-accent" aria-hidden="true" />
            单条记忆授权
          </h2>
          <p className="mt-1 text-xs text-text-muted">
            团队与受限记忆只有命中本地 ACL 的用户、团队或 Agent 才能读取。
          </p>
          <div className="mt-4 grid gap-3 md:grid-cols-[minmax(0,1fr)_8rem_minmax(0,1fr)_auto]">
            <select
              value={selectedAssetId}
              onChange={(event) => setSelectedAssetId(event.target.value)}
              className={fieldClass}
            >
              {assets.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.title} · {asset.scope}
                </option>
              ))}
            </select>
            <select
              value={subjectType}
              onChange={(event) => setSubjectType(event.target.value as MemoryGrantSubjectType)}
              className={fieldClass}
            >
              <option value="user">用户</option>
              <option value="team">团队</option>
              <option value="agent">Agent</option>
            </select>
            <input
              value={subjectId}
              onChange={(event) => setSubjectId(event.target.value)}
              placeholder="用户、团队或 Agent ID"
              className={fieldClass}
            />
            <button
              type="button"
              disabled={busy || !selectedAsset || !subjectId.trim() || permissions.length === 0}
              onClick={() =>
                void runBusy(async () => {
                  if (!selectedAsset) return;
                  await window.electronAPI.memory.setAssetGrant(selectedAsset.id, {
                    subjectType,
                    subjectId: subjectId.trim(),
                    permissions,
                  });
                  setSubjectId('');
                  setGrants(await window.electronAPI.memory.listAssetGrants(selectedAsset.id));
                })
              }
              className="rounded-lg bg-accent px-3 py-2 text-xs font-medium text-white disabled:opacity-50"
            >
              保存授权
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-3">
            {(['read', 'write', 'share'] as MemoryGrantPermission[]).map((permission) => (
              <label
                key={permission}
                className="flex items-center gap-2 text-xs text-text-secondary"
              >
                <input
                  type="checkbox"
                  checked={permissions.includes(permission)}
                  onChange={(event) =>
                    setPermissions((current) =>
                      event.target.checked
                        ? [...new Set([...current, permission])]
                        : current.filter((item) => item !== permission)
                    )
                  }
                />
                {permission}
              </label>
            ))}
          </div>
          <div className="mt-4 space-y-2">
            {grants.map((grant) => (
              <div
                key={grant.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle px-3 py-2 text-xs"
              >
                <span className="text-text-secondary">
                  {grant.subjectType}:{grant.subjectId} · {grant.permissions.join(', ')}
                </span>
                <button
                  type="button"
                  disabled={busy || !selectedAsset}
                  onClick={() =>
                    void runBusy(async () => {
                      if (!selectedAsset) return;
                      await window.electronAPI.memory.deleteAssetGrant(selectedAsset.id, grant.id);
                      setGrants(await window.electronAPI.memory.listAssetGrants(selectedAsset.id));
                    })
                  }
                  className="text-error hover:underline"
                >
                  撤销
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function ConfigCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3 rounded-xl border border-border-subtle bg-background/60 p-4">
      <h3 className="text-sm font-semibold text-text-primary">{title}</h3>
      {children}
    </div>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-3 text-xs text-text-secondary">
      {label}
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

function TextField({
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
}) {
  return (
    <label className="block text-xs text-text-secondary">
      <span className="mb-1.5 block">{label}</span>
      <input
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className={fieldClass}
      />
    </label>
  );
}

function NumberField({
  label,
  value,
  min,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  onChange: (value: number) => void;
}) {
  return (
    <label className="block text-xs text-text-secondary">
      <span className="mb-1.5 block">{label}</span>
      <input
        type="number"
        min={min}
        value={value}
        onChange={(event) => onChange(Math.max(min, Number(event.target.value || min)))}
        className={fieldClass}
      />
    </label>
  );
}

function Snapshot({ label, content }: { label: string; content?: string }) {
  return (
    <div className="rounded-lg bg-background/70 p-2">
      <div className="text-[11px] font-medium text-text-muted">{label}</div>
      <div className="mt-1 line-clamp-4 whitespace-pre-wrap text-xs text-text-secondary">
        {content || '无内容'}
      </div>
    </div>
  );
}
