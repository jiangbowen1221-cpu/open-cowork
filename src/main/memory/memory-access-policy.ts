import type {
  MemoryAsset,
  MemoryGrant,
  MemoryGrantPermission,
  MemoryPrincipal,
} from '../../shared/memory-contracts';

export interface MemoryGrantReader {
  listGrants(assetId: string): MemoryGrant[];
}

function normalizeWorkspace(value?: string | null): string | null {
  const normalized = value?.trim().replace(/\\/g, '/').replace(/\/$/, '').toLowerCase();
  return normalized || null;
}

export class MemoryAccessPolicy {
  constructor(private readonly grants: MemoryGrantReader) {}

  canRead(asset: MemoryAsset, principal: MemoryPrincipal): boolean {
    if (this.isAdmin(principal) || this.isOwner(asset, principal)) return true;
    const explicitlyAllowed = this.hasPermission(asset.id, principal, 'read');
    if (asset.sensitivity === 'restricted') return explicitlyAllowed;
    if (explicitlyAllowed) return true;

    switch (asset.scope) {
      case 'workspace':
        return (
          normalizeWorkspace(asset.workspaceKey) !== null &&
          normalizeWorkspace(asset.workspaceKey) === normalizeWorkspace(principal.workspaceKey)
        );
      case 'agent':
        return Boolean(asset.agentId && principal.agentId === asset.agentId);
      case 'private':
      case 'team':
      case 'restricted':
      default:
        return false;
    }
  }

  canWrite(asset: MemoryAsset, principal: MemoryPrincipal): boolean {
    if (this.isAdmin(principal) || this.isOwner(asset, principal)) return true;
    if (principal.roles?.includes('viewer')) return false;
    if (this.hasPermission(asset.id, principal, 'write')) return true;
    if (asset.sensitivity === 'restricted') return false;
    if (asset.scope === 'workspace') {
      return (
        normalizeWorkspace(asset.workspaceKey) !== null &&
        normalizeWorkspace(asset.workspaceKey) === normalizeWorkspace(principal.workspaceKey)
      );
    }
    if (asset.scope === 'agent') {
      return Boolean(asset.agentId && principal.agentId === asset.agentId);
    }
    return false;
  }

  canShare(asset: MemoryAsset, principal: MemoryPrincipal): boolean {
    return (
      this.isAdmin(principal) ||
      this.isOwner(asset, principal) ||
      this.hasPermission(asset.id, principal, 'share')
    );
  }

  assertRead(asset: MemoryAsset, principal: MemoryPrincipal): void {
    if (!this.canRead(asset, principal)) throw new Error('Memory access denied: read');
  }

  assertWrite(asset: MemoryAsset, principal: MemoryPrincipal): void {
    if (!this.canWrite(asset, principal)) throw new Error('Memory access denied: write');
  }

  assertShare(asset: MemoryAsset, principal: MemoryPrincipal): void {
    if (!this.canShare(asset, principal)) throw new Error('Memory access denied: share');
  }

  private isAdmin(principal: MemoryPrincipal): boolean {
    return principal.roles?.includes('admin') === true;
  }

  private isOwner(asset: MemoryAsset, principal: MemoryPrincipal): boolean {
    return asset.ownerId === principal.userId;
  }

  private hasPermission(
    assetId: string,
    principal: MemoryPrincipal,
    permission: MemoryGrantPermission
  ): boolean {
    return this.grants.listGrants(assetId).some((grant) => {
      const permissionMatches =
        grant.permissions.includes(permission) ||
        (permission === 'read' &&
          (grant.permissions.includes('write') || grant.permissions.includes('share')));
      if (!permissionMatches) return false;
      if (grant.subjectType === 'user') return grant.subjectId === principal.userId;
      if (grant.subjectType === 'agent') return grant.subjectId === principal.agentId;
      return principal.teamIds?.includes(grant.subjectId) === true;
    });
  }
}
