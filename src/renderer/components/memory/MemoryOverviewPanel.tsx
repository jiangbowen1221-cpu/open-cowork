import { Archive, BrainCircuit, Clock3, LockKeyhole, Sparkles } from 'lucide-react';
import type { MemoryAssetOverview } from '../../../shared/memory-contracts';

interface MemoryOverviewPanelProps {
  overview: MemoryAssetOverview;
}

const metrics = [
  { key: 'active', label: '有效记忆', icon: BrainCircuit },
  { key: 'candidate', label: '待审核', icon: Sparkles },
  { key: 'locked', label: '已锁定', icon: LockKeyhole },
  { key: 'expired', label: '已过期', icon: Clock3 },
  { key: 'forgotten', label: '可恢复遗忘', icon: Archive },
] as const;

export function MemoryOverviewPanel({ overview }: MemoryOverviewPanelProps) {
  return (
    <section aria-labelledby="memory-overview-title" className="space-y-5">
      <div className="flex items-end justify-between gap-6 border-b border-border-muted pb-4">
        <div>
          <h2 id="memory-overview-title" className="text-lg font-semibold text-text-primary">
            记忆运行概况
          </h2>
          <p className="mt-1 text-sm text-text-muted">
            这里只展示真实进入资产库的记忆，不用估算数或演示数据填充。
          </p>
        </div>
        <div className="text-right">
          <div className="text-3xl font-semibold tracking-tight text-text-primary">
            {overview.total}
          </div>
          <div className="text-xs text-text-muted">全部资产</div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-x-6 gap-y-4 xl:grid-cols-5">
        {metrics.map(({ key, label, icon: Icon }) => (
          <div key={key} className="border-l-2 border-border px-3 py-1">
            <div className="flex items-center gap-2 text-xs text-text-muted">
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              {label}
            </div>
            <div className="mt-2 text-xl font-semibold text-text-primary">{overview[key]}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-border-subtle bg-surface/50 p-4">
          <h3 className="text-sm font-medium text-text-primary">分层结构</h3>
          <div className="mt-4 grid grid-cols-4 gap-2">
            {(['L0', 'L1', 'L2', 'L3'] as const).map((level) => (
              <div key={level} className="rounded-xl bg-background/70 px-3 py-3 text-center">
                <div className="text-xs font-medium text-text-muted">{level}</div>
                <div className="mt-1 text-lg font-semibold text-text-primary">
                  {overview.byLevel[level]}
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-2xl border border-border-subtle bg-surface/50 p-4">
          <h3 className="text-sm font-medium text-text-primary">作用范围</h3>
          <div className="mt-4 space-y-2">
            {Object.entries(overview.byScope).length ? (
              Object.entries(overview.byScope).map(([scope, count]) => (
                <div key={scope} className="flex items-center justify-between text-sm">
                  <span className="text-text-secondary">{scope}</span>
                  <span className="font-medium tabular-nums text-text-primary">{count}</span>
                </div>
              ))
            ) : (
              <p className="text-sm text-text-muted">暂无作用域数据</p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
