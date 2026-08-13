import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MemoryAccessPolicy } from '../../main/memory/memory-access-policy';
import { MemoryAssetStore } from '../../main/memory/memory-asset-store';

describe('MV-E2E-001 memory user value journey', () => {
  const temporaryDirectories: string[] = [];

  afterEach(() => {
    for (const directory of temporaryDirectories.splice(0)) {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it('keeps a user preference global while project experience is traceable, correctable, isolatable, forgettable, and durable', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'memory-value-journey-'));
    temporaryDirectories.push(directory);
    const databasePath = path.join(directory, 'memory.sqlite');
    const projectA = path.join(directory, 'project-a').replace(/\\/g, '/');
    const projectB = path.join(directory, 'project-b').replace(/\\/g, '/');

    const firstDatabase = new Database(databasePath);
    firstDatabase.pragma('foreign_keys = ON');
    const store = new MemoryAssetStore(firstDatabase);
    const policy = new MemoryAccessPolicy({ listGrants: () => [] });

    const preference = store.create({
      externalKey: 'acceptance:preference:answer-style',
      type: 'persona',
      level: 'L3',
      scope: 'private',
      ownerId: 'local-user',
      title: '回答方式',
      content: '先给结论，再给原因；使用中文回答。',
      summary: '用户偏好直接、中文的产品级回答',
      confidence: 1,
      sourceRefs: [
        {
          kind: 'session',
          id: 'session-a1',
          sessionId: 'session-a1',
          label: '用户明确表达',
          excerpt: '所有产品建议先给结论，再给原因；使用中文回答。',
        },
      ],
      actor: 'user',
      changeReason: '用户明确保存偏好',
    });
    const decision = store.create({
      externalKey: 'acceptance:project-a:release-check',
      type: 'scenario',
      level: 'L2',
      scope: 'workspace',
      ownerId: 'local-user',
      workspaceKey: projectA,
      title: '项目 A 发布检查',
      content:
        '发布前运行 npm run release:check；如果报 E_LOCKED，先关闭残留 Electron 进程后重试。',
      summary: '项目 A 已验证的发布检查与 E_LOCKED 处理方法',
      confidence: 0.98,
      sourceRefs: [
        {
          kind: 'session',
          id: 'session-a1',
          sessionId: 'session-a1',
          label: '项目 A 首次排障',
          excerpt: 'release:check 通过，E_LOCKED 由残留 Electron 进程引起。',
        },
      ],
      actor: 'memory-ingestion',
      changeReason: '从成功任务结果提炼',
    });

    expect(store.get(decision.id)).toMatchObject({
      workspaceKey: projectA,
      currentVersion: 1,
      sourceRefs: [expect.objectContaining({ sessionId: 'session-a1' })],
    });
    expect(policy.canRead(preference, { userId: 'local-user', workspaceKey: projectB })).toBe(true);
    expect(
      policy.canRead(decision, { userId: 'project-a-member', workspaceKey: projectA })
    ).toBe(true);
    expect(
      policy.canRead(decision, { userId: 'project-b-member', workspaceKey: projectB })
    ).toBe(false);
    expect(store.list({ workspaceKey: projectB, search: 'release:check' })).toEqual([]);
    expect(store.list({ workspaceKey: projectA, search: 'release:check' })).toHaveLength(1);

    const correctedPreference = store.update(preference.id, {
      content: '先给三条要点，再展开；使用中文回答。',
      summary: '用户偏好先给三条要点，再用中文展开',
      actor: 'user',
      changeReason: '用户纠正回答结构',
    });
    expect(correctedPreference.currentVersion).toBe(2);
    expect(store.listVersions(preference.id).map((version) => version.content)).toEqual([
      '先给三条要点，再展开；使用中文回答。',
      '先给结论，再给原因；使用中文回答。',
    ]);

    store.setLocked(decision.id, true, 'user');
    expect(() =>
      store.update(decision.id, {
        content: '未经用户确认的替代命令',
        actor: 'auto-dream',
        changeReason: '自动整理尝试覆盖锁定事实',
      })
    ).toThrow(/locked/i);
    expect(store.get(decision.id)?.content).toContain('npm run release:check');

    store.setLocked(decision.id, false, 'user');
    store.forget(decision.id, 'user', '验证遗忘不会继续召回');
    expect(store.list({ workspaceKey: projectA, search: 'E_LOCKED' })).toEqual([]);
    expect(store.list({ workspaceKey: projectA, includeForgotten: true })).toEqual([
      expect.objectContaining({ id: decision.id, status: 'forgotten' }),
    ]);

    store.restore(decision.id, 'user');
    expect(store.list({ workspaceKey: projectA, search: 'E_LOCKED' })).toHaveLength(1);
    store.forget(decision.id, 'user', '用户要求永久清除');
    store.purge(decision.id, 'user', '用户输入精确标题确认永久清除');
    expect(store.get(decision.id)).toBeNull();
    expect(store.listVersions(decision.id)).toEqual([]);
    const purgeReceipt = store
      .listAudit(undefined, 50)
      .find((event) => event.action === 'purge');
    expect(purgeReceipt).toMatchObject({
      assetId: null,
      details: expect.objectContaining({ purgedAssetId: decision.id }),
    });
    expect(JSON.stringify(purgeReceipt)).not.toContain('E_LOCKED');

    firstDatabase.close();

    const reopenedDatabase = new Database(databasePath);
    reopenedDatabase.pragma('foreign_keys = ON');
    const reopenedStore = new MemoryAssetStore(reopenedDatabase);
    expect(reopenedStore.get(preference.id)).toMatchObject({
      content: '先给三条要点，再展开；使用中文回答。',
      currentVersion: 2,
    });
    expect(reopenedStore.get(decision.id)).toBeNull();
    expect(reopenedStore.listAudit(undefined, 50).some((event) => event.action === 'purge')).toBe(
      true
    );
    reopenedDatabase.close();
  });
});
