import { Archive, Edit3, Link2, LockKeyhole, RotateCcw, Trash2, UnlockKeyhole } from 'lucide-react';
import type { MemoryAsset, MemoryAssetVersion } from '../../../shared/memory-contracts';

interface MemoryAssetDetailProps {
  asset: MemoryAsset | null;
  versions: MemoryAssetVersion[];
  onEdit: (asset: MemoryAsset) => void;
  onToggleLock: (asset: MemoryAsset) => void;
  onForget: (asset: MemoryAsset) => void;
  onRestore: (asset: MemoryAsset) => void;
  onPurge: (asset: MemoryAsset) => void;
  onRollback: (asset: MemoryAsset, version: number) => void;
}

function formatDate(timestamp?: number | null): string {
  if (!timestamp) return '未记录';
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(timestamp);
}

export function MemoryAssetDetail({
  asset,
  versions,
  onEdit,
  onToggleLock,
  onForget,
  onRestore,
  onPurge,
  onRollback,
}: MemoryAssetDetailProps) {
  if (!asset) {
    return (
      <section
        className="flex h-full items-center justify-center p-8 text-center"
        aria-label="记忆详情"
      >
        <p className="max-w-xs text-sm leading-6 text-text-muted">
          从左侧选择一条记忆，查看内容、来源、版本与生命周期记录。
        </p>
      </section>
    );
  }

  return (
    <section className="min-h-0 overflow-y-auto p-5" aria-label="记忆详情">
      <div className="flex items-start justify-between gap-4 border-b border-border-muted pb-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
            <span>{asset.level}</span>
            <span aria-hidden="true">·</span>
            <span>{asset.type}</span>
            <span aria-hidden="true">·</span>
            <span>{asset.scope}</span>
          </div>
          <h2 className="mt-2 break-words text-xl font-semibold tracking-tight text-text-primary">
            {asset.title}
          </h2>
        </div>
        <div className="flex flex-none items-center gap-1">
          <button
            type="button"
            onClick={() => onEdit(asset)}
            disabled={asset.locked || asset.status === 'forgotten'}
            className="rounded-xl p-2 text-text-secondary hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40"
            title="编辑"
          >
            <Edit3 className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only">编辑</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleLock(asset)}
            className="rounded-xl p-2 text-text-secondary hover:bg-surface-hover"
            title={asset.locked ? '解锁' : '锁定'}
          >
            {asset.locked ? (
              <UnlockKeyhole className="h-4 w-4" aria-hidden="true" />
            ) : (
              <LockKeyhole className="h-4 w-4" aria-hidden="true" />
            )}
            <span className="sr-only">{asset.locked ? '解锁' : '锁定'}</span>
          </button>
          {asset.status === 'forgotten' ? (
            <>
              <button
                type="button"
                onClick={() => onRestore(asset)}
                className="rounded-xl px-2 py-2 text-xs font-medium text-text-secondary hover:bg-surface-hover"
              >
                恢复
              </button>
              <button
                type="button"
                onClick={() => onPurge(asset)}
                disabled={asset.locked}
                className="flex items-center gap-1 rounded-xl px-2 py-2 text-xs font-medium text-error hover:bg-error/10 disabled:cursor-not-allowed disabled:opacity-40"
                title="永久清除"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                永久清除
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => onForget(asset)}
              disabled={asset.locked}
              className="rounded-xl px-2 py-2 text-xs font-medium text-text-secondary hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              遗忘
            </button>
          )}
        </div>
      </div>

      <div className="py-5">
        <p className="whitespace-pre-wrap text-sm leading-7 text-text-primary">{asset.content}</p>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-y border-border-muted py-4 text-xs">
        <div>
          <dt className="text-text-muted">置信度</dt>
          <dd className="mt-1 font-medium text-text-primary">
            {Math.round(asset.confidence * 100)}%
          </dd>
        </div>
        <div>
          <dt className="text-text-muted">敏感级别</dt>
          <dd className="mt-1 font-medium text-text-primary">{asset.sensitivity}</dd>
        </div>
        <div>
          <dt className="text-text-muted">最后更新</dt>
          <dd className="mt-1 font-medium text-text-primary">{formatDate(asset.updatedAt)}</dd>
        </div>
        <div>
          <dt className="text-text-muted">最后调用</dt>
          <dd className="mt-1 font-medium text-text-primary">{formatDate(asset.lastUsedAt)}</dd>
        </div>
      </dl>

      <div className="py-5">
        <div className="flex items-center gap-2">
          <Link2 className="h-4 w-4 text-text-muted" aria-hidden="true" />
          <h3 className="text-sm font-medium text-text-primary">来源证据</h3>
        </div>
        <div className="mt-3 space-y-2">
          {asset.sourceRefs.length ? (
            asset.sourceRefs.map((source, index) => (
              <div
                key={`${source.kind}:${source.id}:${index}`}
                className="rounded-xl bg-surface/60 p-3"
              >
                <div className="text-xs font-medium text-text-secondary">
                  {source.label || `${source.kind}: ${source.id}`}
                </div>
                {source.excerpt && (
                  <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-text-muted">
                    {source.excerpt}
                  </p>
                )}
                {source.filePath && (
                  <div className="mt-1 break-all text-[11px] text-text-muted">
                    {source.filePath}
                  </div>
                )}
              </div>
            ))
          ) : (
            <p className="text-xs text-text-muted">
              这条记忆没有可追溯来源，建议补充后再用于自动决策。
            </p>
          )}
        </div>
      </div>

      <div className="border-t border-border-muted pt-5">
        <div className="flex items-center gap-2">
          <Archive className="h-4 w-4 text-text-muted" aria-hidden="true" />
          <h3 className="text-sm font-medium text-text-primary">版本历史</h3>
        </div>
        <div className="mt-3 space-y-2">
          {versions.map((version) => (
            <div
              key={version.id}
              className="flex items-start justify-between gap-4 rounded-xl border border-border-subtle px-3 py-3"
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-text-primary">版本 {version.version}</div>
                <div className="mt-1 text-[11px] text-text-muted">
                  {version.changeReason} · {version.actor} · {formatDate(version.createdAt)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onRollback(asset, version.version)}
                disabled={asset.locked || version.version === asset.currentVersion}
                className="flex flex-none items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium text-text-secondary hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-40"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                回滚到此版本
              </button>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
