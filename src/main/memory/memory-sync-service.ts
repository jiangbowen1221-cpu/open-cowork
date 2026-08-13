import { createHash, randomUUID } from 'node:crypto';
import type {
  MemoryAsset,
  MemoryPortableBundle,
  MemoryPortableImportResult,
  MemorySyncChange,
  MemorySyncOperation,
  MemorySyncRun,
} from '../../shared/memory-contracts';
import { MemoryAssetStore } from './memory-asset-store';
import { MemorySyncStore } from './memory-sync-store';

export interface MemorySyncTransport {
  push(input: {
    deviceId: string;
    changes: MemorySyncChange[];
  }): Promise<{ acknowledgedChangeIds: string[] }>;
  pull(input: {
    deviceId: string;
    cursor?: string | null;
  }): Promise<{ changes: MemorySyncChange[]; cursor: string }>;
}

export interface AuthenticatedHttpMemorySyncTransportOptions {
  baseUrl: string;
  token: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export class AuthenticatedHttpMemorySyncTransport implements MemorySyncTransport {
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly options: AuthenticatedHttpMemorySyncTransportOptions) {
    this.fetchImpl = options.fetchImpl || fetch;
    this.timeoutMs = Math.max(1_000, options.timeoutMs || 20_000);
  }

  push(input: { deviceId: string; changes: MemorySyncChange[] }) {
    return this.request<{ acknowledgedChangeIds: string[] }>('/v1/memory/push', input);
  }

  pull(input: { deviceId: string; cursor?: string | null }) {
    return this.request<{ changes: MemorySyncChange[]; cursor: string }>('/v1/memory/pull', input);
  }

  private async request<T>(pathname: string, body: unknown): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    timeout.unref?.();
    try {
      const response = await this.fetchImpl(
        `${this.options.baseUrl.replace(/\/$/, '')}${pathname}`,
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${this.options.token}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        }
      );
      if (!response.ok) throw new Error(`Memory sync HTTP ${response.status}`);
      return (await response.json()) as T;
    } finally {
      clearTimeout(timeout);
    }
  }
}

function syncHash(asset: MemoryAsset): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        externalKey: asset.externalKey,
        type: asset.type,
        level: asset.level,
        scope: asset.scope,
        ownerId: asset.ownerId,
        workspaceKey: asset.workspaceKey,
        agentId: asset.agentId,
        status: asset.status,
        title: asset.title,
        content: asset.content,
        summary: asset.summary,
        confidence: asset.confidence,
        sensitivity: asset.sensitivity,
        validFrom: asset.validFrom,
        validTo: asset.validTo,
        sourceRefs: asset.sourceRefs,
        tags: asset.tags,
        metadata: asset.metadata,
        currentVersion: asset.currentVersion,
        locked: asset.locked,
        forgottenAt: asset.forgottenAt,
        supersededBy: asset.supersededBy,
      })
    )
    .digest('hex');
}

const ASSET_TYPES = new Set([
  'raw_session',
  'atom',
  'scenario',
  'persona',
  'agent_profile',
  'skill_candidate',
  'skill_version',
  'knowledge_link',
]);
const ASSET_LEVELS = new Set(['L0', 'L1', 'L2', 'L3']);
const ASSET_SCOPES = new Set(['private', 'workspace', 'team', 'restricted', 'agent']);
const ASSET_STATUSES = new Set([
  'active',
  'candidate',
  'forgotten',
  'expired',
  'superseded',
  'archived',
]);
const SENSITIVITIES = new Set(['public', 'internal', 'confidential', 'restricted']);

function assertPortableAsset(value: unknown, index: number): asserts value is MemoryAsset {
  if (!value || typeof value !== 'object')
    throw new Error(`Invalid memory asset at index ${index}`);
  const asset = value as Partial<MemoryAsset>;
  if (
    typeof asset.id !== 'string' ||
    !asset.id ||
    !ASSET_TYPES.has(String(asset.type)) ||
    !ASSET_LEVELS.has(String(asset.level)) ||
    !ASSET_SCOPES.has(String(asset.scope)) ||
    !ASSET_STATUSES.has(String(asset.status)) ||
    !SENSITIVITIES.has(String(asset.sensitivity)) ||
    typeof asset.ownerId !== 'string' ||
    typeof asset.title !== 'string' ||
    typeof asset.content !== 'string' ||
    typeof asset.summary !== 'string' ||
    asset.content.length > 2_000_000 ||
    typeof asset.confidence !== 'number' ||
    !Number.isFinite(asset.confidence) ||
    asset.confidence < 0 ||
    asset.confidence > 1 ||
    !Number.isInteger(asset.currentVersion) ||
    Number(asset.currentVersion) < 1 ||
    typeof asset.contentHash !== 'string' ||
    !asset.contentHash ||
    typeof asset.locked !== 'boolean' ||
    typeof asset.createdAt !== 'number' ||
    !Number.isFinite(asset.createdAt) ||
    typeof asset.updatedAt !== 'number' ||
    !Number.isFinite(asset.updatedAt) ||
    !Array.isArray(asset.sourceRefs) ||
    asset.sourceRefs.some(
      (source) =>
        !source ||
        typeof source !== 'object' ||
        typeof source.kind !== 'string' ||
        typeof source.id !== 'string'
    ) ||
    !Array.isArray(asset.tags) ||
    asset.tags.some((tag) => typeof tag !== 'string') ||
    !asset.metadata ||
    typeof asset.metadata !== 'object' ||
    Array.isArray(asset.metadata)
  ) {
    throw new Error(`Invalid memory asset fields at index ${index}`);
  }
}

function assertPortableBundle(value: unknown): asserts value is MemoryPortableBundle {
  if (!value || typeof value !== 'object') throw new Error('Memory bundle must be an object');
  const bundle = value as Partial<MemoryPortableBundle>;
  if (bundle.format !== 'yuma-memory-bundle' || bundle.formatVersion !== 1) {
    throw new Error('Unsupported memory bundle format or version');
  }
  if (typeof bundle.bundleId !== 'string' || !bundle.bundleId) {
    throw new Error('Memory bundle ID is missing');
  }
  if (typeof bundle.sourceDeviceId !== 'string' || !bundle.sourceDeviceId) {
    throw new Error('Memory bundle source device is missing');
  }
  if (!Array.isArray(bundle.assets) || bundle.assets.length > 10_000) {
    throw new Error('Memory bundle asset list is invalid or too large');
  }
  if (!Array.isArray(bundle.grants) || bundle.grants.length > 50_000) {
    throw new Error('Memory bundle grant list is invalid or too large');
  }
  bundle.assets.forEach(assertPortableAsset);
  const assetIds = new Set(bundle.assets.map((asset) => asset.id));
  if (assetIds.size !== bundle.assets.length)
    throw new Error('Memory bundle contains duplicate asset IDs');
  const grantKeys = new Set<string>();
  for (const [index, grant] of bundle.grants.entries()) {
    if (
      !grant ||
      typeof grant !== 'object' ||
      typeof grant.id !== 'string' ||
      typeof grant.assetId !== 'string' ||
      !assetIds.has(grant.assetId) ||
      !['user', 'team', 'agent'].includes(grant.subjectType) ||
      typeof grant.subjectId !== 'string' ||
      !grant.subjectId ||
      !Array.isArray(grant.permissions) ||
      grant.permissions.some((permission) => !['read', 'write', 'share'].includes(permission)) ||
      typeof grant.grantedBy !== 'string' ||
      typeof grant.createdAt !== 'number' ||
      typeof grant.updatedAt !== 'number'
    ) {
      throw new Error(`Invalid memory grant at index ${index}`);
    }
    const grantKey = `${grant.assetId}:${grant.subjectType}:${grant.subjectId}`;
    if (grantKeys.has(grantKey)) throw new Error(`Duplicate memory grant at index ${index}`);
    grantKeys.add(grantKey);
  }
}

export class MemorySyncService {
  constructor(
    private readonly assets: MemoryAssetStore,
    private readonly store: MemorySyncStore,
    private transport: MemorySyncTransport | null = null
  ) {}

  setTransport(transport: MemorySyncTransport | null): void {
    this.transport = transport;
  }

  recordLocalChange(
    asset: MemoryAsset,
    operation: MemorySyncOperation = asset.status === 'forgotten' ? 'tombstone' : 'upsert'
  ): MemorySyncChange {
    return this.store.appendLocalChange({
      asset,
      operation,
      contentHash: syncHash(asset),
    });
  }

  exportBundle(): MemoryPortableBundle {
    const assets: MemoryAsset[] = [];
    for (let offset = 0; ; offset += 500) {
      const page = this.assets.list({ includeForgotten: true, limit: 500, offset });
      assets.push(...page);
      if (page.length < 500) break;
    }
    const assetIds = new Set(assets.map((asset) => asset.id));
    return {
      format: 'yuma-memory-bundle',
      formatVersion: 1,
      bundleId: randomUUID(),
      exportedAt: Date.now(),
      sourceDeviceId: this.store.deviceId,
      assets,
      grants: this.store.listAllGrants().filter((grant) => assetIds.has(grant.assetId)),
    };
  }

  importBundle(value: unknown): MemoryPortableImportResult {
    assertPortableBundle(value);
    const grantsByAsset = new Map<string, typeof value.grants>();
    for (const grant of value.grants) {
      const grants = grantsByAsset.get(grant.assetId) || [];
      grants.push(grant);
      grantsByAsset.set(grant.assetId, grants);
    }
    const result: MemoryPortableImportResult = {
      imported: 0,
      updated: 0,
      ignored: 0,
      conflicts: 0,
      grants: 0,
    };
    value.assets.forEach((asset, index) => {
      const localBefore = this.assets.get(asset.id);
      if (localBefore && localBefore.currentVersion > asset.currentVersion) {
        result.ignored += 1;
        return;
      }
      const change: MemorySyncChange = {
        id: `bundle:${value.sourceDeviceId}:${asset.id}:${asset.currentVersion}:${syncHash(asset)}`,
        deviceId: `${value.sourceDeviceId}:bundle:${value.bundleId}`,
        sequence: index + 1,
        assetId: asset.id,
        operation: asset.status === 'forgotten' ? 'tombstone' : 'upsert',
        baseVersion: Math.max(0, asset.currentVersion - 1),
        assetVersion: asset.currentVersion,
        contentHash: syncHash(asset),
        snapshot: asset,
        grants: grantsByAsset.get(asset.id) || [],
        createdAt: value.exportedAt,
      };
      if (this.store.hasChange(change.id)) {
        result.ignored += 1;
        return;
      }
      const outcome = this.applyRemoteChange(change);
      this.store.insertRemoteChange(change);
      if (outcome === 'conflict') result.conflicts += 1;
      else if (outcome === 'ignored') result.ignored += 1;
      else if (localBefore) result.updated += 1;
      else result.imported += 1;
      result.grants += change.grants?.length || 0;
    });
    return result;
  }

  async sync(): Promise<MemorySyncRun> {
    const run = this.store.startRun((this.store.listRuns(1)[0]?.attempt || 0) + 1);
    if (!this.transport) {
      return this.store.completeRun(run.id, {
        status: 'failed',
        pushed: 0,
        pulled: 0,
        applied: 0,
        conflicts: 0,
        error: 'Memory sync transport is not configured',
        cursor: this.store.getCursor(),
        attempt: run.attempt,
        nextRetryAt: Date.now() + this.retryDelay(run.attempt),
        completedAt: Date.now(),
      });
    }

    let pushed = 0;
    let pulled = 0;
    let applied = 0;
    let conflicts = 0;
    try {
      const pending = this.store.listPendingChanges();
      if (pending.length) {
        const response = await this.transport.push({
          deviceId: this.store.deviceId,
          changes: pending,
        });
        const acknowledged = new Set(response.acknowledgedChangeIds);
        const accepted = pending.filter((change) => acknowledged.has(change.id));
        this.store.markPushed(accepted.map((change) => change.id));
        pushed = accepted.length;
      }

      const response = await this.transport.pull({
        deviceId: this.store.deviceId,
        cursor: this.store.getCursor(),
      });
      pulled = response.changes.length;
      for (const change of response.changes) {
        if (change.deviceId === this.store.deviceId || this.store.hasChange(change.id)) continue;
        const outcome = this.applyRemoteChange(change);
        this.store.insertRemoteChange(change);
        if (outcome === 'applied') applied += 1;
        if (outcome === 'conflict') conflicts += 1;
      }
      this.store.setCursor(response.cursor);
      return this.store.completeRun(run.id, {
        status: 'completed',
        pushed,
        pulled,
        applied,
        conflicts,
        error: null,
        cursor: response.cursor,
        attempt: run.attempt,
        nextRetryAt: null,
        completedAt: Date.now(),
      });
    } catch (error) {
      return this.store.completeRun(run.id, {
        status: 'failed',
        pushed,
        pulled,
        applied,
        conflicts,
        error: error instanceof Error ? error.message : String(error),
        cursor: this.store.getCursor(),
        attempt: run.attempt,
        nextRetryAt: Date.now() + this.retryDelay(run.attempt),
        completedAt: Date.now(),
      });
    }
  }

  resolveConflict(
    id: string,
    decision: 'local' | 'remote'
  ): { asset: MemoryAsset; conflict: ReturnType<MemorySyncStore['resolveConflict']> } {
    const conflict = this.store.getConflict(id);
    if (!conflict || conflict.status !== 'pending') {
      throw new Error('Memory sync conflict is not pending');
    }
    const snapshot = decision === 'local' ? conflict.localSnapshot : conflict.remoteSnapshot;
    if (!snapshot) throw new Error(`Memory sync conflict has no ${decision} snapshot`);
    const asset = this.assets.resolveSyncConflictSnapshot(snapshot, 'user');
    if (decision === 'remote') {
      const remoteChange = this.store.getChange(conflict.remoteChangeId);
      if (remoteChange?.grants) this.applyRemoteGrants(remoteChange);
    }
    this.recordLocalChange(asset, asset.status === 'forgotten' ? 'tombstone' : 'upsert');
    return {
      asset,
      conflict: this.store.resolveConflict(
        id,
        decision === 'local' ? 'resolved_local' : 'resolved_remote'
      ),
    };
  }

  private applyRemoteChange(change: MemorySyncChange): 'applied' | 'conflict' | 'ignored' {
    const local = this.assets.get(change.assetId);
    const localChange = this.store.getLatestLocalChange(change.assetId);
    const incompatibleLocalEdit =
      localChange &&
      localChange.assetVersion > change.baseVersion &&
      localChange.contentHash !== change.contentHash;

    if (incompatibleLocalEdit) {
      this.store.createConflict({
        assetId: change.assetId,
        localChangeId: localChange.id,
        remoteChangeId: change.id,
        localSnapshot: local,
        remoteSnapshot: change.snapshot,
        reason: 'Concurrent local and remote versions diverged',
      });
      return 'conflict';
    }
    if (!change.snapshot) return 'ignored';
    if (!local) {
      this.assets.applySyncedSnapshot(change.snapshot);
      this.applyRemoteGrants(change);
      return 'applied';
    }
    const localHash = syncHash(local);
    if (local.currentVersion === change.assetVersion && localHash === change.contentHash) {
      return this.applyRemoteGrants(change) ? 'applied' : 'ignored';
    }
    if (local.locked && localHash !== change.contentHash) {
      this.store.createConflict({
        assetId: change.assetId,
        localChangeId: localChange?.id,
        remoteChangeId: change.id,
        localSnapshot: local,
        remoteSnapshot: change.snapshot,
        reason: 'Locked local memory rejected a remote mutation',
      });
      return 'conflict';
    }
    if (local.currentVersion !== change.baseVersion) {
      this.store.createConflict({
        assetId: change.assetId,
        localChangeId: localChange?.id,
        remoteChangeId: change.id,
        localSnapshot: local,
        remoteSnapshot: change.snapshot,
        reason: `Remote base version ${change.baseVersion} does not match local version ${local.currentVersion}`,
      });
      return 'conflict';
    }
    this.assets.applySyncedSnapshot(change.snapshot);
    this.applyRemoteGrants(change);
    return 'applied';
  }

  private applyRemoteGrants(change: MemorySyncChange): boolean {
    const changed = this.store.replaceGrants(change.assetId, change.grants || []);
    if (changed) {
      this.assets.recordAudit(change.assetId, 'sync', 'sync', {
        remoteChangeId: change.id,
        grantSync: true,
        grantCount: change.grants?.length || 0,
      });
    }
    return changed;
  }

  private retryDelay(attempt: number): number {
    return Math.min(60 * 60_000, 5_000 * 2 ** Math.min(8, Math.max(0, attempt - 1)));
  }
}
