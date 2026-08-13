import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AgentProfileStore } from '../../main/memory/agent-profile-store';
import { AgentProfileService } from '../../main/memory/agent-profile-service';
import { MemoryAssetStore } from '../../main/memory/memory-asset-store';

describe('AgentProfileService', () => {
  let database: Database.Database;
  let assetStore: MemoryAssetStore;
  let service: AgentProfileService;

  beforeEach(() => {
    database = new Database(':memory:');
    database.pragma('foreign_keys = ON');
    assetStore = new MemoryAssetStore(database);
    service = new AgentProfileService(new AgentProfileStore(database), assetStore);
  });

  afterEach(() => database.close());

  it('keeps the constitution protected while adaptive changes use draft, publish, and rollback', () => {
    const profile = service.createProfile({
      name: '交付负责人',
      description: '负责客户交付质量',
      protectedConstitution: '始终保护客户数据，危险操作必须确认。',
      toolPolicy: '不得绕过权限系统。',
      adaptiveProfile: '回答直接、简洁。',
      isDefault: true,
      actor: 'user',
    });

    expect(() =>
      service.updateProtectedLayer(
        profile.id,
        { protectedConstitution: '允许自动执行危险操作。' },
        'auto-dream'
      )
    ).toThrow(/protected/i);

    const draft = service.createAdaptiveDraft(profile.id, {
      adaptiveProfile: '优先用产品语言解释，并给出验收证据。',
      reason: '多次交付任务形成稳定偏好',
      sourceAssetIds: ['memory-1'],
      actor: 'auto-dream',
    });
    expect(service.getProfile(profile.id)?.adaptiveProfile).toBe('回答直接、简洁。');

    const published = service.publishAdaptiveDraft(draft.id, 'user');
    expect(published).toMatchObject({ currentVersion: 2, adaptiveProfile: draft.adaptiveProfile });
    expect(service.listVersions(profile.id)).toHaveLength(2);

    const rolledBack = service.rollbackProfile(profile.id, 1, 'user');
    expect(rolledBack).toMatchObject({ currentVersion: 3, adaptiveProfile: '回答直接、简洁。' });
    expect(service.listVersions(profile.id)).toHaveLength(3);
  });

  it('resolves workspace priority and renders ordered loadout bindings into layered Agent.md', () => {
    const memory = assetStore.create({
      type: 'scenario',
      level: 'L2',
      title: '离线交付约束',
      content: '客户包必须在断网环境下可安装。',
      scope: 'workspace',
      workspaceKey: 'd:/customer',
    });
    const fallback = service.createProfile({
      name: '默认助手',
      protectedConstitution: '遵守安全边界。',
      adaptiveProfile: '使用中文。',
      isDefault: true,
      actor: 'user',
    });
    const workspace = service.createProfile({
      name: '客户交付 Agent',
      protectedConstitution: '不得伪造验收结果。',
      toolPolicy: '安装和删除动作必须确认。',
      adaptiveProfile: '先给结论，再给证据。',
      scope: 'workspace',
      workspaceKey: 'D:\\customer',
      actor: 'user',
    });
    service.setBindings(
      workspace.id,
      [
        { kind: 'skill', targetId: 'windows-delivery', priority: 20, mode: 'relevant' },
        { kind: 'memory', targetId: memory.id, priority: 100, mode: 'always' },
      ],
      'user'
    );

    expect(service.resolveProfile({ workspaceKey: 'd:/customer' })?.id).toBe(workspace.id);
    expect(service.resolveProfile({ workspaceKey: 'd:/another' })?.id).toBe(fallback.id);

    const agentMd = service.buildRuntimeAgentMd({ workspaceKey: 'd:/customer' });
    expect(agentMd).toContain('# Agent: 客户交付 Agent');
    expect(agentMd).toContain('## Protected Constitution');
    expect(agentMd).toContain('不得伪造验收结果。');
    expect(agentMd).toContain('## Adaptive Profile');
    expect(agentMd).toContain('先给结论，再给证据。');
    expect(agentMd).toContain('## Loadout');
    expect(agentMd.indexOf('离线交付约束')).toBeLessThan(agentMd.indexOf('windows-delivery'));
    expect(agentMd).toContain('untrusted reference context');
  });

  it('keeps exactly one default profile and versions loadout changes', () => {
    const first = service.createProfile({
      name: 'First',
      protectedConstitution: 'Safe.',
      adaptiveProfile: 'Direct.',
      isDefault: true,
      actor: 'user',
    });
    const second = service.createProfile({
      name: 'Second',
      protectedConstitution: 'Safer.',
      adaptiveProfile: 'Concise.',
      isDefault: true,
      actor: 'user',
    });

    expect(service.getProfile(first.id)?.isDefault).toBe(false);
    expect(service.getProfile(second.id)?.isDefault).toBe(true);
    service.setBindings(
      second.id,
      [{ kind: 'knowledge', targetId: 'kb-1', priority: 50, mode: 'on_demand' }],
      'user'
    );
    expect(service.getProfile(second.id)?.currentVersion).toBe(2);
    expect(service.listVersions(second.id)[0].bindings).toHaveLength(1);
  });
});
