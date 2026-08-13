import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { MemoryAsset, MemoryAssetOverview } from '../src/shared/memory-contracts';
import { MemoryCenterView } from '../src/renderer/components/memory/MemoryCenter';

const overview: MemoryAssetOverview = {
  total: 1,
  active: 1,
  candidate: 0,
  locked: 1,
  forgotten: 0,
  expired: 0,
  byLevel: { L0: 0, L1: 0, L2: 0, L3: 1 },
  byType: { persona: 1 },
  byScope: { private: 1 },
  latestUpdatedAt: 1_786_032_000_000,
};

const asset: MemoryAsset = {
  id: 'asset-1',
  externalKey: 'manual:response-style',
  type: 'persona',
  level: 'L3',
  scope: 'private',
  ownerId: 'local-user',
  workspaceKey: null,
  agentId: null,
  status: 'active',
  title: '回答风格',
  content: '使用直接、产品级的中文。',
  summary: '偏好直接的中文表达',
  confidence: 0.92,
  sensitivity: 'internal',
  validFrom: null,
  validTo: null,
  sourceRefs: [
    {
      kind: 'session',
      id: 'session-1',
      label: '产品讨论',
      sessionId: 'session-1',
      excerpt: '请直接一点说明。',
    },
  ],
  tags: ['偏好'],
  metadata: {},
  currentVersion: 2,
  contentHash: 'hash',
  locked: true,
  createdAt: 1_786_032_000_000,
  updatedAt: 1_786_032_000_000,
  lastUsedAt: null,
  forgottenAt: null,
  supersededBy: null,
};

const callbacks = {
  onSectionChange: vi.fn(),
  onSelectAsset: vi.fn(),
  onSearchChange: vi.fn(),
  onCreate: vi.fn(),
  onEdit: vi.fn(),
  onToggleLock: vi.fn(),
  onForget: vi.fn(),
  onRestore: vi.fn(),
  onPurge: vi.fn(),
  onRollback: vi.fn(),
  onRetry: vi.fn(),
  onRunDream: vi.fn(),
  onReviewDream: vi.fn(),
};

describe('MemoryCenterView', () => {
  it('renders a stable skeleton while memory assets are loading', () => {
    const html = renderToStaticMarkup(
      <MemoryCenterView
        state="loading"
        section="overview"
        overview={null}
        assets={[]}
        selectedAsset={null}
        versions={[]}
        dreamRuns={[]}
        dreamCandidates={[]}
        dreamBusy={false}
        search=""
        {...callbacks}
      />
    );
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('data-memory-state="loading"');
  });

  it('renders an actionable empty state without fake metrics', () => {
    const html = renderToStaticMarkup(
      <MemoryCenterView
        state="ready"
        section="my-memory"
        overview={{ ...overview, total: 0, active: 0, locked: 0, byType: {}, byScope: {} }}
        assets={[]}
        selectedAsset={null}
        versions={[]}
        dreamRuns={[]}
        dreamCandidates={[]}
        dreamBusy={false}
        search=""
        {...callbacks}
      />
    );
    expect(html).toContain('还没有可管理的记忆');
    expect(html).toContain('新建记忆');
    expect(html).not.toContain('data-memory-asset=');
  });

  it('renders a recoverable error state', () => {
    const html = renderToStaticMarkup(
      <MemoryCenterView
        state="error"
        error="数据库暂时不可用"
        section="overview"
        overview={null}
        assets={[]}
        selectedAsset={null}
        versions={[]}
        dreamRuns={[]}
        dreamCandidates={[]}
        dreamBusy={false}
        search=""
        {...callbacks}
      />
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('数据库暂时不可用');
    expect(html).toContain('重新加载');
  });

  it('shows six product sections and complete asset provenance and lifecycle actions', () => {
    const html = renderToStaticMarkup(
      <MemoryCenterView
        state="ready"
        section="my-memory"
        overview={overview}
        assets={[asset]}
        selectedAsset={asset}
        versions={[
          {
            id: 'version-2',
            assetId: asset.id,
            version: 2,
            title: asset.title,
            content: asset.content,
            summary: asset.summary,
            sourceRefs: asset.sourceRefs,
            metadata: {},
            changeReason: '用户确认',
            actor: 'user',
            contentHash: asset.contentHash,
            createdAt: asset.updatedAt,
          },
        ]}
        dreamRuns={[]}
        dreamCandidates={[]}
        dreamBusy={false}
        search=""
        {...callbacks}
      />
    );

    for (const label of [
      '总览',
      '我的记忆',
      '项目经验',
      'Agent 工作室',
      'Skill 进化',
      '治理与审计',
    ]) {
      expect(html).toContain(label);
    }
    expect(html).toContain('data-memory-asset="asset-1"');
    expect(html).toContain('回答风格');
    expect(html).toContain('产品讨论');
    expect(html).toContain('请直接一点说明。');
    expect(html).toContain('编辑');
    expect(html).toContain('解锁');
    expect(html).toContain('遗忘');
    expect(html).toContain('版本 2');
    expect(html).toContain('回滚到此版本');
  });

  it('renders ACL, sync, Auto Dream, and graph governance as a first-class section', () => {
    const html = renderToStaticMarkup(
      <MemoryCenterView
        state="ready"
        section="audit"
        overview={overview}
        assets={[asset]}
        selectedAsset={asset}
        versions={[]}
        dreamRuns={[]}
        dreamCandidates={[]}
        dreamBusy={false}
        search=""
        {...callbacks}
      />
    );

    expect(html).toContain('data-memory-governance');
    expect(html).toContain('自动整理与外部服务');
    expect(html).toContain('同步状态与冲突');
    expect(html).toContain('导出');
    expect(html).toContain('导入');
    expect(html).toContain('知识图谱查询');
    expect(html).toContain('单条记忆授权');
  });
});
