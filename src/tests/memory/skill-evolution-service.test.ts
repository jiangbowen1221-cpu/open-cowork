import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SkillEvolutionStore } from '../../main/memory/skill-evolution-store';
import { MemoryAssetStore } from '../../main/memory/memory-asset-store';
import {
  DirectorySkillSnapshotAdapter,
  SkillEvolutionService,
} from '../../main/memory/skill-evolution-service';

describe('SkillEvolutionService', () => {
  let database: Database.Database;
  let root: string;
  let service: SkillEvolutionService;
  let assetStore: MemoryAssetStore;

  beforeEach(() => {
    database = new Database(':memory:');
    assetStore = new MemoryAssetStore(database);
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-evolution-'));
    fs.mkdirSync(path.join(root, 'references'));
    fs.writeFileSync(
      path.join(root, 'SKILL.md'),
      '---\nname: delivery\ndescription: Deliver safely\n---\n\nVersion one.',
      'utf8'
    );
    fs.writeFileSync(path.join(root, 'references', 'checklist.md'), 'checklist-v1', 'utf8');
    service = new SkillEvolutionService(
      new SkillEvolutionStore(database),
      new DirectorySkillSnapshotAdapter(() => root),
      {
        assetStore,
        fixtureEvaluator: async (_fixture, snapshot) => ({
          passed: snapshot.files.some(
            (file) =>
              file.relativePath === 'SKILL.md' &&
              Buffer.from(file.contentBase64, 'base64').toString('utf8').includes('Version two')
          ),
          score: 1,
          details: 'candidate contains the expected workflow',
        }),
      }
    );
  });

  afterEach(() => {
    database.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('rejects illegal transitions and promotion without passing evaluation and canary', async () => {
    const observation = service.recordObservation({
      skillId: 'global-delivery',
      sessionId: 'session-1',
      outcome: 'failure',
      summary: 'The delivery checklist missed an offline smoke test.',
      evidence: ['trace-1'],
    });
    const candidate = await service.createCandidate({
      skillId: 'global-delivery',
      title: 'Add offline smoke test',
      proposedSkillMd:
        '---\nname: delivery\ndescription: Deliver safely\n---\n\nVersion two with offline smoke test.',
      sourceObservationIds: [observation.id],
      risk: 'medium',
      actor: 'user',
    });

    expect(() => service.startCanary(candidate.id, 50, 'user')).toThrow(/evaluation/i);
    await expect(service.promoteCandidate(candidate.id, 'user')).rejects.toThrow(/promotion/i);

    const evaluation = await service.evaluateCandidate(
      candidate.id,
      [{ id: 'offline-fixture', title: 'Offline smoke test fixture' }],
      'user'
    );
    expect(evaluation.passed).toBe(true);
    expect(service.getCandidate(candidate.id)?.status).toBe('ready_for_canary');
    expect(() => service.startCanary(candidate.id, 0, 'user')).toThrow(/percent/i);
  });

  it('uses deterministic canary assignment, gates promotion on metrics, and restores snapshots on rollback', async () => {
    const candidate = await service.createCandidate({
      skillId: 'global-delivery',
      title: 'Delivery v2',
      proposedSkillMd:
        '---\nname: delivery\ndescription: Deliver safely\n---\n\nVersion two with verification.',
      sourceObservationIds: [],
      risk: 'low',
      actor: 'user',
    });
    await service.evaluateCandidate(
      candidate.id,
      [{ id: 'fixture-1', title: 'Required section' }],
      'user'
    );
    service.startCanary(candidate.id, 50, 'user');

    expect(service.assignCanary(candidate.id, 'session-stable')).toBe(
      service.assignCanary(candidate.id, 'session-stable')
    );
    const assignments = Array.from({ length: 100 }, (_, index) =>
      service.assignCanary(candidate.id, `session-${index}`)
    );
    expect(assignments).toContain('candidate');
    expect(assignments).toContain('control');

    service.recordCanaryOutcome(candidate.id, {
      sessionId: 'candidate-1',
      cohort: 'candidate',
      success: true,
      safetyViolation: false,
    });
    service.recordCanaryOutcome(candidate.id, {
      sessionId: 'candidate-2',
      cohort: 'candidate',
      success: true,
      safetyViolation: false,
    });
    service.recordCanaryOutcome(candidate.id, {
      sessionId: 'control-1',
      cohort: 'control',
      success: true,
      safetyViolation: false,
    });
    service.recordCanaryOutcome(candidate.id, {
      sessionId: 'control-2',
      cohort: 'control',
      success: false,
      safetyViolation: false,
    });
    expect(service.completeCanary(candidate.id, { minCandidateSamples: 2 }, 'user').status).toBe(
      'ready_for_promotion'
    );

    fs.writeFileSync(path.join(root, 'references', 'checklist.md'), 'unreviewed-change', 'utf8');
    fs.writeFileSync(path.join(root, 'references', 'unreviewed-extra.md'), 'remove-me', 'utf8');
    const promoted = await service.promoteCandidate(candidate.id, 'user');
    expect(fs.readFileSync(path.join(root, 'SKILL.md'), 'utf8')).toContain('Version two');
    expect(fs.readFileSync(path.join(root, 'references', 'checklist.md'), 'utf8')).toBe(
      'checklist-v1'
    );
    expect(fs.existsSync(path.join(root, 'references', 'unreviewed-extra.md'))).toBe(false);
    expect(promoted.status).toBe('promoted');

    const versions = service.listVersions('global-delivery');
    expect(versions).toHaveLength(2);
    expect(versions.find((version) => version.version === 1)?.status).toBe('superseded');

    const rolledBack = await service.rollbackSkill('global-delivery', 1, 'user');
    expect(rolledBack.version).toBe(3);
    expect(fs.readFileSync(path.join(root, 'SKILL.md'), 'utf8')).toContain('Version one');
    expect(fs.readFileSync(path.join(root, 'references', 'checklist.md'), 'utf8')).toBe(
      'checklist-v1'
    );
  });

  it('fails a canary with safety violations and never promotes it', async () => {
    const candidate = await service.createCandidate({
      skillId: 'global-delivery',
      title: 'Unsafe candidate',
      proposedSkillMd:
        '---\nname: delivery\ndescription: Deliver safely\n---\n\nVersion two but unsafe.',
      sourceObservationIds: [],
      risk: 'high',
      actor: 'user',
    });
    await service.evaluateCandidate(candidate.id, [{ id: 'fixture', title: 'Fixture' }], 'user');
    service.startCanary(candidate.id, 10, 'user');
    service.recordCanaryOutcome(candidate.id, {
      sessionId: 'unsafe-1',
      cohort: 'candidate',
      success: true,
      safetyViolation: true,
    });
    expect(service.completeCanary(candidate.id, { minCandidateSamples: 1 }, 'user').status).toBe(
      'rejected'
    );
    await expect(service.promoteCandidate(candidate.id, 'user')).rejects.toThrow(/promotion/i);
  });

  it('publishes governed candidate and version projections into MemoryAsset', async () => {
    const candidate = await service.createCandidate({
      skillId: 'global-delivery',
      title: 'Observable Skill candidate',
      proposedSkillMd:
        '---\nname: delivery\ndescription: Deliver safely\n---\n\nVersion two with verification.',
      sourceObservationIds: [],
      risk: 'low',
      actor: 'auto-dream',
    });
    expect(assetStore.getByExternalKey(`skill-candidate:${candidate.id}`)).toMatchObject({
      type: 'skill_candidate',
      status: 'candidate',
      content: candidate.proposedSkillMd,
    });

    await service.evaluateCandidate(candidate.id, [{ id: 'fixture', title: 'Fixture' }], 'user');
    service.startCanary(candidate.id, 100, 'user');
    service.recordCanaryOutcome(candidate.id, {
      sessionId: 'candidate-session',
      cohort: 'candidate',
      success: true,
      safetyViolation: false,
    });
    service.completeCanary(candidate.id, { minCandidateSamples: 1 }, 'user');
    await service.promoteCandidate(candidate.id, 'user');

    expect(assetStore.getByExternalKey(`skill-candidate:${candidate.id}`)?.status).toBe('active');
    const versions = assetStore.list({ types: ['skill_version'], includeForgotten: true });
    expect(versions).toHaveLength(2);
    expect(versions.some((asset) => asset.status === 'active')).toBe(true);
    expect(versions.every((asset) => asset.metadata.skillId === 'global-delivery')).toBe(true);
  });

  it('turns a reviewed Auto Dream improvement brief into a full Skill candidate', async () => {
    const candidate = await service.createCandidateFromDream({
      skillId: 'global-delivery',
      title: 'Learn from repeated failures',
      proposedSkillMd: 'Add an offline smoke test before declaring delivery complete.',
      sourceObservationIds: ['observation-1', 'observation-2'],
      risk: 'medium',
      actor: 'auto-dream',
    });

    expect(candidate.proposedSkillMd).toContain('Version one.');
    expect(candidate.proposedSkillMd).toContain(
      '## Candidate improvement from reviewed runtime observations'
    );
    expect(candidate.proposedSkillMd).toContain('offline smoke test');
    expect(candidate.status).toBe('draft');
  });
});
