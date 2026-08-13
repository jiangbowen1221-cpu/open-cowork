import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryAssetStore } from '../src/main/memory/memory-asset-store';
import { MemoryDreamStore } from '../src/main/memory/memory-dream-store';
import { MemoryDreamService } from '../src/main/memory/memory-dream-service';
import {
  createMemoryAssetIpcHandlers,
  registerMemoryAssetIpc,
  type MemoryAssetServiceApi,
} from '../src/main/memory/memory-asset-ipc';

describe('memory asset IPC boundary', () => {
  let database: Database.Database;
  let store: MemoryAssetStore;
  let service: MemoryAssetServiceApi;

  beforeEach(() => {
    database = new Database(':memory:');
    database.pragma('foreign_keys = ON');
    store = new MemoryAssetStore(database);
    const dreamService = new MemoryDreamService(store, new MemoryDreamStore(database));
    service = {
      getAssetOverview: () => store.getOverview(),
      listAssets: (query) => store.list(query),
      getAsset: (id) => store.get(id),
      createAsset: (input) => store.create(input),
      updateAsset: (id, input) => store.update(id, input),
      setAssetLocked: (id, locked, actor) => store.setLocked(id, locked, actor),
      forgetAsset: (id, actor, reason) => store.forget(id, actor, reason),
      restoreAsset: (id, actor) => store.restore(id, actor),
      purgeAsset: (id, _confirmation, actor, reason) => store.purge(id, actor, reason),
      listAssetVersions: (id) => store.listVersions(id),
      rollbackAsset: (id, version, actor) => store.rollback(id, version, actor),
      listAssetAudit: (id, limit) => store.listAudit(id, limit),
      runDream: (input) => dreamService.runDream(input),
      listDreamRuns: (limit) => dreamService.listDreamRuns(limit),
      listDreamCandidates: (query) => dreamService.listDreamCandidates(query),
      reviewDreamCandidate: (id, input) => dreamService.reviewDreamCandidate(id, input),
      listAssetGrants: () => [],
      setAssetGrant: (_id, input) => ({
        id: 'grant-1',
        assetId: _id,
        ...input,
        grantedBy: 'local-user',
        createdAt: 1,
        updatedAt: 1,
      }),
      deleteAssetGrant: () => true,
      syncMemory: async () => ({
        id: 'run-1',
        status: 'completed',
        pushed: 0,
        pulled: 0,
        applied: 0,
        conflicts: 0,
        attempt: 1,
        startedAt: 1,
        completedAt: 2,
      }),
      exportMemoryBundle: () => ({
        format: 'yuma-memory-bundle',
        formatVersion: 1,
        bundleId: 'bundle-1',
        exportedAt: 1,
        sourceDeviceId: 'device-1',
        assets: [],
        grants: [],
      }),
      importMemoryBundle: () => ({ imported: 0, updated: 0, ignored: 0, conflicts: 0, grants: 0 }),
      listMemorySyncRuns: () => [],
      listMemorySyncConflicts: () => [],
      resolveMemorySyncConflict: () => ({
        asset: store.list({ includeForgotten: true })[0],
        conflict: {
          id: 'conflict-1',
          assetId: 'asset-1',
          remoteChangeId: 'remote-1',
          reason: 'test',
          status: 'resolved_local',
          createdAt: 1,
          resolvedAt: 2,
        },
      }),
      getMemoryGraphHealth: async () => ({ available: true, provider: 'sqlite' }),
      queryMemoryGraph: async () => [],
    };
  });

  afterEach(() => database.close());

  it('forces the local user actor and exposes the complete reversible lifecycle', () => {
    const handlers = createMemoryAssetIpcHandlers(() => service);
    const created = handlers.create(null, {
      type: 'persona',
      level: 'L3',
      title: 'Response style',
      content: 'Use product-level Chinese.',
      actor: 'renderer-must-not-control-actor',
    });
    expect(created.currentVersion).toBe(1);

    const updated = handlers.update(null, created.id, {
      content: 'Use concise product-level Chinese.',
      actor: 'renderer-must-not-control-actor',
    });
    expect(updated.currentVersion).toBe(2);
    expect(handlers.setLocked(null, created.id, true).locked).toBe(true);
    expect(() => handlers.forget(null, created.id, 'forget it')).toThrow(/unlock/i);
    handlers.setLocked(null, created.id, false);
    expect(handlers.forget(null, created.id, 'user request').status).toBe('forgotten');
    expect(handlers.restore(null, created.id).status).toBe('active');
    expect(handlers.rollback(null, created.id, 1).content).toBe('Use product-level Chinese.');
    expect(handlers.versions(null, created.id)).toHaveLength(7);
    expect(handlers.audit(null, created.id, 100).every((event) => event.actor === 'user')).toBe(
      true
    );
  });

  it('registers every typed channel and rejects access before service initialization', () => {
    const registered = new Map<string, (...args: unknown[]) => unknown>();
    registerMemoryAssetIpc(
      {
        handle: (channel, handler) => {
          registered.set(channel, handler);
        },
      },
      () => null
    );

    expect([...registered.keys()].sort()).toEqual([
      'memory.assets.audit',
      'memory.assets.create',
      'memory.assets.forget',
      'memory.assets.get',
      'memory.assets.grants.delete',
      'memory.assets.grants.list',
      'memory.assets.grants.set',
      'memory.assets.list',
      'memory.assets.overview',
      'memory.assets.purge',
      'memory.assets.restore',
      'memory.assets.rollback',
      'memory.assets.setLocked',
      'memory.assets.update',
      'memory.assets.versions',
      'memory.dream.candidates',
      'memory.dream.review',
      'memory.dream.run',
      'memory.dream.runs',
      'memory.graph.health',
      'memory.graph.query',
      'memory.sync.conflicts',
      'memory.sync.conflicts.resolve',
      'memory.sync.export',
      'memory.sync.import',
      'memory.sync.run',
      'memory.sync.runs',
    ]);
    expect(() => registered.get('memory.assets.overview')?.(null)).toThrow(
      'Memory service not initialized'
    );
  });
});
