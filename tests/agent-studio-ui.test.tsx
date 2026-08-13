import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type {
  AgentAdaptiveDraft,
  AgentProfile,
  AgentProfileVersion,
} from '../src/shared/memory-contracts';
import { AgentStudioView } from '../src/renderer/components/memory/AgentStudio';

const profile: AgentProfile = {
  id: 'agent-1',
  name: '客户交付 Agent',
  description: '负责客户侧交付和验收',
  protectedConstitution: '不得伪造验收结果。',
  toolPolicy: '安装与删除必须确认。',
  adaptiveProfile: '先给结论，再给证据。',
  scope: 'workspace',
  workspaceKey: 'd:/customer',
  isDefault: true,
  status: 'active',
  currentVersion: 2,
  contentHash: 'hash',
  bindings: [
    {
      id: 'binding-1',
      agentId: 'agent-1',
      kind: 'memory',
      targetId: 'memory-1',
      priority: 100,
      mode: 'always',
      enabled: true,
      createdAt: 1,
      updatedAt: 1,
    },
  ],
  createdAt: 1,
  updatedAt: 2,
};

const version: AgentProfileVersion = {
  id: 'version-2',
  agentId: profile.id,
  version: 2,
  name: profile.name,
  description: profile.description,
  protectedConstitution: profile.protectedConstitution,
  toolPolicy: profile.toolPolicy,
  adaptiveProfile: profile.adaptiveProfile,
  scope: profile.scope,
  workspaceKey: profile.workspaceKey,
  isDefault: true,
  status: 'active',
  bindings: profile.bindings,
  changeReason: '发布自适应草案',
  actor: 'user',
  contentHash: profile.contentHash,
  createdAt: 2,
};

const draft: AgentAdaptiveDraft = {
  id: 'draft-1',
  agentId: profile.id,
  baseVersion: 2,
  adaptiveProfile: '先给结论，再给可点击的验收证据。',
  reason: 'Auto Dream 发现稳定交付偏好',
  sourceAssetIds: ['memory-1'],
  status: 'draft',
  actor: 'auto-dream',
  reviewedBy: null,
  reviewedAt: null,
  createdAt: 3,
  updatedAt: 3,
};

const callbacks = {
  onSelect: vi.fn(),
  onCreate: vi.fn(),
  onSaveProtected: vi.fn(),
  onSaveMetadata: vi.fn(),
  onCreateDraft: vi.fn(),
  onPublishDraft: vi.fn(),
  onRejectDraft: vi.fn(),
  onSaveBindings: vi.fn(),
  onRollback: vi.fn(),
  onRetry: vi.fn(),
};

describe('AgentStudioView', () => {
  it('shows a safe layered editor, draft review, loadout, preview, and rollback history', () => {
    const html = renderToStaticMarkup(
      <AgentStudioView
        state="ready"
        profiles={[profile]}
        selected={profile}
        versions={[version]}
        drafts={[draft]}
        preview="# Agent: 客户交付 Agent"
        {...callbacks}
      />
    );

    expect(html).toContain('Agent 工作室');
    expect(html).toContain('受保护宪法');
    expect(html).toContain('Auto Dream 无权修改');
    expect(html).toContain('自适应画像');
    expect(html).toContain('草案对比');
    expect(html).toContain('批准发布');
    expect(html).toContain('拒绝草案');
    expect(html).toContain('Loadout 装配');
    expect(html).toContain('memory-1');
    expect(html).toContain('Agent.md 运行预览');
    expect(html).toContain('# Agent: 客户交付 Agent');
    expect(html).toContain('版本 2');
    expect(html).toContain('回滚到此版本');
  });

  it('shows an actionable empty state', () => {
    const html = renderToStaticMarkup(
      <AgentStudioView
        state="ready"
        profiles={[]}
        selected={null}
        versions={[]}
        drafts={[]}
        preview=""
        {...callbacks}
      />
    );
    expect(html).toContain('还没有 Agent');
    expect(html).toContain('创建第一个 Agent');
  });
});
