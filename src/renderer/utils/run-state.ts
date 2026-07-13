import type { AgentRun } from '../types';

/**
 * Merge persisted hydration and live IPC updates without allowing a late
 * event from an older attempt to roll the UI backwards.
 */
export function mergeAgentRun(
  current: AgentRun | null,
  incoming: AgentRun | null
): AgentRun | null {
  if (!incoming) return current;
  if (!current) return incoming;
  if (current.sessionId !== incoming.sessionId) return current;

  if (current.id === incoming.id) {
    return incoming.updatedAt > current.updatedAt ? incoming : current;
  }

  const incomingAttempt = incoming.attemptNumber || 1;
  const currentAttempt = current.attemptNumber || 1;
  const isLinkedChild = incoming.parentRunId === current.id;
  const isLateParent = current.parentRunId === incoming.id;
  if (isLinkedChild) return incoming;
  if (isLateParent) return current;

  if (incomingAttempt !== currentAttempt) {
    return incomingAttempt > currentAttempt && incoming.startedAt >= current.startedAt
      ? incoming
      : current;
  }

  return incoming.startedAt > current.startedAt ? incoming : current;
}
