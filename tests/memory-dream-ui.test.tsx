import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { MemoryDreamCandidate, MemoryDreamRun } from '../src/shared/memory-contracts';
import { MemoryDreamPanel } from '../src/renderer/components/memory/MemoryDreamPanel';

const run: MemoryDreamRun = {
  id: 'run-1',
  trigger: 'manual',
  status: 'completed',
  workspaceKey: null,
  stats: {
    scanned: 12,
    expired: 1,
    protectedSkipped: 1,
    candidatesCreated: 2,
    candidatesReused: 0,
    autoApplied: 1,
  },
  error: null,
  startedAt: 1_786_032_000_000,
  completedAt: 1_786_032_001_000,
};

const candidate: MemoryDreamCandidate = {
  id: 'candidate-1',
  runId: run.id,
  fingerprint: 'fingerprint',
  kind: 'conflict',
  status: 'pending',
  risk: 'high',
  requiresReview: true,
  title: '交付模式冲突',
  content: '离线授权 / 在线授权',
  reason: '同一事实存在两个互斥版本',
  confidence: 0.88,
  sourceAssetIds: ['asset-1', 'asset-2'],
  targetAssetId: 'asset-2',
  proposedType: 'atom',
  proposedLevel: 'L1',
  proposedScope: 'workspace',
  workspaceKey: 'd:/customer',
  agentId: null,
  metadata: { factKey: 'delivery.mode' },
  reviewedBy: null,
  reviewedAt: null,
  reviewNote: null,
  appliedAssetId: null,
  createdAt: run.startedAt,
  updatedAt: run.startedAt,
};

describe('MemoryDreamPanel', () => {
  it('shows a runnable, explainable review queue with safe actions', () => {
    const html = renderToStaticMarkup(
      <MemoryDreamPanel
        busy={false}
        runs={[run]}
        candidates={[candidate]}
        onRun={vi.fn()}
        onReview={vi.fn()}
      />
    );

    expect(html).toContain('Auto Dream');
    expect(html).toContain('立即整理');
    expect(html).toContain('已扫描 12 条');
    expect(html).toContain('交付模式冲突');
    expect(html).toContain('高风险');
    expect(html).toContain('查看 2 条来源');
    expect(html).toContain('批准');
    expect(html).toContain('拒绝');
    expect(html).toContain('冲突候选必须填写裁决内容');
  });

  it('renders a calm empty queue and disables duplicate runs while busy', () => {
    const html = renderToStaticMarkup(
      <MemoryDreamPanel
        busy
        runs={[]}
        candidates={[]}
        onRun={vi.fn()}
        onReview={vi.fn()}
      />
    );

    expect(html).toContain('正在整理');
    expect(html).toContain('当前没有待审核候选');
    expect(html).toContain('disabled=""');
  });
});
