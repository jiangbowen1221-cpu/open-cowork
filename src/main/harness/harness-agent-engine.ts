import type { ChildProcess } from 'node:child_process';
import { v4 as uuidv4 } from 'uuid';
import type { Message, ServerEvent, Session, TraceStep } from '../../renderer/types';
import type { AppConfig } from '../config/config-store';
import type { AgentEngine } from '../engine/agent-engine';
import type { AgentRuntimeExtensionManager } from '../extensions/agent-runtime-extension-manager';
import {
  resolveHarnessPermissionMode,
  resolveHarnessRuntime,
  validateHarnessWorkingDirectory,
} from './harness-runtime';
import { redactHarnessDiagnostic } from './harness-diagnostics';
import { runHarnessHeadlessTask } from './harness-headless';

const MAX_HISTORY_CHARS = 32_000;

interface HarnessAgentEngineDependencies {
  sendToRenderer: (event: ServerEvent) => void;
  saveMessage: (message: Message) => void;
  extensionManager?: AgentRuntimeExtensionManager;
  getConfig: () => AppConfig;
  getPermissionMode: () => 'guided' | 'full_access';
}

export { redactHarnessDiagnostic } from './harness-diagnostics';

function textFromMessage(message: Message): string {
  return message.content
    .flatMap((block) => {
      if (block.type === 'text') return [block.text];
      if (block.type === 'tool_result') return [`工具结果：${block.content}`];
      if (block.type === 'file_attachment') return [`附件：${block.relativePath}`];
      return [];
    })
    .join('\n')
    .trim();
}

function buildHistory(existingMessages: Message[]): string {
  const conversation = existingMessages.filter(
    (message) => message.role === 'user' || message.role === 'assistant'
  );
  const withoutCurrentUser =
    conversation.at(-1)?.role === 'user' ? conversation.slice(0, -1) : conversation;
  const lines = withoutCurrentUser
    .slice(-16)
    .map((message) => {
      const text = textFromMessage(message);
      if (!text) return '';
      return `${message.role === 'user' ? '用户' : '助手'}：${text}`;
    })
    .filter(Boolean);
  return lines.join('\n\n').slice(-MAX_HISTORY_CHARS);
}

export function buildHarnessContextPrompt(input: {
  prompt: string;
  existingMessages: Message[];
  promptPrefix?: string;
  systemPromptSections?: string[];
}): string {
  const history = buildHistory(input.existingMessages);
  return [
    '<open_cowork_harness_contract>\nDeepSeek-Harness is the only business reasoning engine. MCP tools provide deterministic actions and data only. Use mcp__open_cowork__memory_search and mcp__open_cowork__memory_read when prior context is relevant. For visual work, call raw screenshot tools such as mcp__open_cowork__GUI_Operate__screenshot_for_display and interpret the returned image inside Harness; do not delegate visual reasoning to a second model.\n</open_cowork_harness_contract>',
    input.systemPromptSections?.length
      ? `<open_cowork_agent_profile>\n${input.systemPromptSections.join('\n\n')}\n</open_cowork_agent_profile>`
      : '',
    input.promptPrefix?.trim() || '',
    history
      ? `<recent_open_cowork_conversation>\n${history}\n</recent_open_cowork_conversation>`
      : '',
    '<current_task>',
    input.prompt,
    '</current_task>',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export class HarnessAgentEngine implements AgentEngine {
  readonly name = 'harness' as const;
  private readonly activeChildren = new Map<string, ChildProcess>();
  private readonly cancelledSessions = new Set<string>();

  constructor(private readonly deps: HarnessAgentEngineDependencies) {}

  async run(session: Session, prompt: string, existingMessages: Message[]): Promise<void> {
    const config = this.deps.getConfig();
    const runtime = resolveHarnessRuntime(config.harnessRuntime);
    const cwd = validateHarnessWorkingDirectory(session.cwd || runtime.repoPath);
    const permissionMode = resolveHarnessPermissionMode(
      config.harnessRuntime.permissionMode,
      this.deps.getPermissionMode()
    );
    const traceId = uuidv4();
    const startedAt = Date.now();
    this.sendTrace(session.id, {
      id: traceId,
      type: 'tool_call',
      status: 'running',
      title: 'DeepSeek-Harness 正在执行',
      content: `工作目录：${cwd}\n权限：${permissionMode}`,
      toolName: 'deepseek_harness',
      toolInput: { cwd, permissionMode, profile: 'headless' },
      timestamp: startedAt,
    });

    try {
      const extensionResult = this.deps.extensionManager
        ? await this.deps.extensionManager.beforeSessionRun({
            session,
            prompt,
            existingMessages,
            isColdStart: true,
            emitTraceStep: (step) => this.sendTrace(session.id, step),
          })
        : {};
      const contextualPrompt = buildHarnessContextPrompt({
        prompt,
        existingMessages,
        promptPrefix: extensionResult.promptPrefix,
        systemPromptSections: extensionResult.systemPromptSections,
      });

      const output = await runHarnessHeadlessTask({
        config,
        cwd,
        prompt: contextualPrompt,
        permissionMode,
        timeoutMs: config.harnessRuntime.timeoutMs,
        customTools: extensionResult.customTools,
        onChild: (child) => {
          if (child) this.activeChildren.set(session.id, child);
          else this.activeChildren.delete(session.id);
        },
      });
      if (this.cancelledSessions.delete(session.id)) {
        this.sendTraceUpdate(session.id, traceId, {
          status: 'error',
          title: 'DeepSeek-Harness 已停止',
          content: '任务已由用户停止。',
          isError: true,
          duration: Date.now() - startedAt,
        });
        return;
      }
      const content = output.trim();
      if (!content) {
        throw new Error('DeepSeek-Harness 已退出，但没有返回最终答案。');
      }
      const messageContent: Message['content'] = [{ type: 'text', text: content }];
      if (extensionResult.memoryCitations?.length) {
        messageContent.push({
          type: 'memory_citation',
          citations: extensionResult.memoryCitations,
        });
      }
      const message: Message = {
        id: uuidv4(),
        sessionId: session.id,
        role: 'assistant',
        content: messageContent,
        timestamp: Date.now(),
        api: 'deepseek-harness',
        provider: 'deepseek-harness',
        executionTimeMs: Date.now() - startedAt,
      };
      this.deps.saveMessage(message);
      this.deps.sendToRenderer({
        type: 'stream.message',
        payload: { sessionId: session.id, message },
      });
      this.sendTraceUpdate(session.id, traceId, {
        status: 'completed',
        title: 'DeepSeek-Harness 执行完成',
        content: '最终答案已返回，并进入 open-cowork 会话与记忆沉淀流程。',
        toolOutput: content.slice(-4_000),
        duration: Date.now() - startedAt,
      });
    } catch (error) {
      if (this.cancelledSessions.delete(session.id)) {
        return;
      }
      const message = redactHarnessDiagnostic(
        error instanceof Error ? error.message : String(error)
      );
      this.sendTraceUpdate(session.id, traceId, {
        status: 'error',
        title: 'DeepSeek-Harness 执行失败',
        content: message,
        isError: true,
        duration: Date.now() - startedAt,
      });
      throw new Error(message);
    }
  }

  cancel(sessionId: string): void {
    const child = this.activeChildren.get(sessionId);
    if (!child) return;
    this.cancelledSessions.add(sessionId);
    child.kill('SIGTERM');
    const forceTimer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    }, 5_000);
    forceTimer.unref();
  }

  private sendTrace(sessionId: string, step: TraceStep): void {
    this.deps.sendToRenderer({ type: 'trace.step', payload: { sessionId, step } });
  }

  private sendTraceUpdate(sessionId: string, stepId: string, updates: Partial<TraceStep>): void {
    this.deps.sendToRenderer({ type: 'trace.update', payload: { sessionId, stepId, updates } });
  }
}
