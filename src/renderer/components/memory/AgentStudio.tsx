import { useCallback, useEffect, useState } from 'react';
import {
  Bot,
  Check,
  ChevronRight,
  FileCode2,
  History,
  Link2,
  LockKeyhole,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AgentAdaptiveDraft,
  AgentBindingInput,
  AgentProfile,
  AgentProfileCreateInput,
  AgentProfileVersion,
  AgentProtectedLayerUpdateInput,
} from '../../../shared/memory-contracts';

interface AgentStudioViewProps {
  state: 'loading' | 'ready' | 'error';
  error?: string | null;
  profiles: AgentProfile[];
  selected: AgentProfile | null;
  versions: AgentProfileVersion[];
  drafts: AgentAdaptiveDraft[];
  preview: string;
  onSelect: (profile: AgentProfile) => void;
  onCreate: () => void;
  onSaveProtected: (profile: AgentProfile, input: AgentProtectedLayerUpdateInput) => void;
  onSaveMetadata: (
    profile: AgentProfile,
    input: {
      name?: string;
      description?: string;
      scope?: AgentProfile['scope'];
      workspaceKey?: string | null;
      isDefault?: boolean;
    }
  ) => void;
  onCreateDraft: (profile: AgentProfile, adaptiveProfile: string) => void;
  onPublishDraft: (draft: AgentAdaptiveDraft) => void;
  onRejectDraft: (draft: AgentAdaptiveDraft) => void;
  onSaveBindings: (profile: AgentProfile, bindings: AgentBindingInput[]) => void;
  onRollback: (profile: AgentProfile, version: number) => void;
  onRetry: () => void;
}

export function AgentStudioView({
  state,
  error,
  profiles,
  selected,
  versions,
  drafts,
  preview,
  onSelect,
  onCreate,
  onSaveProtected,
  onSaveMetadata,
  onCreateDraft,
  onPublishDraft,
  onRejectDraft,
  onSaveBindings,
  onRollback,
  onRetry,
}: AgentStudioViewProps) {
  const [name, setName] = useState(selected?.name || '');
  const [description, setDescription] = useState(selected?.description || '');
  const [scope, setScope] = useState<AgentProfile['scope']>(selected?.scope || 'private');
  const [workspaceKey, setWorkspaceKey] = useState(selected?.workspaceKey || '');
  const [constitution, setConstitution] = useState(selected?.protectedConstitution || '');
  const [toolPolicy, setToolPolicy] = useState(selected?.toolPolicy || '');
  const [adaptiveDraft, setAdaptiveDraft] = useState(selected?.adaptiveProfile || '');
  const [bindings, setBindings] = useState<AgentBindingInput[]>(selected?.bindings || []);

  useEffect(() => {
    setName(selected?.name || '');
    setDescription(selected?.description || '');
    setScope(selected?.scope || 'private');
    setWorkspaceKey(selected?.workspaceKey || '');
    setConstitution(selected?.protectedConstitution || '');
    setToolPolicy(selected?.toolPolicy || '');
    setAdaptiveDraft(selected?.adaptiveProfile || '');
    setBindings(selected?.bindings || []);
  }, [selected]);

  if (state === 'loading') {
    return (
      <div className="grid h-full grid-cols-[15rem_minmax(0,1fr)] gap-4 p-5" aria-busy="true">
        <div className="animate-pulse rounded-2xl bg-surface/70" />
        <div className="animate-pulse rounded-2xl bg-surface/70" />
      </div>
    );
  }

  if (state === 'error') {
    return (
      <div className="flex h-full items-center justify-center p-8">
        <div role="alert" className="max-w-md rounded-2xl border border-error/30 bg-error/5 p-5">
          <h2 className="font-semibold text-text-primary">Agent 工作室暂时无法加载</h2>
          <p className="mt-2 text-sm text-text-secondary">{error || '未知错误'}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-4 flex items-center gap-2 rounded-xl border border-border px-3 py-2 text-sm"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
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
          <Bot className="mx-auto h-8 w-8 text-accent" aria-hidden="true" />
          <h2 className="mt-4 text-lg font-semibold text-text-primary">还没有 Agent</h2>
          <p className="mt-2 text-sm leading-6 text-text-muted">
            创建一个角色，并分别管理不可自改的宪法与可学习的自适应画像。
          </p>
          <button
            type="button"
            onClick={onCreate}
            className="mt-5 rounded-xl bg-accent px-4 py-2 text-sm font-medium text-white"
          >
            创建第一个 Agent
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid h-full min-h-0 grid-cols-[15rem_minmax(0,1fr)] overflow-hidden">
      <aside className="min-h-0 border-r border-border-muted p-3">
        <div className="flex items-center justify-between px-2 py-2">
          <div>
            <h2 className="text-sm font-semibold text-text-primary">Agent 工作室</h2>
            <p className="mt-0.5 text-[11px] text-text-muted">{profiles.length} 个角色</p>
          </div>
          <button
            type="button"
            onClick={onCreate}
            aria-label="创建 Agent"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-border text-text-secondary hover:bg-surface-hover"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="mt-2 space-y-1 overflow-y-auto">
          {profiles.map((profile) => (
            <button
              key={profile.id}
              type="button"
              onClick={() => onSelect(profile)}
              aria-current={profile.id === selected.id ? 'page' : undefined}
              className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left ${profile.id === selected.id ? 'bg-accent/10' : 'hover:bg-surface-hover'}`}
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-surface text-text-secondary">
                <Bot className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-text-primary">
                  {profile.name}
                </span>
                <span className="block truncate text-[11px] text-text-muted">
                  {profile.isDefault ? '默认 Agent' : profile.workspaceKey || profile.scope}
                </span>
              </span>
              <ChevronRight className="h-3.5 w-3.5 text-text-muted" aria-hidden="true" />
            </button>
          ))}
        </div>
      </aside>

      <main className="min-h-0 overflow-y-auto p-5 [content-visibility:auto]">
        <section className="rounded-2xl border border-border-subtle bg-surface/55 p-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-text-primary">{selected.name}</h2>
              <p className="mt-1 text-xs text-text-muted">
                版本 {selected.currentVersion} · {selected.workspaceKey || '全局'}
              </p>
            </div>
            <label className="flex items-center gap-2 text-xs text-text-secondary">
              <input
                type="checkbox"
                checked={selected.isDefault}
                onChange={(event) => onSaveMetadata(selected, { isDefault: event.target.checked })}
              />
              设为默认
            </label>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Field label="名称">
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                className="input"
              />
            </Field>
            <Field label="描述">
              <input
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                className="input"
              />
            </Field>
            <Field label="生效范围">
              <select
                value={scope}
                onChange={(event) => setScope(event.target.value as AgentProfile['scope'])}
                className="input"
              >
                <option value="private">全局默认候选</option>
                <option value="workspace">指定工作区</option>
              </select>
            </Field>
            <Field label="工作区路径">
              <input
                value={workspaceKey}
                onChange={(event) => setWorkspaceKey(event.target.value)}
                disabled={scope !== 'workspace'}
                placeholder="D:/projects/customer-a"
                className="input disabled:opacity-50"
              />
            </Field>
          </div>
          <button
            type="button"
            onClick={() =>
              onSaveMetadata(selected, {
                name,
                description,
                scope,
                workspaceKey: scope === 'workspace' ? workspaceKey.trim() || null : null,
              })
            }
            className="mt-3 flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-text-secondary hover:bg-surface-hover"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" /> 保存基本信息
          </button>
        </section>

        <section className="mt-4 rounded-2xl border border-error/20 bg-surface/55 p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <LockKeyhole className="h-4 w-4 text-error" aria-hidden="true" />
                <h2 className="font-semibold text-text-primary">受保护宪法</h2>
              </div>
              <p className="mt-1 text-xs text-text-muted">
                Auto Dream 无权修改；仅人工保存、全量留版本。
              </p>
            </div>
            <ShieldCheck className="h-5 w-5 text-error" aria-hidden="true" />
          </div>
          <Field label="角色、安全边界与权限上限" className="mt-4">
            <textarea
              rows={5}
              value={constitution}
              onChange={(event) => setConstitution(event.target.value)}
              className="input resize-y"
            />
          </Field>
          <Field label="工具策略" className="mt-3">
            <textarea
              rows={3}
              value={toolPolicy}
              onChange={(event) => setToolPolicy(event.target.value)}
              className="input resize-y"
            />
          </Field>
          <button
            type="button"
            onClick={() =>
              onSaveProtected(selected, { protectedConstitution: constitution, toolPolicy })
            }
            className="mt-3 flex items-center gap-2 rounded-lg bg-text-primary px-3 py-2 text-xs font-medium text-background"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            保存受保护层
          </button>
        </section>

        <section className="mt-4 rounded-2xl border border-accent/20 bg-surface/55 p-5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-accent" aria-hidden="true" />
            <h2 className="font-semibold text-text-primary">自适应画像</h2>
          </div>
          <p className="mt-1 text-xs text-text-muted">
            语气、领域偏好、项目习惯和已验证打法；编辑后先生成草案。
          </p>
          <Field label="新草案内容" className="mt-4">
            <textarea
              rows={5}
              value={adaptiveDraft}
              onChange={(event) => setAdaptiveDraft(event.target.value)}
              className="input resize-y"
            />
          </Field>
          <button
            type="button"
            onClick={() => onCreateDraft(selected, adaptiveDraft)}
            className="mt-3 rounded-lg border border-accent/30 px-3 py-2 text-xs font-medium text-accent hover:bg-accent/10"
          >
            生成自适应草案
          </button>

          {drafts.length > 0 ? (
            <div className="mt-4 space-y-3">
              {drafts.map((draft) => (
                <article
                  key={draft.id}
                  className="rounded-xl border border-border bg-background/70 p-4"
                >
                  <div className="flex items-center justify-between gap-3">
                    <h3 className="text-sm font-medium text-text-primary">
                      草案对比 · 基于版本 {draft.baseVersion}
                    </h3>
                    <span className="text-[11px] text-text-muted">{draft.actor}</span>
                  </div>
                  <p className="mt-2 text-xs text-text-secondary">{draft.reason}</p>
                  <div className="mt-3 grid gap-2 lg:grid-cols-2">
                    <DiffBox label="当前" content={selected.adaptiveProfile} />
                    <DiffBox label="候选" content={draft.adaptiveProfile} accent />
                  </div>
                  <div className="mt-3 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => onRejectDraft(draft)}
                      className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs"
                    >
                      <X className="h-3.5 w-3.5" />
                      拒绝草案
                    </button>
                    <button
                      type="button"
                      onClick={() => onPublishDraft(draft)}
                      className="flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white"
                    >
                      <Check className="h-3.5 w-3.5" />
                      批准发布
                    </button>
                  </div>
                </article>
              ))}
            </div>
          ) : null}
        </section>

        <section className="mt-4 rounded-2xl border border-border-subtle bg-surface/55 p-5">
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-accent" aria-hidden="true" />
            <h2 className="font-semibold text-text-primary">Loadout 装配</h2>
          </div>
          <p className="mt-1 text-xs text-text-muted">
            绑定记忆、知识库和 Skill；优先级越高越先进入 Agent.md。
          </p>
          <div className="mt-4 space-y-2">
            {bindings.map((binding, index) => (
              <div
                key={`${binding.kind}:${binding.targetId}:${index}`}
                className="grid grid-cols-[7rem_minmax(8rem,1fr)_6rem_6rem_2rem] gap-2"
              >
                <select
                  value={binding.kind}
                  onChange={(event) =>
                    setBindings((current) =>
                      current.map((item, itemIndex) =>
                        itemIndex === index
                          ? { ...item, kind: event.target.value as AgentBindingInput['kind'] }
                          : item
                      )
                    )
                  }
                  className="input"
                >
                  <option value="memory">memory</option>
                  <option value="knowledge">knowledge</option>
                  <option value="skill">skill</option>
                </select>
                <input
                  aria-label="绑定目标"
                  value={binding.targetId}
                  onChange={(event) =>
                    setBindings((current) =>
                      current.map((item, itemIndex) =>
                        itemIndex === index ? { ...item, targetId: event.target.value } : item
                      )
                    )
                  }
                  className="input"
                />
                <input
                  aria-label="优先级"
                  type="number"
                  value={binding.priority || 0}
                  onChange={(event) =>
                    setBindings((current) =>
                      current.map((item, itemIndex) =>
                        itemIndex === index
                          ? { ...item, priority: Number(event.target.value) }
                          : item
                      )
                    )
                  }
                  className="input"
                />
                <select
                  value={binding.mode || 'relevant'}
                  onChange={(event) =>
                    setBindings((current) =>
                      current.map((item, itemIndex) =>
                        itemIndex === index
                          ? { ...item, mode: event.target.value as AgentBindingInput['mode'] }
                          : item
                      )
                    )
                  }
                  className="input"
                >
                  <option value="always">always</option>
                  <option value="relevant">relevant</option>
                  <option value="on_demand">on demand</option>
                </select>
                <button
                  type="button"
                  aria-label="删除绑定"
                  onClick={() =>
                    setBindings((current) => current.filter((_, itemIndex) => itemIndex !== index))
                  }
                  className="flex items-center justify-center text-text-muted hover:text-error"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={() =>
                setBindings((current) => [
                  ...current,
                  { kind: 'memory', targetId: '', priority: 0, mode: 'relevant', enabled: true },
                ])
              }
              className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              添加绑定
            </button>
            <button
              type="button"
              onClick={() =>
                onSaveBindings(
                  selected,
                  bindings.filter((binding) => binding.targetId.trim())
                )
              }
              className="rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white"
            >
              保存装配
            </button>
          </div>
        </section>

        <section className="mt-4 grid gap-4 xl:grid-cols-2">
          <div className="rounded-2xl border border-border-subtle bg-surface/55 p-5">
            <div className="flex items-center gap-2">
              <FileCode2 className="h-4 w-4 text-accent" />
              <h2 className="font-semibold text-text-primary">Agent.md 运行预览</h2>
            </div>
            <pre className="mt-4 max-h-80 overflow-auto whitespace-pre-wrap rounded-xl bg-background p-4 text-xs leading-5 text-text-secondary">
              {preview}
            </pre>
          </div>
          <div className="rounded-2xl border border-border-subtle bg-surface/55 p-5">
            <div className="flex items-center gap-2">
              <History className="h-4 w-4 text-accent" />
              <h2 className="font-semibold text-text-primary">版本历史</h2>
            </div>
            <div className="mt-4 space-y-2">
              {versions.map((version) => (
                <div
                  key={version.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background/70 p-3"
                >
                  <div>
                    <div className="text-xs font-medium text-text-primary">
                      版本 {version.version}
                    </div>
                    <div className="mt-1 text-[11px] text-text-muted">
                      {version.changeReason} · {version.actor}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={version.version === selected.currentVersion}
                    onClick={() => onRollback(selected, version.version)}
                    className="rounded-lg border border-border px-2.5 py-1.5 text-[11px] text-text-secondary disabled:opacity-40"
                  >
                    回滚到此版本
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

function Field({
  label,
  className = '',
  children,
}: {
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={`block text-xs text-text-secondary ${className}`}>
      <span className="mb-1.5 block">{label}</span>
      {children}
    </label>
  );
}

function DiffBox({
  label,
  content,
  accent = false,
}: {
  label: string;
  content: string;
  accent?: boolean;
}) {
  return (
    <div
      className={`rounded-lg border p-3 ${accent ? 'border-accent/30 bg-accent/5' : 'border-border bg-surface/70'}`}
    >
      <div className="text-[10px] uppercase tracking-wide text-text-muted">{label}</div>
      <div className="mt-2 whitespace-pre-wrap text-xs leading-5 text-text-secondary">
        {content || '(空)'}
      </div>
    </div>
  );
}

export function AgentStudio() {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<AgentProfile[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [versions, setVersions] = useState<AgentProfileVersion[]>([]);
  const [drafts, setDrafts] = useState<AgentAdaptiveDraft[]>([]);
  const [preview, setPreview] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  const selected = profiles.find((profile) => profile.id === selectedId) || null;

  const loadProfiles = useCallback(async (preferredId?: string) => {
    try {
      const next = await window.electronAPI.memory.listAgentProfiles();
      setProfiles(next);
      setSelectedId((current) => {
        const candidate = preferredId || current;
        return candidate && next.some((profile) => profile.id === candidate)
          ? candidate
          : next[0]?.id || null;
      });
      setError(null);
      setState('ready');
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : String(nextError));
      setState('error');
    }
  }, []);

  useEffect(() => {
    void loadProfiles();
  }, [loadProfiles]);

  const loadSelected = useCallback(async (profileId: string | null) => {
    if (!profileId) {
      setVersions([]);
      setDrafts([]);
      setPreview('');
      return;
    }
    const [nextVersions, nextDrafts, nextPreview] = await Promise.all([
      window.electronAPI.memory.listAgentProfileVersions(profileId),
      window.electronAPI.memory.listAgentAdaptiveDrafts(profileId, 'draft'),
      window.electronAPI.memory.previewAgentMd({ agentId: profileId }),
    ]);
    setVersions(nextVersions);
    setDrafts(nextDrafts);
    setPreview(nextPreview);
  }, []);

  useEffect(() => {
    void loadSelected(selectedId).catch((nextError) =>
      setError(nextError instanceof Error ? nextError.message : String(nextError))
    );
  }, [loadSelected, selectedId]);

  const mutate = useCallback(
    async (operation: () => Promise<{ id?: string }>, preferredId?: string) => {
      try {
        const result = await operation();
        const targetId = preferredId || result.id || selectedId;
        await loadProfiles(targetId || undefined);
        await loadSelected(targetId);
      } catch (nextError) {
        setError(nextError instanceof Error ? nextError.message : String(nextError));
        setState('error');
      }
    },
    [loadProfiles, loadSelected, selectedId]
  );

  return (
    <>
      <AgentStudioView
        state={state}
        error={error}
        profiles={profiles}
        selected={selected}
        versions={versions}
        drafts={drafts}
        preview={preview}
        onSelect={(profile) => setSelectedId(profile.id)}
        onCreate={() => setShowCreate(true)}
        onSaveProtected={(profile, input) =>
          void mutate(
            () => window.electronAPI.memory.updateAgentProtectedLayer(profile.id, input),
            profile.id
          )
        }
        onSaveMetadata={(profile, input) =>
          void mutate(
            () => window.electronAPI.memory.updateAgentProfileMetadata(profile.id, input),
            profile.id
          )
        }
        onCreateDraft={(profile, adaptiveProfile) =>
          void mutate(
            () =>
              window.electronAPI.memory.createAgentAdaptiveDraft(profile.id, {
                adaptiveProfile,
                reason: '用户在 Agent 工作室创建草案',
              }),
            profile.id
          )
        }
        onPublishDraft={(draft) =>
          void mutate(
            () => window.electronAPI.memory.publishAgentAdaptiveDraft(draft.id),
            draft.agentId
          )
        }
        onRejectDraft={(draft) =>
          void mutate(
            () => window.electronAPI.memory.rejectAgentAdaptiveDraft(draft.id),
            draft.agentId
          )
        }
        onSaveBindings={(profile, nextBindings) =>
          void mutate(
            () => window.electronAPI.memory.setAgentBindings(profile.id, nextBindings),
            profile.id
          )
        }
        onRollback={(profile, version) =>
          void mutate(
            () => window.electronAPI.memory.rollbackAgentProfile(profile.id, version),
            profile.id
          )
        }
        onRetry={() => void loadProfiles()}
      />
      {showCreate ? (
        <AgentCreateDialog
          onCancel={() => setShowCreate(false)}
          onSave={(input) => {
            setShowCreate(false);
            void mutate(() => window.electronAPI.memory.createAgentProfile(input));
          }}
        />
      ) : null}
    </>
  );
}

function AgentCreateDialog({
  onCancel,
  onSave,
}: {
  onCancel: () => void;
  onSave: (input: AgentProfileCreateInput) => void;
}) {
  const [name, setName] = useState('');
  const [constitution, setConstitution] = useState('');
  const [scope, setScope] = useState<AgentProfile['scope']>('private');
  const [workspaceKey, setWorkspaceKey] = useState('');
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-6"
      role="dialog"
      aria-modal="true"
      aria-label="创建 Agent"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSave({
            name,
            protectedConstitution: constitution,
            adaptiveProfile: '',
            scope,
            workspaceKey: scope === 'workspace' ? workspaceKey.trim() || null : null,
            isDefault: false,
          });
        }}
        className="w-full max-w-lg rounded-2xl border border-border bg-background p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-text-primary">创建 Agent</h2>
          <button type="button" onClick={onCancel} aria-label="关闭">
            <X className="h-4 w-4" />
          </button>
        </div>
        <Field label="名称" className="mt-4">
          <input
            autoFocus
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="input"
          />
        </Field>
        <Field label="生效范围" className="mt-3">
          <select
            value={scope}
            onChange={(event) => setScope(event.target.value as AgentProfile['scope'])}
            className="input"
          >
            <option value="private">全局默认候选</option>
            <option value="workspace">指定工作区</option>
          </select>
        </Field>
        {scope === 'workspace' ? (
          <Field label="工作区路径" className="mt-3">
            <input
              required
              value={workspaceKey}
              onChange={(event) => setWorkspaceKey(event.target.value)}
              placeholder="D:/projects/customer-a"
              className="input"
            />
          </Field>
        ) : null}
        <Field label="受保护宪法" className="mt-3">
          <textarea
            required
            rows={5}
            value={constitution}
            onChange={(event) => setConstitution(event.target.value)}
            className="input resize-y"
          />
        </Field>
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
            创建
          </button>
        </div>
      </form>
    </div>
  );
}
