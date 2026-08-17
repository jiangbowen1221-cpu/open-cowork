import type { Message, Session } from '../../renderer/types';

export type AgentEngineName = 'pi' | 'opencode' | 'openwork' | 'harness';

export interface AgentEngine {
  name: AgentEngineName;
  run(session: Session, prompt: string, existingMessages: Message[]): Promise<void>;
  cancel(sessionId: string): void;
  clearSdkSession?(sessionId: string): void;
  clearAllSdkSessions?(): void;
}

export type AgentEngineRunner = Omit<AgentEngine, 'name'>;

export class RunnerAgentEngine implements AgentEngine {
  constructor(
    public readonly name: AgentEngineName,
    private readonly runner: AgentEngineRunner
  ) {}

  run(session: Session, prompt: string, existingMessages: Message[]): Promise<void> {
    return this.runner.run(session, prompt, existingMessages);
  }

  cancel(sessionId: string): void {
    this.runner.cancel(sessionId);
  }

  clearSdkSession(sessionId: string): void {
    this.runner.clearSdkSession?.(sessionId);
  }

  clearAllSdkSessions(): void {
    this.runner.clearAllSdkSessions?.();
  }
}
