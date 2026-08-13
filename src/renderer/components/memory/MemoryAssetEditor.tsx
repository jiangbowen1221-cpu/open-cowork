import { useEffect, useState } from 'react';
import type {
  MemoryAsset,
  MemoryAssetCreateInput,
  MemoryAssetLevel,
  MemoryAssetScope,
  MemoryAssetType,
  MemoryAssetUpdateInput,
  MemorySensitivity,
} from '../../../shared/memory-contracts';

interface MemoryAssetEditorProps {
  asset: MemoryAsset | null;
  onCancel: () => void;
  onSave: (input: MemoryAssetCreateInput | MemoryAssetUpdateInput) => Promise<void>;
}

export function MemoryAssetEditor({ asset, onCancel, onSave }: MemoryAssetEditorProps) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [summary, setSummary] = useState('');
  const [level, setLevel] = useState<MemoryAssetLevel>('L3');
  const [type, setType] = useState<MemoryAssetType>('persona');
  const [scope, setScope] = useState<MemoryAssetScope>('private');
  const [sensitivity, setSensitivity] = useState<MemorySensitivity>('internal');
  const [confidence, setConfidence] = useState(80);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTitle(asset?.title || '');
    setContent(asset?.content || '');
    setSummary(asset?.summary || '');
    setLevel(asset?.level || 'L3');
    setType(asset?.type || 'persona');
    setScope(asset?.scope || 'private');
    setSensitivity(asset?.sensitivity || 'internal');
    setConfidence(Math.round((asset?.confidence ?? 0.8) * 100));
    setError(null);
  }, [asset]);

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-background/70 p-6 backdrop-blur-sm">
      <form
        className="w-full max-w-2xl rounded-2xl border border-border bg-background p-5 shadow-2xl shadow-background/40"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!title.trim() || !content.trim()) {
            setError('标题和记忆内容不能为空');
            return;
          }
          setSaving(true);
          setError(null);
          try {
            await onSave(
              asset
                ? {
                    title: title.trim(),
                    content: content.trim(),
                    summary: summary.trim(),
                    scope,
                    sensitivity,
                    confidence: confidence / 100,
                    changeReason: '用户在记忆中心编辑',
                  }
                : {
                    type,
                    level,
                    title: title.trim(),
                    content: content.trim(),
                    summary: summary.trim(),
                    scope,
                    sensitivity,
                    confidence: confidence / 100,
                    sourceRefs: [{ kind: 'manual', id: `manual:${Date.now()}` }],
                    changeReason: '用户在记忆中心创建',
                  }
            );
          } catch (nextError) {
            setError(nextError instanceof Error ? nextError.message : String(nextError));
          } finally {
            setSaving(false);
          }
        }}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-text-primary">
              {asset ? '编辑记忆' : '新建记忆'}
            </h2>
            <p className="mt-1 text-xs text-text-muted">每次保存都会创建可回滚的新版本。</p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="text-sm text-text-muted hover:text-text-primary"
          >
            取消
          </button>
        </div>

        <div className="mt-5 grid gap-4">
          <label className="grid gap-1.5 text-xs text-text-secondary">
            标题
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              className="rounded-xl border border-border bg-surface/40 px-3 py-2.5 text-sm text-text-primary outline-none focus:border-accent"
            />
          </label>
          <label className="grid gap-1.5 text-xs text-text-secondary">
            记忆内容
            <textarea
              value={content}
              onChange={(event) => setContent(event.target.value)}
              rows={6}
              className="resize-y rounded-xl border border-border bg-surface/40 px-3 py-2.5 text-sm leading-6 text-text-primary outline-none focus:border-accent"
            />
          </label>
          <label className="grid gap-1.5 text-xs text-text-secondary">
            摘要
            <input
              value={summary}
              onChange={(event) => setSummary(event.target.value)}
              className="rounded-xl border border-border bg-surface/40 px-3 py-2.5 text-sm text-text-primary outline-none focus:border-accent"
            />
          </label>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {!asset && (
              <>
                <label className="grid gap-1.5 text-xs text-text-secondary">
                  层级
                  <select
                    value={level}
                    onChange={(event) => setLevel(event.target.value as MemoryAssetLevel)}
                    className="rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text-primary"
                  >
                    {(['L0', 'L1', 'L2', 'L3'] as const).map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1.5 text-xs text-text-secondary">
                  类型
                  <select
                    value={type}
                    onChange={(event) => setType(event.target.value as MemoryAssetType)}
                    className="rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text-primary"
                  >
                    {(
                      ['persona', 'scenario', 'atom', 'raw_session', 'knowledge_link'] as const
                    ).map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                </label>
              </>
            )}
            <label className="grid gap-1.5 text-xs text-text-secondary">
              作用范围
              <select
                value={scope}
                onChange={(event) => setScope(event.target.value as MemoryAssetScope)}
                className="rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text-primary"
              >
                {(['private', 'workspace', 'team', 'restricted', 'agent'] as const).map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-xs text-text-secondary">
              敏感级别
              <select
                value={sensitivity}
                onChange={(event) => setSensitivity(event.target.value as MemorySensitivity)}
                className="rounded-xl border border-border bg-surface px-3 py-2 text-sm text-text-primary"
              >
                {(['public', 'internal', 'confidential', 'restricted'] as const).map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
          </div>

          <label className="grid gap-1.5 text-xs text-text-secondary">
            置信度：{confidence}%
            <input
              type="range"
              min={0}
              max={100}
              value={confidence}
              onChange={(event) => setConfidence(Number(event.target.value))}
              className="accent-accent"
            />
          </label>
        </div>

        {error && (
          <p role="alert" className="mt-4 text-sm text-error">
            {error}
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl px-4 py-2 text-sm text-text-secondary hover:bg-surface-hover"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            {saving ? '保存中…' : '保存版本'}
          </button>
        </div>
      </form>
    </div>
  );
}
