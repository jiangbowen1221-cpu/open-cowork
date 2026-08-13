import { createHash } from 'node:crypto';
import type {
  MemoryAsset,
  MemoryAssetLevel,
  MemoryAssetScope,
  MemoryAssetType,
  MemoryDreamCandidate,
  MemoryDreamCandidateKind,
  MemoryDreamCandidateQuery,
  MemoryDreamReviewInput,
  MemoryDreamRun,
  MemoryDreamRunInput,
  MemoryDreamStats,
} from '../../shared/memory-contracts';
import { MemoryAssetStore } from './memory-asset-store';
import { MemoryDreamStore, type DreamCandidateCreateInput } from './memory-dream-store';
import { MemoryLifecyclePolicy } from './memory-lifecycle-policy';

export interface MemoryDreamProposalContext {
  assets: MemoryAsset[];
  workspaceKey: string | null;
  now: number;
}

export type MemoryDreamProposalGenerator = (
  context: MemoryDreamProposalContext
) => Promise<unknown>;

export interface MemoryDreamServiceOptions {
  now?: () => number;
  proposalGenerator?: MemoryDreamProposalGenerator;
  policy?: MemoryLifecyclePolicy;
}

const EMPTY_STATS = (): MemoryDreamStats => ({
  scanned: 0,
  expired: 0,
  protectedSkipped: 0,
  candidatesCreated: 0,
  candidatesReused: 0,
  autoApplied: 0,
});

const ALLOWED_KINDS = new Set<MemoryDreamCandidateKind>([
  'derive',
  'promote',
  'merge',
  'conflict',
  'agent_update',
  'skill_update',
]);
const LEVELS = new Set<MemoryAssetLevel>(['L0', 'L1', 'L2', 'L3']);
const TYPES = new Set<MemoryAssetType>([
  'raw_session',
  'atom',
  'scenario',
  'persona',
  'agent_profile',
  'skill_candidate',
  'skill_version',
  'knowledge_link',
]);
const SCOPES = new Set<MemoryAssetScope>(['private', 'workspace', 'team', 'restricted', 'agent']);

function normalizeContent(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function fingerprint(parts: Array<string | number | null | undefined>): string {
  return createHash('sha256')
    .update(parts.map((part) => String(part ?? '')).join('\u001f'), 'utf8')
    .digest('hex');
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export class MemoryDreamService {
  private readonly now: () => number;
  private readonly proposalGenerator?: MemoryDreamProposalGenerator;
  private readonly policy: MemoryLifecyclePolicy;

  constructor(
    private readonly assets: MemoryAssetStore,
    private readonly dreams: MemoryDreamStore,
    options: MemoryDreamServiceOptions = {}
  ) {
    this.now = options.now || Date.now;
    this.proposalGenerator = options.proposalGenerator;
    this.policy = options.policy || new MemoryLifecyclePolicy();
  }

  async runDream(input: MemoryDreamRunInput): Promise<MemoryDreamRun> {
    const now = this.now();
    const workspaceKey = input.workspaceKey ?? null;
    const run = this.dreams.startRun(input.trigger, workspaceKey, now);
    const stats = EMPTY_STATS();

    try {
      const initialAssets = this.listAllActive(workspaceKey);
      stats.scanned = initialAssets.length;

      const generated = this.proposalGenerator
        ? this.parseGeneratedProposals(
            await this.proposalGenerator({ assets: initialAssets, workspaceKey, now })
          )
        : [];

      for (const asset of initialAssets) {
        if (!this.policy.isExpired(asset, now)) continue;
        if (this.policy.isProtectedAsset(asset)) {
          stats.protectedSkipped += 1;
          continue;
        }
        this.assets.expire(asset.id, 'auto-dream', 'Memory validity period ended');
        stats.expired += 1;
      }

      for (const proposal of generated) {
        this.persistCandidate(run.id, proposal, stats, now);
      }

      const liveAfterExpiry = this.listAllActive(workspaceKey);
      const derivations = this.detectL0Derivations(liveAfterExpiry);
      for (const proposal of derivations) {
        const candidate = this.persistCandidate(run.id, proposal, stats, now);
        if (
          input.autoApplyLowRisk === true &&
          candidate.status === 'pending' &&
          this.policy.canAutoApply(candidate)
        ) {
          this.applyCreateCandidate(candidate, 'auto-dream');
          stats.autoApplied += 1;
        }
      }

      const liveAfterDerivation = this.listAllActive(workspaceKey);
      const proposals = [
        ...this.detectDuplicates(liveAfterDerivation),
        ...this.detectConflicts(liveAfterDerivation),
        ...this.detectPromotions(liveAfterDerivation, 'L1', 'L2'),
        ...this.detectPromotions(liveAfterDerivation, 'L2', 'L3'),
      ];
      for (const proposal of proposals) {
        this.persistCandidate(run.id, proposal, stats, now);
      }

      return this.dreams.completeRun(run.id, stats, this.now());
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return this.dreams.failRun(run.id, message, stats, this.now());
    }
  }

  listDreamCandidates(query: MemoryDreamCandidateQuery = {}): MemoryDreamCandidate[] {
    return this.dreams.listCandidates(query);
  }

  listDreamRuns(limit = 50): MemoryDreamRun[] {
    return this.dreams.listRuns(limit);
  }

  reviewDreamCandidate(candidateId: string, input: MemoryDreamReviewInput): MemoryDreamCandidate {
    const candidate = this.dreams.getCandidate(candidateId);
    if (!candidate) throw new Error(`Memory dream candidate not found: ${candidateId}`);
    if (candidate.status === 'applied' || candidate.status === 'rejected') {
      throw new Error(`Memory dream candidate is already ${candidate.status}`);
    }
    if (input.decision === 'reject') {
      return this.dreams.setCandidateReview(candidateId, {
        status: 'rejected',
        actor: input.actor,
        note: input.note,
        now: this.now(),
      });
    }

    if (candidate.kind === 'derive' || candidate.kind === 'promote') {
      return this.applyCreateCandidate(candidate, input.actor, input.note);
    }
    if (candidate.kind === 'merge') {
      return this.applyConsolidation(candidate, input, false);
    }
    if (candidate.kind === 'conflict' && input.resolutionContent?.trim()) {
      return this.applyConsolidation(candidate, input, true);
    }

    // Agent and Skill evolution have their own protected publishing pipelines.
    // Approval here deliberately produces a reviewed draft, never a runtime mutation.
    return this.dreams.setCandidateReview(candidateId, {
      status: 'approved',
      actor: input.actor,
      note: input.note,
      now: this.now(),
    });
  }

  private listAllActive(workspaceKey: string | null): MemoryAsset[] {
    const collected: MemoryAsset[] = [];
    let offset = 0;
    let page: MemoryAsset[];
    do {
      page = this.assets.list({
        statuses: ['active'],
        workspaceKey: workspaceKey === null ? undefined : workspaceKey,
        limit: 500,
        offset,
      });
      collected.push(...page);
      offset += page.length;
    } while (page.length === 500);
    return collected;
  }

  private persistCandidate(
    runId: string,
    proposal: DreamCandidateCreateInput,
    stats: MemoryDreamStats,
    now: number
  ): MemoryDreamCandidate {
    const result = this.dreams.upsertCandidate(runId, proposal, now);
    if (result.created) stats.candidatesCreated += 1;
    else stats.candidatesReused += 1;
    return result.candidate;
  }

  private detectL0Derivations(assets: MemoryAsset[]): DreamCandidateCreateInput[] {
    const derivedSourceIds = new Set(
      assets.flatMap((asset) =>
        asset.sourceRefs.filter((source) => source.kind === 'memory').map((source) => source.id)
      )
    );
    return assets
      .filter((asset) => asset.level === 'L0' && !derivedSourceIds.has(asset.id))
      .map((asset) => ({
        fingerprint: fingerprint(['derive', 'L1', asset.id, asset.contentHash]),
        kind: 'derive' as const,
        risk: this.policy.riskFor('derive', 'L1'),
        requiresReview: this.policy.requiresReview('derive', 'L1'),
        title: `记忆原子：${asset.title}`,
        content: asset.content,
        reason: '从原始会话提炼为可检索的事实原子',
        confidence: Math.min(asset.confidence, 0.78),
        sourceAssetIds: [asset.id],
        proposedType: 'atom' as const,
        proposedLevel: 'L1' as const,
        proposedScope: asset.scope,
        workspaceKey: asset.workspaceKey,
        agentId: asset.agentId,
        metadata: { tags: asset.tags, pipeline: 'L0-L1' },
      }));
  }

  private detectDuplicates(assets: MemoryAsset[]): DreamCandidateCreateInput[] {
    const groups = new Map<string, MemoryAsset[]>();
    for (const asset of assets) {
      const normalized = normalizeContent(asset.content);
      if (!normalized) continue;
      const key = [
        asset.level,
        asset.type,
        asset.scope,
        asset.workspaceKey || '',
        asset.agentId || '',
        normalized,
      ].join('\u001f');
      groups.set(key, [...(groups.get(key) || []), asset]);
    }
    return [...groups.values()]
      .filter((group) => group.length > 1)
      .map((group) => {
        const sourceAssetIds = group.map((asset) => asset.id).sort();
        const target = [...group].sort(
          (a, b) => Number(b.locked) - Number(a.locked) || b.confidence - a.confidence
        )[0];
        return {
          fingerprint: fingerprint(['merge', ...sourceAssetIds]),
          kind: 'merge' as const,
          risk: this.policy.riskFor('merge', target.level),
          requiresReview: true,
          title: `合并重复记忆：${target.title}`,
          content: target.content,
          reason: `检测到 ${group.length} 条语义完全一致的记忆`,
          confidence: Math.max(...group.map((asset) => asset.confidence)),
          sourceAssetIds,
          targetAssetId: target.id,
          proposedType: target.type,
          proposedLevel: target.level,
          proposedScope: target.scope,
          workspaceKey: target.workspaceKey,
          agentId: target.agentId,
          metadata: {},
        };
      });
  }

  private detectConflicts(assets: MemoryAsset[]): DreamCandidateCreateInput[] {
    const groups = new Map<string, MemoryAsset[]>();
    for (const asset of assets) {
      const factKey = optionalString(asset.metadata.factKey);
      if (!factKey) continue;
      const key = `${asset.workspaceKey || ''}\u001f${asset.agentId || ''}\u001f${factKey}`;
      groups.set(key, [...(groups.get(key) || []), asset]);
    }
    const proposals: DreamCandidateCreateInput[] = [];
    for (const [groupKey, group] of groups) {
      const distinct = new Set(group.map((asset) => normalizeContent(asset.content)));
      if (distinct.size < 2) continue;
      const sourceAssetIds = group.map((asset) => asset.id).sort();
      const latest = [...group].sort((a, b) => b.updatedAt - a.updatedAt)[0];
      proposals.push({
        fingerprint: fingerprint(['conflict', groupKey, ...sourceAssetIds]),
        kind: 'conflict',
        risk: this.policy.riskFor('conflict', latest.level),
        requiresReview: true,
        title: `记忆冲突：${String(latest.metadata.factKey)}`,
        content: group.map((asset) => `- ${asset.title}: ${asset.content}`).join('\n'),
        reason: '同一事实键存在不同内容，需要结合时间和来源人工裁决',
        confidence: Math.max(...group.map((asset) => asset.confidence)),
        sourceAssetIds,
        targetAssetId: latest.id,
        proposedType: latest.type,
        proposedLevel: latest.level,
        proposedScope: latest.scope,
        workspaceKey: latest.workspaceKey,
        agentId: latest.agentId,
        metadata: { factKey: latest.metadata.factKey },
      });
    }
    return proposals;
  }

  private detectPromotions(
    assets: MemoryAsset[],
    sourceLevel: 'L1' | 'L2',
    targetLevel: 'L2' | 'L3'
  ): DreamCandidateCreateInput[] {
    const groups = new Map<string, MemoryAsset[]>();
    for (const asset of assets) {
      if (asset.level !== sourceLevel) continue;
      const topic = asset.tags[0] || optionalString(asset.metadata.factKey) || asset.title;
      const key = [
        asset.workspaceKey || '',
        asset.agentId || '',
        asset.scope,
        normalizeContent(topic),
      ].join('\u001f');
      groups.set(key, [...(groups.get(key) || []), asset]);
    }
    return [...groups.values()]
      .filter((group) => group.length >= 2)
      .map((group) => {
        const sourceAssetIds = group.map((asset) => asset.id).sort();
        const anchor = group[0];
        const topic = anchor.tags[0] || optionalString(anchor.metadata.factKey) || anchor.title;
        const proposedType: MemoryAssetType = targetLevel === 'L2' ? 'scenario' : 'persona';
        return {
          fingerprint: fingerprint(['promote', targetLevel, ...sourceAssetIds]),
          kind: 'promote' as const,
          risk: this.policy.riskFor('promote', targetLevel),
          requiresReview: this.policy.requiresReview('promote', targetLevel),
          title: targetLevel === 'L2' ? `场景经验：${topic}` : `长期模式：${topic}`,
          content: group.map((asset) => `- ${asset.content}`).join('\n'),
          reason:
            targetLevel === 'L2'
              ? '多条事实原子形成可复用场景经验'
              : '多个场景形成稳定的长期偏好或行为模式',
          confidence: group.reduce((sum, asset) => sum + asset.confidence, 0) / group.length,
          sourceAssetIds,
          proposedType,
          proposedLevel: targetLevel,
          proposedScope: anchor.scope,
          workspaceKey: anchor.workspaceKey,
          agentId: anchor.agentId,
          metadata: {
            tags: unique(group.flatMap((asset) => asset.tags)),
            pipeline: `${sourceLevel}-${targetLevel}`,
          },
        };
      });
  }

  private parseGeneratedProposals(value: unknown): DreamCandidateCreateInput[] {
    if (!Array.isArray(value)) {
      throw new Error('Invalid proposal output: expected an array');
    }
    return value.map((entry, index) => {
      if (!isRecord(entry)) throw new Error(`Invalid proposal output at index ${index}`);
      const kind = optionalString(entry.kind) as MemoryDreamCandidateKind | null;
      const title = optionalString(entry.title);
      const content = optionalString(entry.content);
      const reason = optionalString(entry.reason);
      const confidence = entry.confidence;
      if (
        !kind ||
        !ALLOWED_KINDS.has(kind) ||
        !title ||
        !content ||
        !reason ||
        typeof confidence !== 'number' ||
        !Number.isFinite(confidence)
      ) {
        throw new Error(`Invalid proposal output at index ${index}`);
      }
      const proposedLevel = LEVELS.has(entry.proposedLevel as MemoryAssetLevel)
        ? (entry.proposedLevel as MemoryAssetLevel)
        : null;
      const proposedType = TYPES.has(entry.proposedType as MemoryAssetType)
        ? (entry.proposedType as MemoryAssetType)
        : null;
      const proposedScope = SCOPES.has(entry.proposedScope as MemoryAssetScope)
        ? (entry.proposedScope as MemoryAssetScope)
        : null;
      const sourceAssetIds = Array.isArray(entry.sourceAssetIds)
        ? entry.sourceAssetIds.filter((id): id is string => typeof id === 'string').sort()
        : [];
      return {
        fingerprint: fingerprint(['generated', kind, title, content, reason, ...sourceAssetIds]),
        kind,
        risk: this.policy.riskFor(kind, proposedLevel),
        requiresReview: this.policy.requiresReview(kind, proposedLevel),
        title,
        content,
        reason,
        confidence: Math.max(0, Math.min(1, confidence)),
        sourceAssetIds,
        targetAssetId: optionalString(entry.targetAssetId),
        proposedType,
        proposedLevel,
        proposedScope,
        workspaceKey: optionalString(entry.workspaceKey),
        agentId: optionalString(entry.agentId),
        metadata: isRecord(entry.metadata) ? entry.metadata : {},
      };
    });
  }

  private applyCreateCandidate(
    candidate: MemoryDreamCandidate,
    actor: string,
    note?: string
  ): MemoryDreamCandidate {
    const sources = candidate.sourceAssetIds
      .map((id) => this.assets.get(id))
      .filter((asset): asset is MemoryAsset => Boolean(asset));
    const level = candidate.proposedLevel;
    const type = candidate.proposedType;
    if (!level || !type) throw new Error('Dream candidate has no proposed asset type or level');
    const first = sources[0];
    const result = this.assets.upsertByExternalKey({
      externalKey: `dream:candidate:${candidate.id}`,
      type,
      level,
      scope: candidate.proposedScope || first?.scope || 'private',
      workspaceKey: candidate.workspaceKey ?? first?.workspaceKey ?? null,
      agentId: candidate.agentId ?? first?.agentId ?? null,
      status: 'active',
      title: candidate.title,
      content: candidate.content,
      summary: candidate.reason,
      confidence: candidate.confidence,
      sensitivity: first?.sensitivity || 'internal',
      sourceRefs: sources.map((asset) => ({
        kind: 'memory' as const,
        id: asset.id,
        label: asset.title,
        workspaceKey: asset.workspaceKey,
        timestamp: asset.updatedAt,
      })),
      tags: unique(sources.flatMap((asset) => asset.tags)),
      metadata: {
        ...candidate.metadata,
        dreamCandidateId: candidate.id,
        dreamSourceAssetIds: candidate.sourceAssetIds,
      },
      actor,
      changeReason: note || candidate.reason,
      createdAt: this.now(),
    });
    return this.dreams.markApplied(candidate.id, result.asset.id, actor, this.now());
  }

  private applyConsolidation(
    candidate: MemoryDreamCandidate,
    input: MemoryDreamReviewInput,
    isConflict: boolean
  ): MemoryDreamCandidate {
    const sources = candidate.sourceAssetIds.map((id) => this.assets.get(id));
    if (sources.some((asset) => !asset))
      throw new Error('One or more source memories no longer exist');
    const liveSources = sources as MemoryAsset[];
    if (liveSources.some((asset) => this.policy.isProtectedAsset(asset))) {
      throw new Error('Protected memories cannot be consolidated until unlocked and declassified');
    }
    const targetId = input.winningAssetId || candidate.targetAssetId || liveSources[0].id;
    const target = liveSources.find((asset) => asset.id === targetId);
    if (!target) throw new Error('Winning memory must be one of the candidate sources');
    const content = isConflict ? input.resolutionContent!.trim() : target.content;
    const mergedSourceRefs = unique(
      liveSources.flatMap((asset) => asset.sourceRefs).map((source) => JSON.stringify(source))
    ).map((source) => JSON.parse(source));
    this.assets.update(target.id, {
      content,
      confidence: Math.max(...liveSources.map((asset) => asset.confidence)),
      sourceRefs: mergedSourceRefs,
      tags: unique(liveSources.flatMap((asset) => asset.tags)),
      metadata: {
        ...target.metadata,
        consolidatedFrom: candidate.sourceAssetIds,
        resolvedFactKey: candidate.metadata.factKey,
      },
      actor: input.actor,
      changeReason: input.note || candidate.reason,
    });
    for (const source of liveSources) {
      if (source.id !== target.id) {
        this.assets.supersede(source.id, target.id, input.actor, candidate.reason);
      }
    }
    return this.dreams.markApplied(candidate.id, target.id, input.actor, this.now());
  }
}
