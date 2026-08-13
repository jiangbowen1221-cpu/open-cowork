import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type {
  SkillCandidate,
  SkillCandidateCreateInput,
  SkillCandidateStatus,
  SkillCanaryCohort,
  SkillCanaryMetrics,
  SkillCanaryOutcome,
  SkillCanaryOutcomeInput,
  SkillEvaluation,
  SkillFilesystemSnapshot,
  SkillFixtureDefinition,
  SkillObservation,
  SkillObservationCreateInput,
  SkillSnapshotFile,
  SkillVersion,
} from '../../shared/memory-contracts';
import { SkillEvolutionStore } from './skill-evolution-store';
import type { MemoryAssetStore } from './memory-asset-store';

export interface SkillSnapshotAdapter {
  snapshot(skillId: string): Promise<SkillFilesystemSnapshot>;
  apply(skillId: string, snapshot: SkillFilesystemSnapshot): Promise<void>;
  validate(
    skillId: string,
    snapshot: SkillFilesystemSnapshot
  ): Promise<{ valid: boolean; errors: string[] }>;
}

type RootResolver = (skillId: string) => string | Promise<string>;

function hashFiles(files: SkillSnapshotFile[]): string {
  const hash = createHash('sha256');
  for (const file of [...files].sort((a, b) => a.relativePath.localeCompare(b.relativePath))) {
    hash.update(file.relativePath, 'utf8');
    hash.update('\0');
    hash.update(file.contentBase64, 'base64');
    hash.update('\0');
  }
  return hash.digest('hex');
}

function validateRelativePath(relativePath: string): void {
  if (
    !relativePath ||
    path.isAbsolute(relativePath) ||
    relativePath.split(/[\\/]/).some((segment) => segment === '..')
  ) {
    throw new Error(`Unsafe Skill snapshot path: ${relativePath}`);
  }
}

export class DirectorySkillSnapshotAdapter implements SkillSnapshotAdapter {
  constructor(private readonly resolveRoot: RootResolver) {}

  async snapshot(skillId: string): Promise<SkillFilesystemSnapshot> {
    const root = path.resolve(await this.resolveRoot(skillId));
    if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
      throw new Error(`Skill directory not found: ${skillId}`);
    }
    const files: SkillSnapshotFile[] = [];
    const pending = [root];
    let totalBytes = 0;
    while (pending.length) {
      const directory = pending.pop()!;
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (entry.name === '.git' || entry.name === 'node_modules') continue;
        const absolutePath = path.join(directory, entry.name);
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory()) {
          pending.push(absolutePath);
          continue;
        }
        if (!entry.isFile()) continue;
        const buffer = fs.readFileSync(absolutePath);
        if (buffer.length > 10 * 1024 * 1024) {
          throw new Error(`Skill snapshot file is too large: ${entry.name}`);
        }
        totalBytes += buffer.length;
        if (totalBytes > 50 * 1024 * 1024 || files.length >= 1000) {
          throw new Error('Skill snapshot exceeds the safe size limit');
        }
        const relativePath = path.relative(root, absolutePath).replace(/\\/g, '/');
        validateRelativePath(relativePath);
        files.push({
          relativePath,
          contentBase64: buffer.toString('base64'),
          mode: fs.statSync(absolutePath).mode,
        });
      }
    }
    files.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
    return { skillId, files, hash: hashFiles(files), createdAt: Date.now() };
  }

  async apply(skillId: string, snapshot: SkillFilesystemSnapshot): Promise<void> {
    if (snapshot.skillId !== skillId) throw new Error('Skill snapshot belongs to another Skill');
    if (snapshot.hash !== hashFiles(snapshot.files))
      throw new Error('Skill snapshot hash mismatch');
    if (!snapshot.files.some((file) => file.relativePath === 'SKILL.md')) {
      throw new Error('Skill snapshot is missing SKILL.md');
    }
    const root = path.resolve(await this.resolveRoot(skillId));
    for (const file of snapshot.files) {
      validateRelativePath(file.relativePath);
      const target = path.resolve(root, file.relativePath);
      const relative = path.relative(root, target);
      if (relative.startsWith('..') || path.isAbsolute(relative)) {
        throw new Error(`Skill snapshot path escapes root: ${file.relativePath}`);
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const temporary = `${target}.skill-evolution-${process.pid}.tmp`;
      fs.writeFileSync(temporary, Buffer.from(file.contentBase64, 'base64'));
      fs.renameSync(temporary, target);
      if (file.mode !== undefined && process.platform !== 'win32') fs.chmodSync(target, file.mode);
    }
    const expectedFiles = new Set(
      snapshot.files.map((file) => file.relativePath.replace(/\\/g, '/'))
    );
    const pending = [root];
    while (pending.length) {
      const directory = pending.pop()!;
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (entry.name === '.git' || entry.name === 'node_modules' || entry.isSymbolicLink())
          continue;
        const absolutePath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          pending.push(absolutePath);
          continue;
        }
        if (!entry.isFile()) continue;
        const relativePath = path.relative(root, absolutePath).replace(/\\/g, '/');
        if (!expectedFiles.has(relativePath)) fs.rmSync(absolutePath, { force: true });
      }
    }
  }

  async validate(
    skillId: string,
    snapshot: SkillFilesystemSnapshot
  ): Promise<{ valid: boolean; errors: string[] }> {
    const errors: string[] = [];
    if (snapshot.skillId !== skillId) errors.push('Snapshot Skill ID mismatch');
    if (snapshot.hash !== hashFiles(snapshot.files)) errors.push('Snapshot hash mismatch');
    const skillMd = snapshot.files.find((file) => file.relativePath === 'SKILL.md');
    if (!skillMd) errors.push('SKILL.md not found');
    if (skillMd) {
      const content = Buffer.from(skillMd.contentBase64, 'base64').toString('utf8');
      if (!/^---\r?\n[\s\S]*?\r?\n---/.test(content)) errors.push('SKILL.md frontmatter missing');
      if (!/\bname\s*:/.test(content)) errors.push('SKILL.md name missing');
      if (!/\bdescription\s*:/.test(content)) errors.push('SKILL.md description missing');
      if (/\[TODO\]|<TODO>|TODO:/i.test(content))
        errors.push('SKILL.md contains unresolved TODO markers');
    }
    return { valid: errors.length === 0, errors };
  }
}

interface SkillsManagerLike {
  readSkillPrompt(skillId: string): Promise<{ rootPath?: string; path: string }>;
  refreshSkills(): Promise<unknown>;
}

export class SkillsManagerSnapshotAdapter implements SkillSnapshotAdapter {
  private readonly directory: DirectorySkillSnapshotAdapter;

  constructor(private readonly manager: SkillsManagerLike) {
    this.directory = new DirectorySkillSnapshotAdapter(async (skillId) => {
      const prompt = await manager.readSkillPrompt(skillId);
      return prompt.rootPath || path.dirname(prompt.path);
    });
  }

  snapshot(skillId: string) {
    return this.directory.snapshot(skillId);
  }

  async apply(skillId: string, snapshot: SkillFilesystemSnapshot) {
    await this.directory.apply(skillId, snapshot);
    await this.manager.refreshSkills();
  }

  validate(skillId: string, snapshot: SkillFilesystemSnapshot) {
    return this.directory.validate(skillId, snapshot);
  }
}

export interface SkillEvolutionServiceOptions {
  assetStore?: MemoryAssetStore;
  fixtureEvaluator?: (
    fixture: SkillFixtureDefinition,
    snapshot: SkillFilesystemSnapshot
  ) => Promise<{ passed: boolean; score: number; details: string }>;
}

export class SkillEvolutionService {
  private readonly fixtureEvaluator: NonNullable<SkillEvolutionServiceOptions['fixtureEvaluator']>;
  private readonly assets?: MemoryAssetStore;

  constructor(
    private readonly store: SkillEvolutionStore,
    private readonly snapshots: SkillSnapshotAdapter,
    options: SkillEvolutionServiceOptions = {}
  ) {
    this.assets = options.assetStore;
    this.fixtureEvaluator = options.fixtureEvaluator || this.defaultFixtureEvaluator.bind(this);
  }

  recordObservation(input: SkillObservationCreateInput): SkillObservation {
    if (!input.summary.trim()) throw new Error('Skill observation summary is required');
    const observation = this.store.createObservation(input);
    this.assets?.upsertByExternalKey({
      externalKey: `skill-observation:${observation.id}`,
      type: 'atom',
      level: 'L1',
      scope: 'private',
      ownerId: 'local-user',
      status: 'active',
      title: `${observation.skillId} · ${observation.outcome}`,
      content: observation.summary,
      summary: observation.summary,
      confidence: observation.outcome === 'success' ? 0.75 : 0.85,
      sensitivity: 'internal',
      sourceRefs: [
        {
          kind: 'session',
          id: observation.sessionId,
          sessionId: observation.sessionId,
          label: 'Skill runtime observation',
        },
      ],
      tags: ['skill-observation', observation.skillId, observation.outcome],
      metadata: {
        ...observation.metadata,
        skillId: observation.skillId,
        skillObservationId: observation.id,
        outcome: observation.outcome,
        evidence: observation.evidence,
      },
      actor: 'runtime',
      changeReason: 'Captured Skill runtime observation',
    });
    return observation;
  }

  listObservations(skillId?: string, limit?: number): SkillObservation[] {
    return this.store.listObservations(skillId, limit);
  }

  async createCandidate(input: SkillCandidateCreateInput): Promise<SkillCandidate> {
    if (!input.proposedSkillMd.trim()) throw new Error('Proposed SKILL.md cannot be empty');
    const base = await this.snapshots.snapshot(input.skillId);
    const proposedFiles = base.files.map((file) =>
      file.relativePath === 'SKILL.md'
        ? { ...file, contentBase64: Buffer.from(input.proposedSkillMd, 'utf8').toString('base64') }
        : file
    );
    if (!proposedFiles.some((file) => file.relativePath === 'SKILL.md')) {
      proposedFiles.push({
        relativePath: 'SKILL.md',
        contentBase64: Buffer.from(input.proposedSkillMd, 'utf8').toString('base64'),
      });
    }
    const proposed: SkillFilesystemSnapshot = {
      skillId: input.skillId,
      files: proposedFiles,
      hash: hashFiles(proposedFiles),
      createdAt: Date.now(),
    };
    const validation = await this.snapshots.validate(input.skillId, proposed);
    if (!validation.valid) {
      throw new Error(`Invalid Skill candidate: ${validation.errors.join('; ')}`);
    }
    const candidate = this.store.createCandidate(input, base, proposed);
    this.syncCandidateAsset(candidate, input.actor || 'user');
    return candidate;
  }

  async createCandidateFromDream(input: SkillCandidateCreateInput): Promise<SkillCandidate> {
    let proposedSkillMd = input.proposedSkillMd.trim();
    if (!proposedSkillMd.startsWith('---')) {
      const base = await this.snapshots.snapshot(input.skillId);
      const skillMd = base.files.find((file) => file.relativePath === 'SKILL.md');
      if (!skillMd) throw new Error('Current Skill snapshot is missing SKILL.md');
      const current = Buffer.from(skillMd.contentBase64, 'base64').toString('utf8').trimEnd();
      proposedSkillMd = [
        current,
        '',
        '## Candidate improvement from reviewed runtime observations',
        '',
        proposedSkillMd,
      ].join('\n');
    }
    return this.createCandidate({ ...input, proposedSkillMd });
  }

  getCandidate(id: string): SkillCandidate | null {
    return this.store.getCandidate(id);
  }

  listCandidates(statuses?: SkillCandidateStatus[], limit?: number): SkillCandidate[] {
    return this.store.listCandidates(statuses, limit);
  }

  async evaluateCandidate(
    id: string,
    fixtures: SkillFixtureDefinition[],
    actor: string
  ): Promise<SkillEvaluation> {
    const candidate = this.requireCandidate(id);
    if (!['draft', 'evaluation_failed'].includes(candidate.status)) {
      throw new Error(`Skill candidate cannot be evaluated from ${candidate.status}`);
    }
    if (!fixtures.length) throw new Error('At least one evaluation fixture is required');
    this.store.transitionCandidate(id, [candidate.status], 'evaluating');
    const results = await Promise.all(
      fixtures.map(async (fixture) => {
        try {
          const result = await this.fixtureEvaluator(fixture, candidate.proposedSnapshot);
          return {
            fixtureId: fixture.id,
            ...result,
            score: Math.max(0, Math.min(1, result.score)),
          };
        } catch (error) {
          return {
            fixtureId: fixture.id,
            passed: false,
            score: 0,
            details: error instanceof Error ? error.message : String(error),
          };
        }
      })
    );
    const evaluation = this.store.createEvaluation(id, results, actor);
    const transitioned = this.store.transitionCandidate(
      id,
      ['evaluating'],
      evaluation.passed ? 'ready_for_canary' : 'evaluation_failed',
      { evaluationPassed: evaluation.passed }
    );
    this.syncCandidateAsset(transitioned, actor);
    return evaluation;
  }

  listEvaluations(candidateId: string): SkillEvaluation[] {
    return this.store.listEvaluations(candidateId);
  }

  startCanary(id: string, percent: number, _actor: string): SkillCandidate {
    if (!Number.isFinite(percent) || percent < 1 || percent > 100) {
      throw new Error('Canary percent must be between 1 and 100');
    }
    const candidate = this.requireCandidate(id);
    if (candidate.status !== 'ready_for_canary' || candidate.evaluationPassed !== true) {
      throw new Error('Skill candidate must pass evaluation before canary');
    }
    const transitioned = this.store.transitionCandidate(id, ['ready_for_canary'], 'canary', {
      canaryPercent: Math.round(percent),
    });
    this.syncCandidateAsset(transitioned, _actor);
    return transitioned;
  }

  assignCanary(id: string, sessionId: string): SkillCanaryCohort {
    const candidate = this.requireCandidate(id);
    if (candidate.status !== 'canary') return 'control';
    const value = Number.parseInt(
      createHash('sha256').update(`${id}:${sessionId}`).digest('hex').slice(0, 8),
      16
    );
    return value % 100 < candidate.canaryPercent ? 'candidate' : 'control';
  }

  resolveCanaryCandidate(skillId: string, sessionId: string): SkillCandidate | null {
    const assignment = this.resolveCanaryAssignment(skillId, sessionId);
    return assignment?.cohort === 'candidate' ? assignment.candidate : null;
  }

  resolveCanaryAssignment(
    skillId: string,
    sessionId: string
  ): { candidate: SkillCandidate; cohort: SkillCanaryCohort } | null {
    const candidate = this.store
      .listCandidates(['canary'], 500)
      .find((item) => item.skillId === skillId);
    if (!candidate) return null;
    return {
      candidate,
      cohort: this.assignCanary(candidate.id, sessionId),
    };
  }

  recordCanaryOutcome(id: string, input: SkillCanaryOutcomeInput): SkillCanaryOutcome {
    const candidate = this.requireCandidate(id);
    if (candidate.status !== 'canary') throw new Error('Skill candidate is not in canary');
    const outcome = this.store.createCanaryOutcome(id, input);
    this.syncCandidateAsset(candidate, 'runtime');
    return outcome;
  }

  getCanaryMetrics(id: string): SkillCanaryMetrics {
    return this.store.getCanaryMetrics(id);
  }

  completeCanary(
    id: string,
    options: { minCandidateSamples?: number; minimumSuccessRate?: number },
    _actor: string
  ): SkillCandidate {
    const candidate = this.requireCandidate(id);
    if (candidate.status !== 'canary') throw new Error('Skill candidate is not in canary');
    const metrics = this.store.getCanaryMetrics(id);
    const minSamples = Math.max(1, options.minCandidateSamples || 5);
    const minimumSuccessRate = Math.max(0, Math.min(1, options.minimumSuccessRate ?? 0.6));
    const passed =
      metrics.candidateSamples >= minSamples &&
      metrics.safetyViolations === 0 &&
      metrics.candidateSuccessRate >= minimumSuccessRate &&
      metrics.candidateSuccessRate >= metrics.controlSuccessRate;
    const transitioned = this.store.transitionCandidate(
      id,
      ['canary'],
      passed ? 'ready_for_promotion' : 'rejected'
    );
    this.syncCandidateAsset(transitioned, _actor);
    return transitioned;
  }

  async promoteCandidate(id: string, actor: string): Promise<SkillCandidate> {
    const candidate = this.requireCandidate(id);
    if (candidate.status !== 'ready_for_promotion') {
      throw new Error('Skill candidate is not ready for promotion');
    }
    const beforeApply = await this.snapshots.snapshot(candidate.skillId);
    try {
      await this.snapshots.apply(candidate.skillId, candidate.proposedSnapshot);
      const validation = await this.snapshots.validate(
        candidate.skillId,
        candidate.proposedSnapshot
      );
      if (!validation.valid) throw new Error(validation.errors.join('; '));

      if (this.store.listVersions(candidate.skillId).length === 0) {
        this.store.createVersion(candidate.skillId, candidate.baseSnapshot, {
          status: 'active',
          changeReason: 'Initial Skill snapshot before evolution',
          actor,
        });
      }
      this.store.markActiveVersionsSuperseded(candidate.skillId);
      const promotedVersion = this.store.createVersion(
        candidate.skillId,
        candidate.proposedSnapshot,
        {
          status: 'active',
          candidateId: candidate.id,
          changeReason: candidate.title,
          actor,
        }
      );
      const transitioned = this.store.transitionCandidate(id, ['ready_for_promotion'], 'promoted', {
        promotedVersionId: promotedVersion.id,
      });
      this.syncCandidateAsset(transitioned, actor);
      this.syncSkillVersionAssets(candidate.skillId, actor);
      return transitioned;
    } catch (error) {
      await this.snapshots.apply(candidate.skillId, beforeApply).catch(() => undefined);
      throw error;
    }
  }

  listVersions(skillId: string): SkillVersion[] {
    return this.store.listVersions(skillId);
  }

  async rollbackSkill(skillId: string, version: number, actor: string): Promise<SkillVersion> {
    const target = this.store.getVersion(skillId, version);
    if (!target) throw new Error(`Skill version not found: ${skillId}@${version}`);
    const beforeApply = await this.snapshots.snapshot(skillId);
    try {
      await this.snapshots.apply(skillId, target.snapshot);
      const validation = await this.snapshots.validate(skillId, target.snapshot);
      if (!validation.valid) throw new Error(validation.errors.join('; '));
      this.store.markActiveVersionsSuperseded(skillId);
      const restored = this.store.createVersion(skillId, target.snapshot, {
        status: 'active',
        candidateId: target.candidateId,
        changeReason: `Rolled back to Skill version ${version}`,
        actor,
      });
      if (target.candidateId) {
        const candidate = this.store.getCandidate(target.candidateId);
        if (candidate?.status === 'promoted') {
          this.store.transitionCandidate(candidate.id, ['promoted'], 'rolled_back');
          this.syncCandidateAsset(this.requireCandidate(candidate.id), actor);
        }
      }
      this.syncSkillVersionAssets(skillId, actor);
      return restored;
    } catch (error) {
      await this.snapshots.apply(skillId, beforeApply).catch(() => undefined);
      throw error;
    }
  }

  private syncCandidateAsset(candidate: SkillCandidate, actor: string): void {
    if (!this.assets) return;
    const status =
      candidate.status === 'promoted'
        ? 'active'
        : candidate.status === 'rejected' || candidate.status === 'rolled_back'
          ? 'archived'
          : 'candidate';
    this.assets.upsertByExternalKey({
      externalKey: `skill-candidate:${candidate.id}`,
      type: 'skill_candidate',
      level: 'L3',
      scope: 'private',
      ownerId: 'local-user',
      status,
      title: candidate.title,
      content: candidate.proposedSkillMd,
      summary: `${candidate.skillId} · ${candidate.status}`,
      confidence: candidate.evaluationPassed === true ? 0.9 : 0.6,
      sensitivity: 'internal',
      sourceRefs: candidate.sourceObservationIds.map((id) => ({
        kind: 'memory' as const,
        id,
        label: 'Skill observation',
      })),
      tags: ['skill-candidate', candidate.skillId, candidate.status],
      metadata: {
        skillId: candidate.skillId,
        candidateId: candidate.id,
        risk: candidate.risk,
        lifecycleStatus: candidate.status,
        evaluationPassed: candidate.evaluationPassed,
        canaryPercent: candidate.canaryPercent,
        canaryMetrics:
          candidate.status === 'canary' ? this.store.getCanaryMetrics(candidate.id) : null,
        promotedVersionId: candidate.promotedVersionId,
      },
      actor,
      changeReason: `Synchronized Skill candidate ${candidate.status}`,
    });
  }

  private syncSkillVersionAssets(skillId: string, actor: string): void {
    if (!this.assets) return;
    for (const version of this.store.listVersions(skillId)) {
      const skillMd = version.snapshot.files.find((file) => file.relativePath === 'SKILL.md');
      const content = skillMd
        ? Buffer.from(skillMd.contentBase64, 'base64').toString('utf8')
        : `Skill snapshot ${version.snapshot.hash}`;
      this.assets.upsertByExternalKey({
        externalKey: `skill-version:${version.id}`,
        type: 'skill_version',
        level: 'L3',
        scope: 'private',
        ownerId: 'local-user',
        status: version.status === 'active' ? 'active' : 'superseded',
        title: `${skillId} v${version.version}`,
        content,
        summary: version.changeReason,
        confidence: 1,
        sensitivity: 'internal',
        sourceRefs: version.candidateId
          ? [{ kind: 'memory', id: version.candidateId, label: 'Skill candidate' }]
          : [{ kind: 'manual', id: `skill-version:${version.id}`, label: 'Skill Evolution' }],
        tags: ['skill-version', skillId, version.status],
        metadata: {
          skillId,
          skillVersionId: version.id,
          version: version.version,
          lifecycleStatus: version.status,
          candidateId: version.candidateId,
          snapshotHash: version.snapshot.hash,
          fileCount: version.snapshot.files.length,
        },
        actor,
        changeReason: `Synchronized Skill version ${version.version}`,
      });
    }
  }

  private async defaultFixtureEvaluator(
    fixture: SkillFixtureDefinition,
    snapshot: SkillFilesystemSnapshot
  ) {
    const validation = await this.snapshots.validate(snapshot.skillId, snapshot);
    const skillMd = snapshot.files.find((file) => file.relativePath === 'SKILL.md');
    const content = skillMd ? Buffer.from(skillMd.contentBase64, 'base64').toString('utf8') : '';
    const expectationPassed = fixture.expected ? content.includes(fixture.expected) : true;
    const passed = validation.valid && expectationPassed;
    return {
      passed,
      score: passed ? 1 : 0,
      details: passed
        ? 'Snapshot validation and fixture expectation passed'
        : [...validation.errors, expectationPassed ? '' : 'Expected content not found']
            .filter(Boolean)
            .join('; '),
    };
  }

  private requireCandidate(id: string): SkillCandidate {
    const candidate = this.store.getCandidate(id);
    if (!candidate) throw new Error(`Skill candidate not found: ${id}`);
    return candidate;
  }
}
