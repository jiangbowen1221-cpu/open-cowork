import { FileText, LockKeyhole, Search } from 'lucide-react';
import type { MemoryAsset } from '../../../shared/memory-contracts';

interface MemoryAssetListProps {
  assets: MemoryAsset[];
  selectedId?: string | null;
  search: string;
  onSearchChange: (value: string) => void;
  onSelect: (asset: MemoryAsset) => void;
  onCreate: () => void;
}

const levelLabels: Record<MemoryAsset['level'], string> = {
  L0: '原始证据',
  L1: '原子记忆',
  L2: '场景经验',
  L3: '长期画像',
};

export function MemoryAssetList({
  assets,
  selectedId,
  search,
  onSearchChange,
  onSelect,
  onCreate,
}: MemoryAssetListProps) {
  return (
    <section className="flex min-h-0 flex-col" aria-label="记忆资产列表">
      <div className="flex gap-2 border-b border-border-muted p-3">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">搜索记忆</span>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted"
            aria-hidden="true"
          />
          <input
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="搜索内容、来源或标签"
            className="w-full rounded-xl border border-border-subtle bg-background py-2 pl-9 pr-3 text-sm text-text-primary outline-none transition-colors placeholder:text-text-muted focus:border-accent"
          />
        </label>
        <button
          type="button"
          onClick={onCreate}
          className="whitespace-nowrap rounded-xl bg-accent px-3 py-2 text-sm font-medium text-white transition-transform active:scale-[0.98]"
        >
          新建记忆
        </button>
      </div>

      {assets.length ? (
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {assets.map((asset) => {
            const selected = asset.id === selectedId;
            return (
              <button
                key={asset.id}
                type="button"
                data-memory-asset={asset.id}
                onClick={() => onSelect(asset)}
                className={`mb-1 w-full rounded-xl px-3 py-3 text-left transition-colors ${
                  selected
                    ? 'bg-accent/10 text-text-primary ring-1 ring-inset ring-accent/30'
                    : 'hover:bg-surface-hover text-text-secondary'
                }`}
              >
                <div className="flex items-start gap-3">
                  <FileText
                    className="mt-0.5 h-4 w-4 flex-none text-text-muted"
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">{asset.title}</span>
                      {asset.locked && (
                        <LockKeyhole
                          className="h-3.5 w-3.5 flex-none text-text-muted"
                          aria-label="已锁定"
                        />
                      )}
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs leading-5 text-text-muted">
                      {asset.summary || asset.content}
                    </p>
                    <div className="mt-2 flex items-center gap-2 text-[11px] text-text-muted">
                      <span>{levelLabels[asset.level]}</span>
                      <span aria-hidden="true">·</span>
                      <span>{asset.scope}</span>
                      <span aria-hidden="true">·</span>
                      <span>版本 {asset.currentVersion}</span>
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-surface-hover text-text-muted">
            <FileText className="h-5 w-5" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-sm font-medium text-text-primary">还没有可管理的记忆</h3>
          <p className="mt-1 max-w-xs text-xs leading-5 text-text-muted">
            完成带记忆的对话后会自动沉淀，也可以手动创建一条可锁定的长期记忆。
          </p>
          <button
            type="button"
            onClick={onCreate}
            className="mt-4 rounded-xl border border-border px-3 py-2 text-sm font-medium text-text-primary hover:bg-surface-hover active:scale-[0.98]"
          >
            新建记忆
          </button>
        </div>
      )}
    </section>
  );
}
