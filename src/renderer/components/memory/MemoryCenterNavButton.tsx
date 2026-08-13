import { BrainCircuit } from 'lucide-react';

export interface MemoryCenterNavButtonProps {
  collapsed: boolean;
  active: boolean;
  onOpen: () => void;
}

export function MemoryCenterNavButton({ collapsed, active, onOpen }: MemoryCenterNavButtonProps) {
  if (collapsed) {
    return (
      <button
        type="button"
        onClick={onOpen}
        aria-label="打开记忆中心"
        aria-current={active ? 'page' : undefined}
        title="记忆中心"
        className={`flex h-9 w-9 items-center justify-center rounded-2xl transition-colors ${
          active
            ? 'bg-accent text-white shadow-sm'
            : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
        }`}
      >
        <BrainCircuit className="h-4 w-4" aria-hidden="true" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={active ? 'page' : undefined}
      className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors ${
        active
          ? 'border-accent/30 bg-accent-muted/20 text-text-primary'
          : 'border-transparent bg-background/40 text-text-secondary hover:border-border-subtle hover:bg-surface-hover hover:text-text-primary'
      }`}
    >
      <span
        className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl ${
          active ? 'bg-accent text-white' : 'bg-surface text-text-secondary'
        }`}
      >
        <BrainCircuit className="h-4 w-4" aria-hidden="true" />
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] font-medium text-text-primary">记忆中心</span>
        <span className="block truncate text-[11px] text-text-muted">管理长期记忆与智能体成长</span>
      </span>
    </button>
  );
}
