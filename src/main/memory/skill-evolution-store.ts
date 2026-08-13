import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type {
  SkillCandidate,
  SkillCandidateCreateInput,
  SkillCandidateStatus,
  SkillCanaryMetrics,
  SkillCanaryOutcome,
  SkillCanaryOutcomeInput,
  SkillEvaluation,
  SkillFilesystemSnapshot,
  SkillFixtureResult,
  SkillObservation,
  SkillObservationCreateInput,
  SkillVersion,
} from '../../shared/memory-contracts';

interface CandidateRow {
  id: string;
  skill_id: string;
  title: string;
  proposed_skill_md: string;
  base_snapshot: string;
  proposed_snapshot: string;
  source_observation_ids: string;
  risk: SkillCandidate['risk'];
  status: SkillCandidateStatus;
  evaluation_passed: number | null;
  canary_percent: number;
  created_by: string;
  created_at: number;
  updated_at: number;
  promoted_version_id: string | null;
}

interface ObservationRow {
  id: string;
  skill_id: string;
  session_id: string;
  outcome: SkillObservation['outcome'];
  summary: string;
  evidence: string;
  metadata: string;
  created_at: number;
}

interface EvaluationRow {
  id: string;
  candidate_id: string;
  passed: number;
  score: number;
  results: string;
  actor: string;
  created_at: number;
}

interface OutcomeRow {
  id: string;
  candidate_id: string;
  session_id: string;
  cohort: SkillCanaryOutcome['cohort'];
  success: number;
  safety_violation: number;
  metadata: string;
  created_at: number;
}

interface VersionRow {
  id: string;
  skill_id: string;
  version: number;
  status: SkillVersion['status'];
  snapshot: string;
  candidate_id: string | null;
  change_reason: string;
  actor: string;
  created_at: number;
}

function parseJson<T>(value: string, fallback: T): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

function candidateFromRow(row: CandidateRow): SkillCandidate {
  return {
    id: row.id,
    skillId: row.skill_id,
    title: row.title,
    proposedSkillMd: row.proposed_skill_md,
    baseSnapshot: parseJson(row.base_snapshot, {} as SkillFilesystemSnapshot),
    proposedSnapshot: parseJson(row.proposed_snapshot, {} as SkillFilesystemSnapshot),
    sourceObservationIds: parseJson(row.source_observation_ids, []),
    risk: row.risk,
    status: row.status,
    evaluationPassed: row.evaluation_passed === null ? null : row.evaluation_passed === 1,
    canaryPercent: row.canary_percent,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    promotedVersionId: row.promoted_version_id,
  };
}

export class SkillEvolutionStore {
  constructor(private readonly database: Database.Database) {
    this.ensureSchema();
  }

  private ensureSchema(): void {
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS skill_observations (
        id TEXT PRIMARY KEY,
        skill_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        outcome TEXT NOT NULL,
        summary TEXT NOT NULL,
        evidence TEXT NOT NULL,
        metadata TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS skill_candidates (
        id TEXT PRIMARY KEY,
        skill_id TEXT NOT NULL,
        title TEXT NOT NULL,
        proposed_skill_md TEXT NOT NULL,
        base_snapshot TEXT NOT NULL,
        proposed_snapshot TEXT NOT NULL,
        source_observation_ids TEXT NOT NULL,
        risk TEXT NOT NULL,
        status TEXT NOT NULL,
        evaluation_passed INTEGER,
        canary_percent INTEGER NOT NULL,
        created_by TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        promoted_version_id TEXT
      );

      CREATE TABLE IF NOT EXISTS skill_evaluations (
        id TEXT PRIMARY KEY,
        candidate_id TEXT NOT NULL,
        passed INTEGER NOT NULL,
        score REAL NOT NULL,
        results TEXT NOT NULL,
        actor TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        FOREIGN KEY(candidate_id) REFERENCES skill_candidates(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS skill_canary_outcomes (
        id TEXT PRIMARY KEY,
        candidate_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        cohort TEXT NOT NULL,
        success INTEGER NOT NULL,
        safety_violation INTEGER NOT NULL,
        metadata TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE(candidate_id, session_id),
        FOREIGN KEY(candidate_id) REFERENCES skill_candidates(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS skill_versions (
        id TEXT PRIMARY KEY,
        skill_id TEXT NOT NULL,
        version INTEGER NOT NULL,
        status TEXT NOT NULL,
        snapshot TEXT NOT NULL,
        candidate_id TEXT,
        change_reason TEXT NOT NULL,
        actor TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        UNIQUE(skill_id, version)
      );

      CREATE INDEX IF NOT EXISTS idx_skill_observations_skill
        ON skill_observations(skill_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_skill_candidates_status
        ON skill_candidates(status, updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_skill_versions_skill
        ON skill_versions(skill_id, version DESC);
    `);
  }

  createObservation(input: SkillObservationCreateInput, now = Date.now()): SkillObservation {
    const observation: SkillObservation = {
      id: randomUUID(),
      skillId: input.skillId,
      sessionId: input.sessionId,
      outcome: input.outcome,
      summary: input.summary.trim(),
      evidence: input.evidence || [],
      metadata: input.metadata || {},
      createdAt: now,
    };
    this.database
      .prepare(
        `
        INSERT INTO skill_observations (
          id, skill_id, session_id, outcome, summary, evidence, metadata, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `
      )
      .run(
        observation.id,
        observation.skillId,
        observation.sessionId,
        observation.outcome,
        observation.summary,
        JSON.stringify(observation.evidence),
        JSON.stringify(observation.metadata),
        observation.createdAt
      );
    return observation;
  }

  listObservations(skillId?: string, limit = 200): SkillObservation[] {
    const bounded = Math.max(1, Math.min(1000, limit));
    const rows = (
      skillId
        ? this.database
            .prepare(
              'SELECT * FROM skill_observations WHERE skill_id = ? ORDER BY created_at DESC LIMIT ?'
            )
            .all(skillId, bounded)
        : this.database
            .prepare('SELECT * FROM skill_observations ORDER BY created_at DESC LIMIT ?')
            .all(bounded)
    ) as ObservationRow[];
    return rows.map((row) => ({
      id: row.id,
      skillId: row.skill_id,
      sessionId: row.session_id,
      outcome: row.outcome,
      summary: row.summary,
      evidence: parseJson(row.evidence, []),
      metadata: parseJson(row.metadata, {}),
      createdAt: row.created_at,
    }));
  }

  createCandidate(
    input: SkillCandidateCreateInput,
    baseSnapshot: SkillFilesystemSnapshot,
    proposedSnapshot: SkillFilesystemSnapshot,
    now = Date.now()
  ): SkillCandidate {
    const id = randomUUID();
    this.database
      .prepare(
        `
        INSERT INTO skill_candidates (
          id, skill_id, title, proposed_skill_md, base_snapshot, proposed_snapshot,
          source_observation_ids, risk, status, evaluation_passed, canary_percent,
          created_by, created_at, updated_at, promoted_version_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'draft', NULL, 0, ?, ?, ?, NULL)
      `
      )
      .run(
        id,
        input.skillId,
        input.title.trim(),
        input.proposedSkillMd,
        JSON.stringify(baseSnapshot),
        JSON.stringify(proposedSnapshot),
        JSON.stringify(input.sourceObservationIds || []),
        input.risk || 'medium',
        input.actor || 'user',
        now,
        now
      );
    return this.requireCandidate(id);
  }

  getCandidate(id: string): SkillCandidate | null {
    const row = this.database.prepare('SELECT * FROM skill_candidates WHERE id = ?').get(id) as
      | CandidateRow
      | undefined;
    return row ? candidateFromRow(row) : null;
  }

  listCandidates(statuses?: SkillCandidateStatus[], limit = 200): SkillCandidate[] {
    const bounded = Math.max(1, Math.min(500, limit));
    const values: unknown[] = [];
    const where = statuses?.length ? `WHERE status IN (${statuses.map(() => '?').join(', ')})` : '';
    if (statuses?.length) values.push(...statuses);
    values.push(bounded);
    const rows = this.database
      .prepare(`SELECT * FROM skill_candidates ${where} ORDER BY updated_at DESC LIMIT ?`)
      .all(...values) as CandidateRow[];
    return rows.map(candidateFromRow);
  }

  transitionCandidate(
    id: string,
    expected: SkillCandidateStatus[],
    next: SkillCandidateStatus,
    updates: {
      evaluationPassed?: boolean | null;
      canaryPercent?: number;
      promotedVersionId?: string | null;
    } = {},
    now = Date.now()
  ): SkillCandidate {
    const candidate = this.requireCandidate(id);
    if (!expected.includes(candidate.status)) {
      throw new Error(`Illegal Skill candidate transition: ${candidate.status} -> ${next}`);
    }
    this.database
      .prepare(
        `
        UPDATE skill_candidates SET
          status = ?,
          evaluation_passed = COALESCE(?, evaluation_passed),
          canary_percent = COALESCE(?, canary_percent),
          promoted_version_id = COALESCE(?, promoted_version_id),
          updated_at = ?
        WHERE id = ?
      `
      )
      .run(
        next,
        updates.evaluationPassed === undefined
          ? null
          : updates.evaluationPassed === null
            ? null
            : updates.evaluationPassed
              ? 1
              : 0,
        updates.canaryPercent ?? null,
        updates.promotedVersionId ?? null,
        now,
        id
      );
    return this.requireCandidate(id);
  }

  createEvaluation(
    candidateId: string,
    results: SkillFixtureResult[],
    actor: string,
    now = Date.now()
  ): SkillEvaluation {
    const passed = results.length > 0 && results.every((result) => result.passed);
    const score = results.length
      ? results.reduce((sum, result) => sum + result.score, 0) / results.length
      : 0;
    const evaluation: SkillEvaluation = {
      id: randomUUID(),
      candidateId,
      passed,
      score,
      results,
      actor,
      createdAt: now,
    };
    this.database
      .prepare(
        `
        INSERT INTO skill_evaluations (
          id, candidate_id, passed, score, results, actor, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `
      )
      .run(evaluation.id, candidateId, passed ? 1 : 0, score, JSON.stringify(results), actor, now);
    return evaluation;
  }

  listEvaluations(candidateId: string): SkillEvaluation[] {
    const rows = this.database
      .prepare('SELECT * FROM skill_evaluations WHERE candidate_id = ? ORDER BY created_at DESC')
      .all(candidateId) as EvaluationRow[];
    return rows.map((row) => ({
      id: row.id,
      candidateId: row.candidate_id,
      passed: row.passed === 1,
      score: row.score,
      results: parseJson(row.results, []),
      actor: row.actor,
      createdAt: row.created_at,
    }));
  }

  createCanaryOutcome(
    candidateId: string,
    input: SkillCanaryOutcomeInput,
    now = Date.now()
  ): SkillCanaryOutcome {
    const id = randomUUID();
    this.database
      .prepare(
        `
        INSERT INTO skill_canary_outcomes (
          id, candidate_id, session_id, cohort, success, safety_violation, metadata, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(candidate_id, session_id) DO UPDATE SET
          cohort = excluded.cohort, success = excluded.success,
          safety_violation = excluded.safety_violation, metadata = excluded.metadata,
          created_at = excluded.created_at
      `
      )
      .run(
        id,
        candidateId,
        input.sessionId,
        input.cohort,
        input.success ? 1 : 0,
        input.safetyViolation === true ? 1 : 0,
        JSON.stringify(input.metadata || {}),
        now
      );
    const row = this.database
      .prepare('SELECT * FROM skill_canary_outcomes WHERE candidate_id = ? AND session_id = ?')
      .get(candidateId, input.sessionId) as OutcomeRow;
    return this.outcomeFromRow(row);
  }

  listCanaryOutcomes(candidateId: string): SkillCanaryOutcome[] {
    const rows = this.database
      .prepare(
        'SELECT * FROM skill_canary_outcomes WHERE candidate_id = ? ORDER BY created_at DESC'
      )
      .all(candidateId) as OutcomeRow[];
    return rows.map((row) => this.outcomeFromRow(row));
  }

  getCanaryMetrics(candidateId: string): SkillCanaryMetrics {
    const outcomes = this.listCanaryOutcomes(candidateId);
    const candidate = outcomes.filter((outcome) => outcome.cohort === 'candidate');
    const control = outcomes.filter((outcome) => outcome.cohort === 'control');
    return {
      candidateSamples: candidate.length,
      controlSamples: control.length,
      candidateSuccessRate: candidate.length
        ? candidate.filter((outcome) => outcome.success).length / candidate.length
        : 0,
      controlSuccessRate: control.length
        ? control.filter((outcome) => outcome.success).length / control.length
        : 0,
      safetyViolations: candidate.filter((outcome) => outcome.safetyViolation).length,
    };
  }

  createVersion(
    skillId: string,
    snapshot: SkillFilesystemSnapshot,
    input: {
      status?: SkillVersion['status'];
      candidateId?: string | null;
      changeReason: string;
      actor: string;
    },
    now = Date.now()
  ): SkillVersion {
    const current = this.listVersions(skillId);
    const version = (current[0]?.version || 0) + 1;
    const id = randomUUID();
    this.database
      .prepare(
        `
        INSERT INTO skill_versions (
          id, skill_id, version, status, snapshot, candidate_id, change_reason, actor, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
      )
      .run(
        id,
        skillId,
        version,
        input.status || 'active',
        JSON.stringify(snapshot),
        input.candidateId ?? null,
        input.changeReason,
        input.actor,
        now
      );
    return this.requireVersion(id);
  }

  markActiveVersionsSuperseded(skillId: string): void {
    this.database
      .prepare(
        "UPDATE skill_versions SET status = 'superseded' WHERE skill_id = ? AND status = 'active'"
      )
      .run(skillId);
  }

  listVersions(skillId: string): SkillVersion[] {
    const rows = this.database
      .prepare('SELECT * FROM skill_versions WHERE skill_id = ? ORDER BY version DESC')
      .all(skillId) as VersionRow[];
    return rows.map((row) => this.versionFromRow(row));
  }

  getVersion(skillId: string, version: number): SkillVersion | null {
    const row = this.database
      .prepare('SELECT * FROM skill_versions WHERE skill_id = ? AND version = ?')
      .get(skillId, version) as VersionRow | undefined;
    return row ? this.versionFromRow(row) : null;
  }

  private outcomeFromRow(row: OutcomeRow): SkillCanaryOutcome {
    return {
      id: row.id,
      candidateId: row.candidate_id,
      sessionId: row.session_id,
      cohort: row.cohort,
      success: row.success === 1,
      safetyViolation: row.safety_violation === 1,
      metadata: parseJson(row.metadata, {}),
      createdAt: row.created_at,
    };
  }

  private versionFromRow(row: VersionRow): SkillVersion {
    return {
      id: row.id,
      skillId: row.skill_id,
      version: row.version,
      status: row.status,
      snapshot: parseJson(row.snapshot, {} as SkillFilesystemSnapshot),
      candidateId: row.candidate_id,
      changeReason: row.change_reason,
      actor: row.actor,
      createdAt: row.created_at,
    };
  }

  private requireCandidate(id: string): SkillCandidate {
    const candidate = this.getCandidate(id);
    if (!candidate) throw new Error(`Skill candidate not found: ${id}`);
    return candidate;
  }

  private requireVersion(id: string): SkillVersion {
    const row = this.database.prepare('SELECT * FROM skill_versions WHERE id = ?').get(id) as
      | VersionRow
      | undefined;
    if (!row) throw new Error(`Skill version not found: ${id}`);
    return this.versionFromRow(row);
  }
}
