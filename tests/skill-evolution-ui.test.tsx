import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type {
  SkillCandidate,
  SkillCanaryMetrics,
  SkillEvaluation,
  SkillObservation,
  SkillVersion,
} from '../src/shared/memory-contracts';
import { SkillEvolutionView } from '../src/renderer/components/memory/SkillEvolutionPanel';

const snapshot = {
  skillId: 'global-delivery',
  files: [{ relativePath: 'SKILL.md', contentBase64: 'dmVyc2lvbiAy' }],
  hash: 'hash',
  createdAt: 1,
};

const candidate: SkillCandidate = {
  id: 'candidate-1',
  skillId: 'global-delivery',
  title: '补充离线验收步骤',
  proposedSkillMd: 'Version two with offline verification.',
  baseSnapshot: snapshot,
  proposedSnapshot: snapshot,
  sourceObservationIds: ['observation-1'],
  risk: 'medium',
  status: 'ready_for_canary',
  evaluationPassed: true,
  canaryPercent: 0,
  createdBy: 'user',
  createdAt: 1,
  updatedAt: 2,
  promotedVersionId: null,
};

const evaluation: SkillEvaluation = {
  id: 'evaluation-1',
  candidateId: candidate.id,
  passed: true,
  score: 0.95,
  results: [{ fixtureId: 'offline', passed: true, score: 0.95, details: '离线验收步骤存在' }],
  actor: 'user',
  createdAt: 2,
};

const observation: SkillObservation = {
  id: 'observation-1',
  skillId: candidate.skillId,
  sessionId: 'session-1',
  outcome: 'failure',
  summary: '遗漏离线安装验证',
  evidence: ['trace-1'],
  metadata: {},
  createdAt: 1,
};

const version: SkillVersion = {
  id: 'version-1',
  skillId: candidate.skillId,
  version: 1,
  status: 'superseded',
  snapshot,
  candidateId: null,
  changeReason: '初始版本',
  actor: 'user',
  createdAt: 1,
};

const metrics: SkillCanaryMetrics = {
  candidateSamples: 8,
  controlSamples: 8,
  candidateSuccessRate: 0.88,
  controlSuccessRate: 0.75,
  safetyViolations: 0,
};

const callbacks = {
  onSelect: vi.fn(),
  onCreate: vi.fn(),
  onEvaluate: vi.fn(),
  onStartCanary: vi.fn(),
  onCompleteCanary: vi.fn(),
  onPromote: vi.fn(),
  onRollback: vi.fn(),
  onRetry: vi.fn(),
};

describe('SkillEvolutionView', () => {
  it('shows evidence, evaluation, canary gates, promotion, and rollback', () => {
    const html = renderToStaticMarkup(
      <SkillEvolutionView
        state="ready"
        candidates={[candidate]}
        selected={candidate}
        observations={[observation]}
        evaluations={[evaluation]}
        metrics={metrics}
        versions={[version]}
        busy={false}
        {...callbacks}
      />
    );

    expect(html).toContain('Skill 进化');
    expect(html).toContain('补充离线验收步骤');
    expect(html).toContain('来源证据');
    expect(html).toContain('遗漏离线安装验证');
    expect(html).toContain('评测通过');
    expect(html).toContain('95%');
    expect(html).toContain('启动灰度');
    expect(html).toContain('候选成功率');
    expect(html).toContain('88%');
    expect(html).toContain('正式发布');
    expect(html).toContain('版本 1');
    expect(html).toContain('回滚到此版本');
  });

  it('shows the candidate creation action in an empty state', () => {
    const html = renderToStaticMarkup(
      <SkillEvolutionView
        state="ready"
        candidates={[]}
        selected={null}
        observations={[]}
        evaluations={[]}
        metrics={null}
        versions={[]}
        busy={false}
        {...callbacks}
      />
    );
    expect(html).toContain('还没有 Skill 候选');
    expect(html).toContain('创建候选');
  });
});
