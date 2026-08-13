import Database from 'better-sqlite3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MemorySyncChange } from '../../shared/memory-contracts';
import { MemoryAssetStore } from '../../main/memory/memory-asset-store';
import { MemorySyncStore } from '../../main/memory/memory-sync-store';
import {
  AuthenticatedHttpMemorySyncTransport,
  MemorySyncService,
  type MemorySyncTransport,
} from '../../main/memory/memory-sync-service';

class MemoryHub implements MemorySyncTransport {
  readonly changes: MemorySyncChange[] = [];

  async push(input: { changes: MemorySyncChange[] }) {
    for (const change of input.changes) {
      if (!this.changes.some((existing) => existing.id === change.id)) this.changes.push(change);
    }
    return { acknowledgedChangeIds: input.changes.map((change) => change.id) };
  }

  async pull(input: { cursor?: string | null }) {
    const offset = Number(input.cursor || 0);
    return { changes: this.changes.slice(offset), cursor: String(this.changes.length) };
  }
}

function createDevice(hub: MemoryHub, deviceId: string) {
  const database = new Database(':memory:');
  database.pragma('foreign_keys = ON');
  const assets = new MemoryAssetStore(database);
  const syncStore = new MemorySyncStore(database, { deviceId });
  const service = new MemorySyncService(assets, syncStore, hub);
  return { database, assets, syncStore, service };
}

describe('MemorySyncService', () => {
  const databases: Database.Database[] = [];

  afterEach(() => {
    while (databases.length) databases.pop()!.close();
  });

  it('pushes and pulls changes idempotently and applies compatible updates and tombstones', async () => {
    const hub = new MemoryHub();
    const first = createDevice(hub, 'device-a');
    const second = createDevice(hub, 'device-b');
    databases.push(first.database, second.database);

    const created = first.assets.create({
      id: 'shared-asset',
      type: 'atom',
      level: 'L1',
      scope: 'team',
      ownerId: 'owner',
      title: 'Shared delivery policy',
      content: 'Use package version one.',
    });
    first.service.recordLocalChange(created);
    await first.service.sync();
    await second.service.sync();
    expect(second.assets.get(created.id)?.content).toBe('Use package version one.');

    const updated = first.assets.update(created.id, { content: 'Use package version two.' });
    first.service.recordLocalChange(updated);
    await first.service.sync();
    const applied = await second.service.sync();
    expect(applied.applied).toBe(1);
    expect(second.assets.get(created.id)).toMatchObject({
      content: 'Use package version two.',
      currentVersion: 2,
    });
    const versionAfterFirstPull = second.assets.get(created.id)!.currentVersion;
    expect((await second.service.sync()).applied).toBe(0);
    expect(second.assets.get(created.id)!.currentVersion).toBe(versionAfterFirstPull);

    const forgotten = first.assets.forget(created.id);
    first.service.recordLocalChange(forgotten, 'tombstone');
    await first.service.sync();
    await second.service.sync();
    expect(second.assets.get(created.id)?.status).toBe('forgotten');
  });

  it('creates visible conflicts for concurrent incompatible edits instead of last-write-wins', async () => {
    const hub = new MemoryHub();
    const first = createDevice(hub, 'device-a');
    const second = createDevice(hub, 'device-b');
    databases.push(first.database, second.database);

    const created = first.assets.create({
      id: 'conflict-asset',
      type: 'atom',
      level: 'L1',
      scope: 'team',
      ownerId: 'owner',
      title: 'License policy',
      content: 'Offline licensing.',
    });
    first.service.recordLocalChange(created);
    await first.service.sync();
    await second.service.sync();

    const firstEdit = first.assets.update(created.id, { content: 'Online licensing.' });
    const secondEdit = second.assets.update(created.id, { content: 'Hybrid licensing.' });
    first.service.recordLocalChange(firstEdit);
    second.service.recordLocalChange(secondEdit);
    await first.service.sync();
    const result = await second.service.sync();

    expect(result.conflicts).toBe(1);
    expect(second.assets.get(created.id)?.content).toBe('Hybrid licensing.');
    const pending = second.syncStore.listConflicts('pending');
    expect(pending).toEqual([
      expect.objectContaining({
        assetId: created.id,
        localSnapshot: expect.objectContaining({ content: 'Hybrid licensing.' }),
        remoteSnapshot: expect.objectContaining({ content: 'Online licensing.' }),
      }),
    ]);
    const resolved = second.service.resolveConflict(pending[0].id, 'remote');
    expect(resolved.asset).toMatchObject({
      content: 'Online licensing.',
      currentVersion: 3,
    });
    expect(resolved.conflict.status).toBe('resolved_remote');
    expect(second.syncStore.listPendingChanges()).toEqual([
      expect.objectContaining({ assetVersion: 3, baseVersion: 2 }),
    ]);
  });

  it('propagates ACL grant additions and removals even when asset content is unchanged', async () => {
    const hub = new MemoryHub();
    const first = createDevice(hub, 'device-a');
    const second = createDevice(hub, 'device-b');
    databases.push(first.database, second.database);

    const created = first.assets.create({
      id: 'acl-asset',
      type: 'atom',
      level: 'L1',
      scope: 'team',
      ownerId: 'owner',
      title: 'Shared policy',
      content: 'Visible only to the granted team.',
    });
    first.service.recordLocalChange(created);
    await first.service.sync();
    await second.service.sync();

    const grant = first.syncStore.createGrant({
      assetId: created.id,
      subjectType: 'team',
      subjectId: 'team-red',
      permissions: ['read', 'write'],
      grantedBy: 'owner',
    });
    first.service.recordLocalChange(created);
    await first.service.sync();
    expect((await second.service.sync()).applied).toBe(1);
    expect(second.syncStore.listGrants(created.id)).toEqual([
      expect.objectContaining({
        id: grant.id,
        subjectId: 'team-red',
        permissions: ['read', 'write'],
      }),
    ]);

    first.syncStore.deleteGrant(grant.id);
    first.service.recordLocalChange(created);
    await first.service.sync();
    await second.service.sync();
    expect(second.syncStore.listGrants(created.id)).toEqual([]);
  });

  it('uses an authenticated HTTP transport and persists retry state on transport failure', async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}')) as { changes?: MemorySyncChange[] };
      return new Response(
        JSON.stringify(
          body.changes
            ? { acknowledgedChangeIds: body.changes.map((change) => change.id) }
            : { changes: [], cursor: '1' }
        ),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    }) as typeof fetch;
    const transport = new AuthenticatedHttpMemorySyncTransport({
      baseUrl: 'https://sync.example.test/',
      token: 'secret-token',
      fetchImpl,
    });

    await transport.push({ deviceId: 'device-a', changes: [] });
    expect(fetchImpl).toHaveBeenCalledWith(
      'https://sync.example.test/v1/memory/push',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ authorization: 'Bearer secret-token' }),
      })
    );

    const database = new Database(':memory:');
    database.pragma('foreign_keys = ON');
    databases.push(database);
    const assets = new MemoryAssetStore(database);
    const syncStore = new MemorySyncStore(database, { deviceId: 'failed-device' });
    const failing = new MemorySyncService(assets, syncStore, {
      push: async () => {
        throw new Error('network unavailable');
      },
      pull: async () => ({ changes: [], cursor: '0' }),
    });
    const asset = assets.create({
      type: 'atom',
      level: 'L1',
      title: 'Retry me',
      content: 'This change must remain pending.',
    });
    failing.recordLocalChange(asset);
    const run = await failing.sync();
    expect(run).toMatchObject({ status: 'failed', error: 'network unavailable', attempt: 1 });
    expect(run.nextRetryAt).toBeGreaterThan(run.completedAt || 0);
    expect(syncStore.listPendingChanges()).toHaveLength(1);
  });

  it('exports and imports validated portable bundles with assets, tombstones, and ACL grants', () => {
    const hub = new MemoryHub();
    const first = createDevice(hub, 'device-a');
    const second = createDevice(hub, 'device-b');
    databases.push(first.database, second.database);
    const asset = first.assets.create({
      id: 'portable-asset',
      type: 'atom',
      level: 'L1',
      scope: 'team',
      ownerId: 'owner',
      title: 'Portable memory',
      content: 'Version one',
    });
    first.syncStore.createGrant({
      assetId: asset.id,
      subjectType: 'team',
      subjectId: 'delivery-team',
      permissions: ['read'],
      grantedBy: 'owner',
    });

    const bundle = first.service.exportBundle();
    expect(bundle).toMatchObject({
      format: 'yuma-memory-bundle',
      formatVersion: 1,
      sourceDeviceId: 'device-a',
    });
    expect(second.service.importBundle(bundle)).toMatchObject({
      imported: 1,
      conflicts: 0,
      grants: 1,
    });
    expect(second.assets.get(asset.id)?.content).toBe('Version one');
    expect(second.syncStore.listGrants(asset.id)).toHaveLength(1);
    expect(second.service.importBundle(bundle).ignored).toBe(1);

    first.assets.update(asset.id, { content: 'Version two' });
    expect(second.service.importBundle(first.service.exportBundle())).toMatchObject({ updated: 1 });
    expect(second.assets.get(asset.id)?.content).toBe('Version two');

    expect(() => second.service.importBundle({ format: 'unknown' })).toThrow(/unsupported/i);
  });
});
