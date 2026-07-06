import type { Message, Session, TraceStep } from '../../renderer/types';
import type { AgentRunRow } from './run-store';

export interface RunSnapshotReadModel {
  session: Session;
  run: AgentRunRow;
  messages: Message[];
  traceSteps: TraceStep[];
  capturedAt: number;
}

export function buildRunSnapshot(input: {
  session: Session;
  run: AgentRunRow;
  messages: Message[];
  traceSteps: TraceStep[];
  now?: number;
}): RunSnapshotReadModel {
  return {
    session: input.session,
    run: input.run,
    messages: input.messages,
    traceSteps: input.traceSteps,
    capturedAt: input.now ?? Date.now(),
  };
}
