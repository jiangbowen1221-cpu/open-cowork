import { describe, expect, it } from 'vitest';
import type { AgentRun } from '../src/renderer/types';
import { mergeAgentRun } from '../src/renderer/utils/run-state';

function run(overrides: Partial<AgentRun> = {}): AgentRun {
  return {
    id: 'run-1',
    sessionId: 'session-1',
    status: 'running',
    phase: 'reasoning',
    promptPreview: 'test',
    workflowAttempt: 0,
    attemptNumber: 1,
    retryable: false,
    startedAt: 100,
    updatedAt: 200,
    ...overrides,
  };
}

describe('mergeAgentRun', () => {
  it('ignores duplicate and out-of-order updates for the same run', () => {
    const current = run();
    expect(mergeAgentRun(current, run())).toBe(current);
    expect(mergeAgentRun(current, run({ updatedAt: 199, phase: 'queued' }))).toBe(current);
  });

  it('allows persisted hydration to be replaced by a newer live update', () => {
    const persisted = run({ updatedAt: 200, phase: 'reasoning' });
    const live = run({ updatedAt: 220, phase: 'tool:websearch' });
    expect(mergeAgentRun(persisted, live)).toBe(live);
  });

  it('accepts a linked recovery attempt and rejects a late parent event', () => {
    const parent = run({ id: 'parent', status: 'interrupted', updatedAt: 300 });
    const child = run({
      id: 'child',
      parentRunId: 'parent',
      attemptNumber: 2,
      startedAt: 310,
      updatedAt: 320,
    });
    expect(mergeAgentRun(parent, child)).toBe(child);
    expect(mergeAgentRun(child, run({ id: 'parent', updatedAt: 330 }))).toBe(child);
  });

  it('accepts a genuinely newer independent run for the same session', () => {
    const current = run({ id: 'old', startedAt: 100, updatedAt: 250 });
    const incoming = run({ id: 'new', startedAt: 300, updatedAt: 300 });
    expect(mergeAgentRun(current, incoming)).toBe(incoming);
  });
});
