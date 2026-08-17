import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  CircleAlert,
  FolderOpen,
  KeyRound,
  RefreshCw,
  Save,
  ShieldCheck,
  WandSparkles,
} from 'lucide-react';
import type { HarnessRuntimeConfig, HarnessRuntimeStatus } from '../../types';
import { SettingsContentSection } from './shared';

const DEFAULT_RUNTIME: HarnessRuntimeConfig = {
  enabled: false,
  routing: 'code',
  repoPath: '',
  homePath: '',
  permissionMode: 'inherit',
  timeoutMs: 300_000,
};

const DEFAULT_BASE_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1';
const DEFAULT_MODELS = ['kimi-k2.6', 'deepseek-v4-pro', 'deepseek-v4-flash', 'glm-5.2'];

function CheckRow({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 text-sm text-text-secondary">
      {ok ? (
        <CheckCircle2 className="h-4 w-4 flex-none text-success" />
      ) : (
        <CircleAlert className="h-4 w-4 flex-none text-warning" />
      )}
      <span>{children}</span>
    </div>
  );
}

export function SettingsHarness() {
  const [draft, setDraft] = useState<HarnessRuntimeConfig>(DEFAULT_RUNTIME);
  const [status, setStatus] = useState<HarnessRuntimeStatus | null>(null);
  const [busy, setBusy] = useState(true);
  const [notice, setNotice] = useState('');
  const [baseURL, setBaseURL] = useState(DEFAULT_BASE_URL);
  const [defaultModel, setDefaultModel] = useState(DEFAULT_MODELS[0]);
  const [modelsText, setModelsText] = useState(DEFAULT_MODELS.join(', '));
  const [apiKey, setApiKey] = useState('');

  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      const [config, nextStatus] = await Promise.all([
        window.electronAPI.config.get(),
        window.electronAPI.harness.getStatus(),
      ]);
      setDraft({ ...DEFAULT_RUNTIME, ...(config.harnessRuntime || {}) });
      setStatus(nextStatus);
      setNotice('');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function selectPath(field: 'repoPath' | 'homePath') {
    const selected = await window.electronAPI.invoke<string | null>({
      type: 'folder.select',
      payload: {},
    });
    if (selected) setDraft((current) => ({ ...current, [field]: selected }));
  }

  async function save() {
    setBusy(true);
    try {
      const result = await window.electronAPI.config.save({ harnessRuntime: draft });
      setDraft({ ...DEFAULT_RUNTIME, ...(result.config.harnessRuntime || {}) });
      const nextStatus = await window.electronAPI.harness.getStatus();
      setStatus(nextStatus);
      setNotice(
        nextStatus.ready
          ? '配置已保存，Harness 运行环境体检通过。'
          : `配置已保存，但环境尚未就绪：${nextStatus.errors.join(' ')}`
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  async function provision() {
    setBusy(true);
    try {
      const models = modelsText
        .split(/[，,\n]/)
        .map((value) => value.trim())
        .filter(Boolean);
      const result = await window.electronAPI.harness.provision({
        homePath: draft.homePath,
        baseURL,
        model: defaultModel,
        models,
        apiKey,
      });
      setDraft((current) => ({ ...current, homePath: result.homePath }));
      setApiKey('');
      const nextStatus = await window.electronAPI.harness.getStatus();
      setStatus(nextStatus);
      setNotice(
        nextStatus.ready
          ? `隔离运行目录初始化成功，默认模型：${result.model}。API Key 未写入 open-cowork 配置。`
          : `隔离运行目录已写入，但仍需修复：${nextStatus.errors.join(' ')}`
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  const inputClass =
    'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-text-primary outline-none focus:border-accent';

  return (
    <div className="space-y-2">
      <SettingsContentSection
        title="执行引擎"
        description="启用后，选中的任务会交给官方 DeepSeek-Harness headless profile 执行；会话、目标、记忆和许可证仍由 open-cowork 管理。"
      >
        <label className="flex items-center justify-between rounded-xl border border-border bg-surface p-4">
          <div>
            <p className="text-sm font-medium text-text-primary">启用 DeepSeek-Harness</p>
            <p className="mt-1 text-xs leading-5 text-text-muted">
              默认关闭。建议先完成下方环境体检，再打开任务路由。
            </p>
          </div>
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(event) =>
              setDraft((current) => ({ ...current, enabled: event.target.checked }))
            }
            className="h-4 w-4 accent-accent"
          />
        </label>

        <div className="grid gap-3 md:grid-cols-2">
          <label className="space-y-1.5 text-sm text-text-secondary">
            <span>任务路由</span>
            <select
              value={draft.routing}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  routing: event.target.value === 'all' ? 'all' : 'code',
                }))
              }
              className={inputClass}
            >
              <option value="code">仅代码开发任务（推荐）</option>
              <option value="all">全部任务</option>
            </select>
          </label>
          <label className="space-y-1.5 text-sm text-text-secondary">
            <span>单次任务超时（秒）</span>
            <input
              type="number"
              min={30}
              max={1800}
              value={Math.round(draft.timeoutMs / 1000)}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  timeoutMs: Math.max(30, Number(event.target.value) || 30) * 1000,
                }))
              }
              className={inputClass}
            />
          </label>
        </div>
      </SettingsContentSection>

      <SettingsContentSection
        title="运行目录"
        description="仓库目录存放官方代码与依赖；DSH_HOME 单独保存模型设置和凭据。API Key 不会复制到 open-cowork 配置。"
      >
        {(['repoPath', 'homePath'] as const).map((field) => (
          <label key={field} className="block space-y-1.5 text-sm text-text-secondary">
            <span>{field === 'repoPath' ? 'DeepSeek-Harness 仓库目录' : 'DSH_HOME 目录'}</span>
            <div className="flex gap-2">
              <input
                value={draft[field]}
                onChange={(event) =>
                  setDraft((current) => ({ ...current, [field]: event.target.value }))
                }
                placeholder={
                  field === 'repoPath'
                    ? '包含 package.json 的仓库目录'
                    : '包含 settings.yaml 的目录'
                }
                className={inputClass}
              />
              <button
                type="button"
                onClick={() => void selectPath(field)}
                className="rounded-lg border border-border px-3 text-text-secondary hover:border-accent hover:text-text-primary"
                title="选择文件夹"
              >
                <FolderOpen className="h-4 w-4" />
              </button>
            </div>
          </label>
        ))}
      </SettingsContentSection>

      <SettingsContentSection
        title="一键初始化模型"
        description="在本机 DSH_HOME 生成官方 Harness 所需的 settings.yaml 与隔离凭据文件。密钥不会进入安装包、日志或 open-cowork 配置。"
      >
        <div className="grid gap-3 md:grid-cols-2">
          <label className="space-y-1.5 text-sm text-text-secondary md:col-span-2">
            <span>OpenAI 兼容服务地址</span>
            <input
              value={baseURL}
              onChange={(event) => setBaseURL(event.target.value)}
              className={inputClass}
            />
          </label>
          <label className="space-y-1.5 text-sm text-text-secondary">
            <span>默认模型</span>
            <input
              value={defaultModel}
              onChange={(event) => setDefaultModel(event.target.value)}
              className={inputClass}
            />
          </label>
          <label className="space-y-1.5 text-sm text-text-secondary">
            <span>可用模型（逗号分隔）</span>
            <input
              value={modelsText}
              onChange={(event) => setModelsText(event.target.value)}
              className={inputClass}
            />
          </label>
          <label className="space-y-1.5 text-sm text-text-secondary md:col-span-2">
            <span className="flex items-center gap-2">
              <KeyRound className="h-4 w-4" /> API Key
            </span>
            <input
              type="password"
              value={apiKey}
              autoComplete="new-password"
              onChange={(event) => setApiKey(event.target.value)}
              placeholder="仅在点击初始化时发送到主进程，并写入 DSH_HOME"
              className={inputClass}
            />
          </label>
        </div>
        <button
          type="button"
          disabled={busy || !apiKey.trim() || !defaultModel.trim() || !baseURL.trim()}
          onClick={() => void provision()}
          className="flex items-center gap-2 rounded-lg bg-success px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          <WandSparkles className="h-4 w-4" />
          初始化或更新隔离运行目录
        </button>
      </SettingsContentSection>

      <SettingsContentSection
        title="权限映射"
        description="继承模式会把 open-cowork 的“询问确认”映射为 workspace-write，把“完全访问”映射为 danger-full-access。"
      >
        <div className="grid gap-2 md:grid-cols-3">
          {([
            ['inherit', '继承主应用'],
            ['workspace-write', '仅工作区写入'],
            ['danger-full-access', '完全访问'],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => setDraft((current) => ({ ...current, permissionMode: value }))}
              className={`rounded-xl border-2 p-3 text-left text-sm transition-colors ${
                draft.permissionMode === value
                  ? 'border-accent bg-accent/5 text-text-primary'
                  : 'border-border bg-surface text-text-secondary hover:border-accent/50'
              }`}
            >
              <ShieldCheck className="mb-2 h-4 w-4" />
              {label}
            </button>
          ))}
        </div>
      </SettingsContentSection>

      <SettingsContentSection
        title="环境体检"
        description="这里只检查路径、依赖和凭据边界，不会显示或返回 API Key。"
      >
        <div
          className={`rounded-xl border p-4 ${
            status?.ready
              ? 'border-success/30 bg-success/5'
              : 'border-warning/30 bg-warning/5'
          }`}
        >
          <p className="mb-3 text-sm font-semibold text-text-primary">
            {status?.ready ? 'Harness 已就绪' : 'Harness 尚未就绪'}
          </p>
          <div className="grid gap-2 md:grid-cols-2">
            <CheckRow ok={status?.checks.repository || false}>官方仓库入口</CheckRow>
            <CheckRow ok={status?.checks.dependencies || false}>Node/tsx 依赖</CheckRow>
            <CheckRow ok={status?.checks.settings || false}>settings.yaml</CheckRow>
            <CheckRow ok={status?.checks.credentials || false}>隔离凭据文件</CheckRow>
          </div>
          {status?.errors.length ? (
            <p className="mt-3 text-xs leading-5 text-warning">{status.errors.join(' ')}</p>
          ) : null}
        </div>
      </SettingsContentSection>

      {notice ? (
        <p className="rounded-lg bg-background-secondary p-3 text-sm text-text-secondary">
          {notice}
        </p>
      ) : null}
      <div className="flex justify-end gap-2 py-4">
        <button
          type="button"
          disabled={busy}
          onClick={() => void refresh()}
          className="flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm text-text-secondary hover:border-accent disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
          重新体检
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void save()}
          className="flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          <Save className="h-4 w-4" />
          保存 Harness 配置
        </button>
      </div>
    </div>
  );
}
