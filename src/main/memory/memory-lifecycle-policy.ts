import type {
  MemoryAsset,
  MemoryDreamCandidate,
  MemoryDreamCandidateKind,
  MemoryDreamRisk,
} from '../../shared/memory-contracts';

const PROTECTED_KINDS = new Set<MemoryDreamCandidateKind>(['agent_update', 'skill_update']);

export class MemoryLifecyclePolicy {
  isExpired(asset: MemoryAsset, now: number): boolean {
    return (
      asset.status === 'active' &&
      asset.validTo !== null &&
      asset.validTo !== undefined &&
      asset.validTo <= now
    );
  }

  isProtectedAsset(asset: MemoryAsset): boolean {
    return (
      asset.locked ||
      asset.sensitivity === 'restricted' ||
      asset.type === 'agent_profile' ||
      asset.type === 'skill_version'
    );
  }

  requiresReview(kind: MemoryDreamCandidateKind, proposedLevel?: string | null): boolean {
    if (PROTECTED_KINDS.has(kind)) return true;
    if (kind === 'merge' || kind === 'conflict') return true;
    if (kind === 'promote' && proposedLevel !== 'L1') return true;
    return false;
  }

  riskFor(kind: MemoryDreamCandidateKind, proposedLevel?: string | null): MemoryDreamRisk {
    if (PROTECTED_KINDS.has(kind) || kind === 'conflict') return 'high';
    if (kind === 'merge' || (kind === 'promote' && proposedLevel !== 'L1')) return 'medium';
    return 'low';
  }

  canAutoApply(candidate: MemoryDreamCandidate): boolean {
    return (
      !candidate.requiresReview &&
      candidate.risk === 'low' &&
      candidate.kind === 'derive' &&
      candidate.proposedLevel === 'L1'
    );
  }
}
