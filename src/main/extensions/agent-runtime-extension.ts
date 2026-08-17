import type { ToolDefinition } from '@mariozechner/pi-coding-agent';
import type { TSchema } from '@sinclair/typebox';
import type { MemoryCitation, Message, Session, TaskKind, TraceStep } from '../../renderer/types';

export type AgentRuntimeCustomTool = ToolDefinition<TSchema, unknown>;

export interface BeforeSessionRunContext {
  session: Session;
  prompt: string;
  existingMessages: Message[];
  isColdStart: boolean;
  emitTraceStep?: (step: TraceStep) => void;
}

export interface BeforeSessionRunResult {
  promptPrefix?: string;
  memoryCitations?: MemoryCitation[];
  customTools?: AgentRuntimeCustomTool[];
  systemPromptSections?: string[];
  providerPatches?: RuntimeProviderPatch[];
  engineHints?: RuntimeEngineHint[];
}

export interface RuntimeProviderPatch {
  id: string;
  provider: string;
  protocol?: string;
  baseUrlNormalizer?: 'openai-compatible';
}

export interface RuntimeEngineHint {
  taskKind: TaskKind;
  preferredEngine: 'pi' | 'opencode' | 'openwork' | 'harness';
  enabled: boolean;
}

export interface AfterSessionRunContext {
  session: Session;
  prompt: string;
  messages: Message[];
  outcome?: 'success' | 'failure' | 'partial';
  error?: string;
}

export interface SessionDeletedContext {
  sessionId: string;
  session?: Session | null;
}

export interface AgentRuntimeExtension {
  name: string;
  engineHints?: RuntimeEngineHint[];
  beforeSessionRun?(context: BeforeSessionRunContext): Promise<BeforeSessionRunResult | void>;
  afterSessionRun?(context: AfterSessionRunContext): Promise<void>;
  onSessionDeleted?(context: SessionDeletedContext): Promise<void>;
}
