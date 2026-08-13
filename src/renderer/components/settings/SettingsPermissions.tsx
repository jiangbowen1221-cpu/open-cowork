import { ShieldCheck, ShieldAlert } from 'lucide-react';
import { useAppStore } from '../../store';

export function SettingsPermissions() {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const mode = settings.permissionMode || 'full_access';

  return (
    <div className="space-y-6">
      <div>
        <h4 className="text-sm font-medium text-text-primary">运行权限</h4>
        <p className="mt-1 text-sm text-text-muted">
          控制智能体调用 bash、写文件、编辑文件、MCP 工具时是否需要你手动确认。
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <button
          type="button"
          onClick={() => updateSettings({ permissionMode: 'guided' })}
          className={`rounded-xl border-2 p-4 text-left transition-all ${
            mode === 'guided'
              ? 'border-accent bg-accent/5'
              : 'border-border bg-surface hover:border-accent/50'
          }`}
        >
          <div className="flex items-center gap-3">
            <ShieldAlert className="h-5 w-5 text-warning" />
            <div>
              <p className="font-medium text-text-primary">询问确认</p>
              <p className="mt-1 text-xs leading-5 text-text-muted">
                写文件、执行命令等高风险动作会弹窗确认。适合客户版或谨慎操作。
              </p>
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => updateSettings({ permissionMode: 'full_access' })}
          className={`rounded-xl border-2 p-4 text-left transition-all ${
            mode === 'full_access'
              ? 'border-accent bg-accent/5'
              : 'border-border bg-surface hover:border-accent/50'
          }`}
        >
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-5 w-5 text-success" />
            <div>
              <p className="font-medium text-text-primary">完全访问</p>
              <p className="mt-1 text-xs leading-5 text-text-muted">
                自动允许所有工具调用，不再弹权限确认。适合你自己的演示和开发机器。
              </p>
            </div>
          </div>
        </button>
      </div>

      <div className="rounded-xl border border-warning/30 bg-warning/10 p-4 text-sm text-text-secondary">
        当前模式：
        <span className="ml-1 font-semibold text-text-primary">
          {mode === 'full_access' ? '完全访问，自动通过所有工具调用' : '询问确认'}
        </span>
      </div>
    </div>
  );
}
