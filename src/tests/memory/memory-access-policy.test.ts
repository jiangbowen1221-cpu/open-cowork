import { describe, expect, it } from 'vitest';
import type { MemoryAsset, MemoryGrant, MemoryPrincipal } from '../../shared/memory-contracts';
import { MemoryAccessPolicy } from '../../main/memory/memory-access-policy';

const baseAsset: MemoryAsset = {
  id: 'asset-1',
  externalKey: null,
  type: 'atom',
  level: 'L1',
  scope: 'private',
  ownerId: 'owner',
  workspaceKey: null,
  agentId: null,
  status: 'active',
  title: 'Policy',
  content: 'Policy content',
  summary: 'Policy',
  confidence: 1,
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
};

const owner: MemoryPrincipal = { userId: 'owner', workspaceKey: 'd:/workspace' };
const member: MemoryPrincipal = {
  userId: 'member',
  teamIds: ['team-a'],
  workspaceKey: 'd:/workspace',
};
const outsider: MemoryPrincipal = { userId: 'outsider', workspaceKey: 'd:/other' };

describe('MemoryAccessPolicy', () => {
  it('enforces private, workspace, team, restricted, and agent visibility', () => {
    const grants: MemoryGrant[] = [
      {
        id: 'grant-team',
        assetId: 'team-asset',
        subjectType: 'team',
        subjectId: 'team-a',
        permissions: ['read', 'write'],
        grantedBy: 'owner',
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'grant-restricted',
        assetId: 'restricted-asset',
        subjectType: 'user',
        subjectId: 'member',
        permissions: ['read'],
        grantedBy: 'owner',
        createdAt: 1,
        updatedAt: 1,
      },
    ];
    const policy = new MemoryAccessPolicy({
      listGrants: (assetId) => grants.filter((grant) => grant.assetId === assetId),
    });

    expect(policy.canRead({ ...baseAsset, id: 'private-asset' }, owner)).toBe(true);
    expect(policy.canRead({ ...baseAsset, id: 'private-asset' }, member)).toBe(false);
    expect(
      policy.canRead(
        { ...baseAsset, id: 'workspace-asset', scope: 'workspace', workspaceKey: 'd:/workspace' },
        member
      )
    ).toBe(true);
    expect(
      policy.canRead(
        { ...baseAsset, id: 'workspace-asset', scope: 'workspace', workspaceKey: 'd:/workspace' },
        outsider
      )
    ).toBe(false);
    expect(policy.canRead({ ...baseAsset, id: 'team-asset', scope: 'team' }, member)).toBe(true);
    expect(policy.canRead({ ...baseAsset, id: 'team-asset', scope: 'team' }, outsider)).toBe(false);
    expect(
      policy.canRead({ ...baseAsset, id: 'restricted-asset', scope: 'restricted' }, member)
    ).toBe(true);
    expect(
      policy.canWrite({ ...baseAsset, id: 'restricted-asset', scope: 'restricted' }, member)
    ).toBe(false);
    expect(
      policy.canRead(
        { ...baseAsset, id: 'agent-asset', scope: 'agent', agentId: 'agent-1' },
        { ...member, agentId: 'agent-1' }
      )
    ).toBe(true);
    expect(
      policy.canRead(
        { ...baseAsset, id: 'agent-asset', scope: 'agent', agentId: 'agent-1' },
        member
      )
    ).toBe(false);
  });

  it('allows owners to read, write, and share while grants remain permission-specific', () => {
    const grant: MemoryGrant = {
      id: 'grant-1',
      assetId: baseAsset.id,
      subjectType: 'user',
      subjectId: 'member',
      permissions: ['read', 'write'],
      grantedBy: 'owner',
      createdAt: 1,
      updatedAt: 1,
    };
    const policy = new MemoryAccessPolicy({ listGrants: () => [grant] });

    expect(policy.canRead(baseAsset, owner)).toBe(true);
    expect(policy.canWrite(baseAsset, owner)).toBe(true);
    expect(policy.canShare(baseAsset, owner)).toBe(true);
    expect(policy.canRead(baseAsset, member)).toBe(true);
    expect(policy.canWrite(baseAsset, member)).toBe(true);
    expect(policy.canShare(baseAsset, member)).toBe(false);
    expect(policy.canRead(baseAsset, { userId: 'admin', roles: ['admin'] })).toBe(true);
  });
});
