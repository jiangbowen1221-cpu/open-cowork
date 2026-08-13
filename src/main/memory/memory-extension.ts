import type {
  AgentRuntimeExtension,
  BeforeSessionRunResult,
} from '../extensions/agent-runtime-extension';
import type { MemoryService } from './memory-service';
import { v4 as uuidv4 } from 'uuid';

export class MemoryExtension implements AgentRuntimeExtension {
  readonly name = 'memory';

  constructor(private readonly memoryService: MemoryService) {}

  async beforeSessionRun({
    session,
    prompt,
    emitTraceStep,
  }: Parameters<
    NonNullable<AgentRuntimeExtension['beforeSessionRun']>
  >[0]): Promise<BeforeSessionRunResult | void> {
    if (!this.memoryService.isEnabled() || !session.memoryEnabled) {
      return;
    }

    const { promptPrefix, citations } = await this.memoryService.buildPromptContext(
      session,
      prompt
    );
    emitTraceStep?.({
      id: uuidv4(),
      type: 'text',
      status: 'completed',
      title: promptPrefix.trim()
        ? '调用长期记忆：已找到可用上下文'
        : '调用长期记忆：未找到相关记忆',
      content: this.describeRetrieval(promptPrefix),
      toolInput: {
        kind: 'memory_retrieval',
        citationCount: citations.length,
      },
      timestamp: Date.now(),
    });

    return {
      promptPrefix,
      memoryCitations: citations,
    };
  }

  private describeRetrieval(promptPrefix: string): string {
    if (!promptPrefix.trim()) {
      return '已检查长期记忆，但本次问题没有匹配到可注入的核心记忆或经验记忆。';
    }

    const sources: string[] = [];
    if (promptPrefix.includes('<core_memory>')) {
      sources.push('核心记忆');
    }
    if (promptPrefix.includes('<experience_memory>')) {
      sources.push('经验记忆');
    }
    if (promptPrefix.includes('<governed_memory_assets>')) {
      sources.push('治理记忆资产');
    }

    const sourceLabel = sources.length ? sources.join('、') : '长期记忆';
    return `已检索${sourceLabel}，并已注入模型上下文。本次回答会在相关时参考这些记忆。`;
  }

  async afterSessionRun({
    session,
    prompt,
    messages,
    outcome,
  }: Parameters<NonNullable<AgentRuntimeExtension['afterSessionRun']>>[0]): Promise<void> {
    if (!this.memoryService.isEnabled() || !session.memoryEnabled || outcome === 'failure') {
      return;
    }
    await this.memoryService.enqueueIngestion({
      session,
      prompt,
      messages,
    });
  }

  async onSessionDeleted({
    sessionId,
  }: Parameters<NonNullable<AgentRuntimeExtension['onSessionDeleted']>>[0]): Promise<void> {
    await this.memoryService.deleteSession(sessionId);
  }
}
