import { describe, expect, it, vi } from 'vitest';
import { AgentProfileExtension } from '../../main/memory/agent-profile-extension';
import type { Session } from '../../renderer/types';

const session: Session = {
  id: 'session-1',
  title: 'Delivery',
  status: 'idle',
  cwd: 'd:/customer',
  mountedPaths: [],
  allowedTools: [],
  memoryEnabled: true,
  createdAt: 1,
  updatedAt: 1,
};

describe('AgentProfileExtension', () => {
  it('injects the resolved layered Agent.md as one system section', async () => {
    const buildRuntimeAgentMd = vi
      .fn()
      .mockReturnValue('# Agent: Delivery\n## Protected Constitution');
    const extension = new AgentProfileExtension({ buildRuntimeAgentMd });

    const result = await extension.beforeSessionRun({
      session,
      prompt: 'Ship it',
      existingMessages: [],
      isColdStart: true,
    });

    expect(buildRuntimeAgentMd).toHaveBeenCalledWith({
      workspaceKey: 'd:/customer',
      agentId: null,
    });
    expect(result).toEqual({
      systemPromptSections: ['# Agent: Delivery\n## Protected Constitution'],
    });
  });

  it('does not add an empty profile section', async () => {
    const extension = new AgentProfileExtension({ buildRuntimeAgentMd: () => '' });
    expect(
      await extension.beforeSessionRun({
        session,
        prompt: '',
        existingMessages: [],
        isColdStart: true,
      })
    ).toBeUndefined();
  });
});
