import { describe, expect, it } from 'vitest';

import { chooseAgentEngine } from '../src/main/engine/agent-engine-router';

describe('agent engine router', () => {
  it('keeps all task kinds on the pi engine by default', () => {
    expect(chooseAgentEngine({ taskKind: 'general' })).toBe('pi');
    expect(chooseAgentEngine({ taskKind: 'cad' })).toBe('pi');
    expect(chooseAgentEngine({ taskKind: 'code' })).toBe('pi');
  });

  it('only routes to an alternate engine when an enabled hint matches the task kind', () => {
    expect(
      chooseAgentEngine({
        taskKind: 'code',
        engineHints: [{ taskKind: 'code', preferredEngine: 'opencode', enabled: false }],
      })
    ).toBe('pi');

    expect(
      chooseAgentEngine({
        taskKind: 'code',
        engineHints: [{ taskKind: 'code', preferredEngine: 'opencode', enabled: true }],
      })
    ).toBe('opencode');
  });
});
