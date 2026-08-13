import { describe, expect, it, vi } from 'vitest';
import type { MemoryAsset } from '../../shared/memory-contracts';
import { createMemoryDreamProposalGenerator } from '../../main/memory/memory-dream-proposal-generator';

function asset(overrides: Partial<MemoryAsset>): MemoryAsset {
  return {
    id: 'asset-1',
    externalKey: null,
    type: 'atom',
    level: 'L1',
    scope: 'private',
    ownerId: 'local-user',
    workspaceKey: null,
    agentId: null,
    status: 'active',
    title: 'Memory',
    content: 'Memory content',
    summary: 'Memory summary',
    confidence: 0.8,
    sensitivity: 'internal',
    validFrom: null,
    validTo: null,
    sourceRefs: [],
    tags: [],
    metadata: {},
    currentVersion: 1,
    contentHash: 'hash',
    locked: false,
    createdAt: 1,
    updatedAt: 1,
    lastUsedAt: null,
    forgottenAt: null,
    supersededBy: null,
    ...overrides,
  };
}

describe('createMemoryDreamProposalGenerator', () => {
  it('does not call a model when no Agent or Skill improvement signals exist', async () => {
    const complete = vi.fn();
    const generator = createMemoryDreamProposalGenerator({ complete, embed: vi.fn() });

    await expect(generator({ assets: [asset({})], workspaceKey: null, now: 100 })).resolves.toEqual(
      []
    );
    expect(complete).not.toHaveBeenCalled();
  });

  it('only sends eligible non-sensitive signals and parses fenced proposal JSON', async () => {
    const complete = vi.fn().mockResolvedValue({
      text: '```json\n[{"kind":"skill_update","title":"Improve delivery","content":"Add an offline smoke test.","reason":"Two failures","confidence":0.86,"sourceAssetIds":["failure-1","failure-2"],"metadata":{"skillId":"global-delivery"}}]\n```',
    });
    const generator = createMemoryDreamProposalGenerator({ complete, embed: vi.fn() });
    const result = await generator({
      assets: [
        asset({
          id: 'failure-1',
          title: 'delivery failure',
          content: 'Offline verification was missed.',
          tags: ['skill-observation', 'global-delivery', 'failure'],
          metadata: { skillId: 'global-delivery', outcome: 'failure' },
        }),
        asset({
          id: 'failure-2',
          title: 'delivery partial',
          content: 'Package validation was incomplete.',
          tags: ['skill-observation', 'global-delivery', 'partial'],
          metadata: { skillId: 'global-delivery', outcome: 'partial' },
        }),
        asset({
          id: 'agent-pattern',
          type: 'persona',
          level: 'L3',
          agentId: 'agent-1',
          content: 'Lead with a verdict and evidence.',
        }),
        asset({
          id: 'secret',
          type: 'persona',
          level: 'L3',
          sensitivity: 'restricted',
          content: 'Never send this secret.',
        }),
      ],
      workspaceKey: null,
      now: 100,
    });

    expect(result).toEqual([
      expect.objectContaining({ kind: 'skill_update', metadata: { skillId: 'global-delivery' } }),
    ]);
    const request = complete.mock.calls[0][0];
    expect(request.userPrompt).toContain('Offline verification was missed.');
    expect(request.userPrompt).toContain('Lead with a verdict and evidence.');
    expect(request.userPrompt).not.toContain('Never send this secret.');
    expect(request.systemPrompt).toContain('never modify protected constitutions');
  });

  it('degrades to no generated proposals when the model response is invalid', async () => {
    const complete = vi.fn().mockResolvedValue({ text: 'not json' });
    const generator = createMemoryDreamProposalGenerator({ complete, embed: vi.fn() });
    const result = await generator({
      assets: [
        asset({
          id: 'agent-pattern',
          type: 'persona',
          level: 'L3',
          agentId: 'agent-1',
        }),
      ],
      workspaceKey: null,
      now: 100,
    });
    expect(result).toEqual([]);
  });
});
