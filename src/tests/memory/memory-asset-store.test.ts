import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MemoryAssetStore } from '../../main/memory/memory-asset-store';

describe('MemoryAssetStore', () => {
  let database: Database.Database;
  let store: MemoryAssetStore;

  beforeEach(() => {
    database = new Database(':memory:');
    database.pragma('foreign_keys = ON');
    store = new MemoryAssetStore(database);
  });

  afterEach(() => {
    database.close();
  });

  it('creates, versions, locks, forgets, restores, and rolls back an asset', () => {
    const asset = store.create({
      externalKey: 'manual:preference:language',
      type: 'persona',
      level: 'L3',
      title: 'Language preference',
      content: 'Use concise Chinese.',
      sourceRefs: [{ kind: 'manual', id: 'user-entry' }],
    });

    const updated = store.update(asset.id, {
      content: 'Use direct, product-level Chinese.',
      changeReason: 'User clarified preferred style',
    });
    expect(updated.currentVersion).toBe(2);
    expect(store.listVersions(asset.id)).toHaveLength(2);

    expect(store.setLocked(asset.id, true).locked).toBe(true);
    expect(() => store.forget(asset.id)).toThrow(/unlock/i);
    store.setLocked(asset.id, false);
    expect(store.forget(asset.id).status).toBe('forgotten');
    expect(store.list()).toHaveLength(0);
    expect(store.list({ includeForgotten: true })).toHaveLength(1);
    expect(store.restore(asset.id).status).toBe('active');

    const rolledBack = store.rollback(asset.id, 1);
    expect(rolledBack.content).toBe('Use concise Chinese.');
    expect(rolledBack.currentVersion).toBeGreaterThan(3);
    expect(store.listAudit(asset.id).map((event) => event.action)).toEqual(
      expect.arrayContaining(['create', 'update', 'lock', 'unlock', 'forget', 'restore'])
    );
  });

  it('stores and restores a complete semantic snapshot for every versioned change', () => {
    const asset = store.create({
      externalKey: 'manual:complete-version',
      type: 'atom',
      level: 'L1',
      title: 'Original policy',
      content: 'Original content',
      summary: 'Original summary',
      scope: 'private',
      ownerId: 'owner-a',
      workspaceKey: null,
      agentId: null,
      status: 'active',
      confidence: 0.6,
      sensitivity: 'internal',
      validFrom: 100,
      validTo: 200,
      sourceRefs: [{ kind: 'manual', id: 'source-a' }],
      tags: ['original'],
      metadata: { factKey: 'policy.original' },
    });

    store.update(asset.id, {
      title: 'Workspace policy',
      content: 'Changed content',
      summary: 'Changed summary',
      scope: 'workspace',
      ownerId: 'owner-b',
      workspaceKey: 'd:/workspace',
      agentId: 'agent-1',
      status: 'candidate',
      confidence: 0.95,
      sensitivity: 'confidential',
      validFrom: 300,
      validTo: 400,
      sourceRefs: [{ kind: 'session', id: 'session-a' }],
      tags: ['changed'],
      metadata: { factKey: 'policy.changed' },
      supersededBy: 'asset-next',
    });
    store.setLocked(asset.id, true);
    store.setLocked(asset.id, false);
    store.forget(asset.id);
    store.restore(asset.id);

    expect(store.listVersions(asset.id)).toHaveLength(6);
    const rolledBack = store.rollback(asset.id, 1);
    expect(rolledBack).toMatchObject({
      externalKey: 'manual:complete-version',
      type: 'atom',
      level: 'L1',
      title: 'Original policy',
      content: 'Original content',
      summary: 'Original summary',
      scope: 'private',
      ownerId: 'owner-a',
      workspaceKey: null,
      agentId: null,
      status: 'active',
      confidence: 0.6,
      sensitivity: 'internal',
      validFrom: 100,
      validTo: 200,
      sourceRefs: [{ kind: 'manual', id: 'source-a' }],
      tags: ['original'],
      metadata: { factKey: 'policy.original' },
      locked: false,
      forgottenAt: null,
      supersededBy: null,
    });
  });

  it('permanently purges only forgotten and unlocked assets while retaining a redacted audit receipt', () => {
    const asset = store.create({
      type: 'atom',
      level: 'L1',
      title: 'Sensitive obsolete note',
      content: 'This body must be removed with its versions.',
    });
    expect(() => store.purge(asset.id)).toThrow(/forgotten/i);
    store.forget(asset.id, 'user', 'No longer needed');

    const result = store.purge(asset.id, 'user', 'Permanent privacy request');
    expect(result).toMatchObject({ id: asset.id, purged: true });
    expect(store.get(asset.id)).toBeNull();
    expect(store.listVersions(asset.id)).toEqual([]);
    const receipt = store.listAudit(undefined, 10).find((event) => event.action === 'purge');
    expect(receipt).toMatchObject({
      assetId: null,
      actor: 'user',
      details: expect.objectContaining({
        purgedAssetId: asset.id,
        title: asset.title,
        reason: 'Permanent privacy request',
      }),
    });
    expect(JSON.stringify(receipt)).not.toContain(asset.content);
  });

  it('runs legacy migration atomically and only once', () => {
    const migrate = () =>
      store.runMigration('legacy-json-v1:test', ({ upsert }) => {
        upsert({
          externalKey: 'legacy:core:preferences.language',
          type: 'persona',
          level: 'L3',
          title: 'language',
          content: 'Chinese',
          actor: 'migration',
        });
        upsert({
          externalKey: 'legacy:session:s1',
          type: 'scenario',
          level: 'L2',
          title: 'Session one',
          content: 'A completed project decision.',
          workspaceKey: 'd:/workspace',
          scope: 'workspace',
          actor: 'migration',
        });
      });

    expect(migrate()).toMatchObject({ status: 'completed', imported: 2, skipped: 0 });
    expect(migrate()).toMatchObject({ status: 'completed', imported: 2, skipped: 0 });
    expect(store.list()).toHaveLength(2);
    expect(store.listVersions(store.getByExternalKey('legacy:session:s1')!.id)).toHaveLength(1);
  });

  it('rolls back asset writes when migration fails and remains retryable', () => {
    expect(() =>
      store.runMigration('legacy-json-v1:failure', ({ upsert }) => {
        upsert({
          externalKey: 'legacy:core:temporary',
          type: 'persona',
          level: 'L3',
          title: 'temporary',
          content: 'This must roll back.',
          actor: 'migration',
        });
        throw new Error('simulated migration failure');
      })
    ).toThrow('simulated migration failure');

    expect(store.list()).toHaveLength(0);
    expect(store.getMigration('legacy-json-v1:failure')).toMatchObject({ status: 'failed' });

    const retry = store.runMigration('legacy-json-v1:failure', ({ upsert }) => {
      upsert({
        externalKey: 'legacy:core:temporary',
        type: 'persona',
        level: 'L3',
        title: 'temporary',
        content: 'Retry succeeds.',
        actor: 'migration',
      });
    });
    expect(retry).toMatchObject({ status: 'completed', imported: 1 });
  });

  it('filters assets by workspace, level, scope, status, and search text', () => {
    store.create({
      type: 'atom',
      level: 'L1',
      title: 'Release constraint',
      content: 'Customer build must remain offline.',
      scope: 'workspace',
      workspaceKey: 'd:/customer',
    });
    store.create({
      type: 'persona',
      level: 'L3',
      title: 'Writing preference',
      content: 'Prefer Chinese.',
      scope: 'private',
    });

    expect(
      store.list({
        workspaceKey: 'd:/customer',
        levels: ['L1'],
        scopes: ['workspace'],
        statuses: ['active'],
        search: 'offline',
      })
    ).toHaveLength(1);
    expect(store.getOverview()).toMatchObject({ total: 2, active: 2 });
  });

  it('reopens a durable database without losing current state, versions, or audit history', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-asset-restart-'));
    const databasePath = path.join(directory, 'memory.sqlite');
    try {
      const firstDatabase = new Database(databasePath);
      firstDatabase.pragma('foreign_keys = ON');
      const firstStore = new MemoryAssetStore(firstDatabase);
      const asset = firstStore.create({
        id: 'restart-asset',
        type: 'atom',
        level: 'L1',
        title: 'Durable decision',
        content: 'Persist this across restart.',
      });
      firstStore.update(asset.id, { content: 'Persist version two across restart.' });
      firstStore.setLocked(asset.id, true);
      firstDatabase.close();

      const reopenedDatabase = new Database(databasePath);
      reopenedDatabase.pragma('foreign_keys = ON');
      const reopenedStore = new MemoryAssetStore(reopenedDatabase);
      expect(reopenedStore.get(asset.id)).toMatchObject({
        content: 'Persist version two across restart.',
        currentVersion: 3,
        locked: true,
      });
      expect(reopenedStore.listVersions(asset.id)).toHaveLength(3);
      expect(reopenedStore.listAudit(asset.id)).toHaveLength(3);
      reopenedDatabase.close();
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});
