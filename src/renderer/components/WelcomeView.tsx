import { useState } from 'react';
import { ArrowRight, BriefcaseBusiness, MessageCircle, Target } from 'lucide-react';
import { useAppStore } from '../store';
import { useIPC } from '../hooks/useIPC';
import { getInitialSessionTitle } from '../../shared/session-title';
import { TaskComposer } from './TaskComposer';
import welcomeLogoSrc from '../assets/logo.svg';

export function WelcomeView() {
  const [prompt, setPrompt] = useState('');
  const [agentMode, setAgentMode] = useState<'chat' | 'goal'>('chat');
  const { startSession, changeWorkingDir } = useIPC();
  const workingDir = useAppStore((state) => state.workingDir);
  const isConfigured = useAppStore((state) => state.isConfigured);
  const setShowSettings = useAppStore((state) => state.setShowSettings);
  const setSettingsTab = useAppStore((state) => state.setSettingsTab);
  const setMainView = useAppStore((state) => state.setMainView);
  const setGlobalNotice = useAppStore((state) => state.setGlobalNotice);

  const selectWorkingDir = async () => {
    try {
      const result = await changeWorkingDir(undefined, workingDir || undefined);
      if (!result.success && result.error && result.error !== 'User cancelled') {
        setGlobalNotice({
          id: `notice-workdir-${Date.now()}`,
          type: 'warning',
          message: `选择工作文件夹失败：${result.error}`,
        });
      }
    } catch (error) {
      setGlobalNotice({
        id: `notice-workdir-${Date.now()}`,
        type: 'error',
        message:
          error instanceof Error ? `选择工作文件夹失败：${error.message}` : '选择工作文件夹失败',
      });
    }
  };

  return (
    <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-5 py-8 md:px-8">
      <div className="w-full max-w-[980px] space-y-6 animate-fade-in">
        <div className="space-y-3 text-center">
          <div className="flex items-center justify-center gap-4">
            <img
              src={welcomeLogoSrc}
              alt="阿拉丁智能系统"
              className="h-16 w-16 rounded-[1.35rem] border border-border-subtle bg-background/60 object-cover shadow-soft md:h-20 md:w-20"
            />
            <h1 className="text-[2.2rem] font-semibold tracking-[-0.05em] text-text-primary md:text-[2.8rem]">
              阿拉丁智能系统
            </h1>
          </div>
          <p className="heading-serif text-lg font-medium text-text-secondary md:text-xl">
            你好，我是你的专属智能助手
            <br />
            可以试着问我任何问题
          </p>
        </div>

        {!isConfigured && (
          <p className="text-center text-sm text-text-muted">
            尚未配置模型服务。
            <button
              type="button"
              onClick={() => {
                setSettingsTab('api');
                setShowSettings(true);
              }}
              className="ml-1 text-accent hover:text-accent-hover"
            >
              前往设置
            </button>
          </p>
        )}

        <button
          type="button"
          onClick={() => setMainView('specialized-apps')}
          className="group flex w-full items-center gap-4 rounded-2xl border border-border-muted bg-background/80 px-5 py-4 text-left shadow-soft transition hover:border-accent/35 hover:bg-surface-hover"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-muted text-accent">
            <BriefcaseBusiness className="h-5 w-5" />
          </span>
          <span className="min-w-0 flex-1">
            <strong className="block text-base font-semibold text-text-primary">专项应用</strong>
            <span className="block truncate text-sm text-text-muted">
              按工作场景选择一个专业能力，查看教程后开始任务
            </span>
          </span>
          <span className="hidden text-sm text-text-muted md:block">
            办公 · 财务 · 测试 · 产品 · 更多
          </span>
          <span className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-medium text-white transition group-hover:bg-accent-hover">
            进入专项应用
            <ArrowRight className="h-4 w-4" />
          </span>
        </button>

        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border-muted bg-background/70 p-1.5">
          <button
            type="button"
            onClick={() => setAgentMode('chat')}
            className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition ${
              agentMode === 'chat'
                ? 'bg-accent text-white shadow-sm'
                : 'text-text-secondary hover:bg-surface-hover'
            }`}
          >
            <MessageCircle className="h-4 w-4" />
            普通对话
          </button>
          <button
            type="button"
            onClick={() => setAgentMode('goal')}
            className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition ${
              agentMode === 'goal'
                ? 'bg-accent text-white shadow-sm'
                : 'text-text-secondary hover:bg-surface-hover'
            }`}
          >
            <Target className="h-4 w-4" />
            精准模式
          </button>
          <span className="min-w-[220px] flex-1 px-2 text-xs text-text-muted">
            {agentMode === 'goal'
              ? '真实资料、逐项核验、结果可追溯；复杂任务持续执行，简单任务直接交付。'
              : '快速回答和执行；需要时同样会自动使用现有 Skills。'}
          </span>
        </div>

        <TaskComposer
          value={prompt}
          onChange={setPrompt}
          placeholder="发消息，输入 @ 选择技能或 / 选择文件"
          submitLabel={agentMode === 'goal' ? '开始精准任务' : '开始对话'}
          workingDir={workingDir}
          onSelectWorkingDir={() => {
            void selectWorkingDir();
          }}
          onSubmit={async ({ prompt: text, contentBlocks, firstFileName }) =>
            Boolean(
              await startSession(
                getInitialSessionTitle(text, firstFileName),
                contentBlocks,
                workingDir || undefined,
                { agentMode }
              )
            )
          }
        />
      </div>
    </div>
  );
}
