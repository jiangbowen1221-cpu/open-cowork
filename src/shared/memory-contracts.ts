export type MemoryAssetLevel = 'L0' | 'L1' | 'L2' | 'L3';

export type MemoryAssetType =
  | 'raw_session'
  | 'atom'
  | 'scenario'
  | 'persona'
  | 'agent_profile'
  | 'skill_candidate'
  | 'skill_version'
  | 'knowledge_link';

export type MemoryAssetScope = 'private' | 'workspace' | 'team' | 'restricted' | 'agent';
export type MemoryAssetStatus =
  | 'candidate'
  | 'active'
  | 'superseded'
  | 'expired'
  | 'forgotten'
  | 'archived';
export type MemorySensitivity = 'public' | 'internal' | 'confidential' | 'restricted';

export interface MemorySourceRef {
  kind: 'session' | 'message' | 'tool' | 'file' | 'memory' | 'manual' | 'sync';
  id: string;
  label?: string;
  workspaceKey?: string | null;
  sessionId?: string;
  messageId?: string;
  filePath?: string;
  excerpt?: string;
  timestamp?: number;
}

export interface MemoryAsset {
  id: string;
  externalKey?: string | null;
  type: MemoryAssetType;
  level: MemoryAssetLevel;
  scope: MemoryAssetScope;
  ownerId: string;
  workspaceKey?: string | null;
  agentId?: string | null;
  status: MemoryAssetStatus;
  title: string;
  content: string;
  summary: string;
  confidence: number;
  sensitivity: MemorySensitivity;
  validFrom?: number | null;
  validTo?: number | null;
  sourceRefs: MemorySourceRef[];
  tags: string[];
  metadata: Record<string, unknown>;
  currentVersion: number;
  contentHash: string;
  locked: boolean;
  createdAt: number;
  updatedAt: number;
  lastUsedAt?: number | null;
  forgottenAt?: number | null;
  supersededBy?: string | null;
}

export interface MemoryAssetVersion {
  id: string;
  assetId: string;
  version: number;
  externalKey?: string | null;
  type: MemoryAssetType;
  level: MemoryAssetLevel;
  scope: MemoryAssetScope;
  ownerId: string;
  workspaceKey?: string | null;
  agentId?: string | null;
  status: MemoryAssetStatus;
  title: string;
  content: string;
  summary: string;
  confidence: number;
  sensitivity: MemorySensitivity;
  validFrom?: number | null;
  validTo?: number | null;
  sourceRefs: MemorySourceRef[];
  tags: string[];
  metadata: Record<string, unknown>;
  locked: boolean;
  forgottenAt?: number | null;
  supersededBy?: string | null;
  changeReason: string;
  actor: string;
  contentHash: string;
  createdAt: number;
}

export type MemoryAuditAction =
  | 'create'
  | 'update'
  | 'lock'
  | 'unlock'
  | 'forget'
  | 'restore'
  | 'expire'
  | 'supersede'
  | 'use'
  | 'migrate'
  | 'sync'
  | 'rollback'
  | 'grant'
  | 'revoke'
  | 'purge';

export interface MemoryAuditEvent {
  id: string;
  assetId?: string | null;
  action: MemoryAuditAction;
  actor: string;
  details: Record<string, unknown>;
  createdAt: number;
}

export interface MemoryPurgeResult {
  id: string;
  purged: true;
  purgedAt: number;
}

export interface MemoryAssetCreateInput {
  id?: string;
  externalKey?: string | null;
  type: MemoryAssetType;
  level: MemoryAssetLevel;
  scope?: MemoryAssetScope;
  ownerId?: string;
  workspaceKey?: string | null;
  agentId?: string | null;
  status?: MemoryAssetStatus;
  title: string;
  content: string;
  summary?: string;
  confidence?: number;
  sensitivity?: MemorySensitivity;
  validFrom?: number | null;
  validTo?: number | null;
  sourceRefs?: MemorySourceRef[];
  tags?: string[];
  metadata?: Record<string, unknown>;
  locked?: boolean;
  actor?: string;
  changeReason?: string;
  createdAt?: number;
}

export interface MemoryAssetUpdateInput {
  title?: string;
  content?: string;
  summary?: string;
  scope?: MemoryAssetScope;
  ownerId?: string;
  workspaceKey?: string | null;
  agentId?: string | null;
  status?: MemoryAssetStatus;
  confidence?: number;
  sensitivity?: MemorySensitivity;
  validFrom?: number | null;
  validTo?: number | null;
  sourceRefs?: MemorySourceRef[];
  tags?: string[];
  metadata?: Record<string, unknown>;
  supersededBy?: string | null;
  actor?: string;
  changeReason?: string;
}

export interface MemoryAssetQuery {
  search?: string;
  types?: MemoryAssetType[];
  levels?: MemoryAssetLevel[];
  scopes?: MemoryAssetScope[];
  statuses?: MemoryAssetStatus[];
  workspaceKey?: string | null;
  agentId?: string | null;
  ownerId?: string;
  includeForgotten?: boolean;
  limit?: number;
  offset?: number;
}

export interface MemoryAssetOverview {
  total: number;
  active: number;
  candidate: number;
  locked: number;
  forgotten: number;
  expired: number;
  byLevel: Record<MemoryAssetLevel, number>;
  byType: Partial<Record<MemoryAssetType, number>>;
  byScope: Partial<Record<MemoryAssetScope, number>>;
  latestUpdatedAt: number | null;
}

export interface MemoryMigrationReport {
  id: string;
  migrationKey: string;
  status: 'running' | 'completed' | 'failed';
  imported: number;
  updated: number;
  skipped: number;
  error?: string | null;
  startedAt: number;
  completedAt?: number | null;
}

export type MemoryGrantPermission = 'read' | 'write' | 'share';
export type MemoryGrantSubjectType = 'user' | 'team' | 'agent';

export interface MemoryGrant {
  id: string;
  assetId: string;
  subjectType: MemoryGrantSubjectType;
  subjectId: string;
  permissions: MemoryGrantPermission[];
  grantedBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface MemoryPrincipal {
  userId: string;
  teamIds?: string[];
  agentId?: string | null;
  workspaceKey?: string | null;
  roles?: Array<'admin' | 'member' | 'viewer'>;
  deviceId?: string | null;
}

export type MemorySyncOperation = 'upsert' | 'tombstone';

export interface MemorySyncChange {
  id: string;
  deviceId: string;
  sequence: number;
  assetId: string;
  operation: MemorySyncOperation;
  baseVersion: number;
  assetVersion: number;
  contentHash: string;
  snapshot?: MemoryAsset | null;
  grants?: MemoryGrant[];
  createdAt: number;
}

export interface MemorySyncConflict {
  id: string;
  assetId: string;
  localChangeId?: string | null;
  remoteChangeId: string;
  localSnapshot?: MemoryAsset | null;
  remoteSnapshot?: MemoryAsset | null;
  reason: string;
  status: 'pending' | 'resolved_local' | 'resolved_remote';
  createdAt: number;
  resolvedAt?: number | null;
}

export interface MemorySyncRun {
  id: string;
  status: 'running' | 'completed' | 'failed';
  pushed: number;
  pulled: number;
  applied: number;
  conflicts: number;
  error?: string | null;
  cursor?: string | null;
  attempt: number;
  nextRetryAt?: number | null;
  startedAt: number;
  completedAt?: number | null;
}

export interface MemoryPortableBundle {
  format: 'yuma-memory-bundle';
  formatVersion: 1;
  bundleId: string;
  exportedAt: number;
  sourceDeviceId: string;
  assets: MemoryAsset[];
  grants: MemoryGrant[];
}

export interface MemoryPortableImportResult {
  imported: number;
  updated: number;
  ignored: number;
  conflicts: number;
  grants: number;
}

export type MemoryDreamTrigger = 'manual' | 'idle' | 'schedule';
export type MemoryDreamRunStatus = 'running' | 'completed' | 'failed';
export type MemoryDreamCandidateKind =
  | 'derive'
  | 'promote'
  | 'merge'
  | 'conflict'
  | 'agent_update'
  | 'skill_update';
export type MemoryDreamCandidateStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'applied'
  | 'superseded';
export type MemoryDreamRisk = 'low' | 'medium' | 'high';

export interface MemoryDreamStats {
  scanned: number;
  expired: number;
  protectedSkipped: number;
  candidatesCreated: number;
  candidatesReused: number;
  autoApplied: number;
}

export interface MemoryDreamRun {
  id: string;
  trigger: MemoryDreamTrigger;
  status: MemoryDreamRunStatus;
  workspaceKey?: string | null;
  stats: MemoryDreamStats;
  error?: string | null;
  startedAt: number;
  completedAt?: number | null;
}

export interface MemoryDreamCandidate {
  id: string;
  runId: string;
  fingerprint: string;
  kind: MemoryDreamCandidateKind;
  status: MemoryDreamCandidateStatus;
  risk: MemoryDreamRisk;
  requiresReview: boolean;
  title: string;
  content: string;
  reason: string;
  confidence: number;
  sourceAssetIds: string[];
  targetAssetId?: string | null;
  proposedType?: MemoryAssetType | null;
  proposedLevel?: MemoryAssetLevel | null;
  proposedScope?: MemoryAssetScope | null;
  workspaceKey?: string | null;
  agentId?: string | null;
  metadata: Record<string, unknown>;
  reviewedBy?: string | null;
  reviewedAt?: number | null;
  reviewNote?: string | null;
  appliedAssetId?: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface MemoryDreamRunInput {
  trigger: MemoryDreamTrigger;
  workspaceKey?: string | null;
  autoApplyLowRisk?: boolean;
}

export interface MemoryDreamCandidateQuery {
  statuses?: MemoryDreamCandidateStatus[];
  kinds?: MemoryDreamCandidateKind[];
  workspaceKey?: string | null;
  limit?: number;
}

export interface MemoryDreamReviewInput {
  decision: 'approve' | 'reject';
  actor: string;
  note?: string;
  resolutionContent?: string;
  winningAssetId?: string;
}

export type AgentBindingKind = 'memory' | 'knowledge' | 'skill';
export type AgentBindingMode = 'always' | 'relevant' | 'on_demand';

export interface AgentBinding {
  id: string;
  agentId: string;
  kind: AgentBindingKind;
  targetId: string;
  priority: number;
  mode: AgentBindingMode;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface AgentBindingInput {
  id?: string;
  kind: AgentBindingKind;
  targetId: string;
  priority?: number;
  mode?: AgentBindingMode;
  enabled?: boolean;
}

export interface AgentProfile {
  id: string;
  name: string;
  description: string;
  protectedConstitution: string;
  toolPolicy: string;
  adaptiveProfile: string;
  scope: MemoryAssetScope;
  workspaceKey?: string | null;
  isDefault: boolean;
  status: 'active' | 'archived';
  currentVersion: number;
  contentHash: string;
  bindings: AgentBinding[];
  createdAt: number;
  updatedAt: number;
}

export interface AgentProfileVersion {
  id: string;
  agentId: string;
  version: number;
  name: string;
  description: string;
  protectedConstitution: string;
  toolPolicy: string;
  adaptiveProfile: string;
  scope: MemoryAssetScope;
  workspaceKey?: string | null;
  isDefault: boolean;
  status: AgentProfile['status'];
  bindings: AgentBinding[];
  changeReason: string;
  actor: string;
  contentHash: string;
  createdAt: number;
}

export interface AgentAdaptiveDraft {
  id: string;
  agentId: string;
  baseVersion: number;
  adaptiveProfile: string;
  reason: string;
  sourceAssetIds: string[];
  status: 'draft' | 'published' | 'rejected';
  actor: string;
  reviewedBy?: string | null;
  reviewedAt?: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface AgentProfileCreateInput {
  id?: string;
  name: string;
  description?: string;
  protectedConstitution: string;
  toolPolicy?: string;
  adaptiveProfile?: string;
  scope?: MemoryAssetScope;
  workspaceKey?: string | null;
  isDefault?: boolean;
  actor?: string;
}

export interface AgentProtectedLayerUpdateInput {
  protectedConstitution?: string;
  toolPolicy?: string;
  reason?: string;
}

export interface AgentAdaptiveDraftCreateInput {
  adaptiveProfile: string;
  reason: string;
  sourceAssetIds?: string[];
  actor?: string;
}

export interface AgentRuntimeResolutionInput {
  workspaceKey?: string | null;
  agentId?: string | null;
}

export interface SkillSnapshotFile {
  relativePath: string;
  contentBase64: string;
  mode?: number;
}

export interface SkillFilesystemSnapshot {
  skillId: string;
  files: SkillSnapshotFile[];
  hash: string;
  createdAt: number;
}

export type SkillObservationOutcome = 'success' | 'failure' | 'partial';

export interface SkillObservation {
  id: string;
  skillId: string;
  sessionId: string;
  outcome: SkillObservationOutcome;
  summary: string;
  evidence: string[];
  metadata: Record<string, unknown>;
  createdAt: number;
}

export type SkillCandidateStatus =
  | 'draft'
  | 'evaluating'
  | 'evaluation_failed'
  | 'ready_for_canary'
  | 'canary'
  | 'ready_for_promotion'
  | 'promoted'
  | 'rejected'
  | 'rolled_back';

export interface SkillCandidate {
  id: string;
  skillId: string;
  title: string;
  proposedSkillMd: string;
  baseSnapshot: SkillFilesystemSnapshot;
  proposedSnapshot: SkillFilesystemSnapshot;
  sourceObservationIds: string[];
  risk: MemoryDreamRisk;
  status: SkillCandidateStatus;
  evaluationPassed: boolean | null;
  canaryPercent: number;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  promotedVersionId?: string | null;
}

export interface SkillFixtureDefinition {
  id: string;
  title: string;
  input?: string;
  expected?: string;
  metadata?: Record<string, unknown>;
}

export interface SkillFixtureResult {
  fixtureId: string;
  passed: boolean;
  score: number;
  details: string;
}

export interface SkillEvaluation {
  id: string;
  candidateId: string;
  passed: boolean;
  score: number;
  results: SkillFixtureResult[];
  actor: string;
  createdAt: number;
}

export type SkillCanaryCohort = 'candidate' | 'control';

export interface SkillCanaryOutcome {
  id: string;
  candidateId: string;
  sessionId: string;
  cohort: SkillCanaryCohort;
  success: boolean;
  safetyViolation: boolean;
  metadata: Record<string, unknown>;
  createdAt: number;
}

export interface SkillCanaryMetrics {
  candidateSamples: number;
  controlSamples: number;
  candidateSuccessRate: number;
  controlSuccessRate: number;
  safetyViolations: number;
}

export interface SkillVersion {
  id: string;
  skillId: string;
  version: number;
  status: 'active' | 'superseded' | 'rolled_back';
  snapshot: SkillFilesystemSnapshot;
  candidateId?: string | null;
  changeReason: string;
  actor: string;
  createdAt: number;
}

export interface SkillObservationCreateInput {
  skillId: string;
  sessionId: string;
  outcome: SkillObservationOutcome;
  summary: string;
  evidence?: string[];
  metadata?: Record<string, unknown>;
}

export interface SkillCandidateCreateInput {
  skillId: string;
  title: string;
  proposedSkillMd: string;
  sourceObservationIds?: string[];
  risk?: MemoryDreamRisk;
  actor?: string;
}

export interface SkillCanaryOutcomeInput {
  sessionId: string;
  cohort: SkillCanaryCohort;
  success: boolean;
  safetyViolation?: boolean;
  metadata?: Record<string, unknown>;
}
