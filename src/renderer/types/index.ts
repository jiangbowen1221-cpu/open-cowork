import type { MemoryAssetOverview } from '../../shared/memory-contracts';

export type {
  AgentAdaptiveDraft,
  AgentAdaptiveDraftCreateInput,
  AgentBinding,
  AgentBindingInput,
  AgentBindingKind,
  AgentBindingMode,
  AgentProfile,
  AgentProfileCreateInput,
  AgentProfileVersion,
  AgentProtectedLayerUpdateInput,
  AgentRuntimeResolutionInput,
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
  SkillFixtureResult,
  SkillObservation,
  SkillObservationCreateInput,
  SkillObservationOutcome,
  SkillSnapshotFile,
  SkillVersion,
  MemoryAsset,
  MemoryAssetCreateInput,
  MemoryAssetLevel,
  MemoryAssetOverview,
  MemoryAssetQuery,
  MemoryAssetScope,
  MemoryAssetStatus,
  MemoryAssetType,
  MemoryAssetUpdateInput,
  MemoryAssetVersion,
  MemoryAuditEvent,
  MemoryDreamCandidate,
  MemoryDreamCandidateKind,
  MemoryDreamCandidateQuery,
  MemoryDreamCandidateStatus,
  MemoryDreamReviewInput,
  MemoryDreamRisk,
  MemoryDreamRun,
  MemoryDreamRunInput,
  MemoryDreamStats,
  MemoryDreamTrigger,
  MemoryMigrationReport,
  MemorySensitivity,
  MemorySourceRef,
} from '../../shared/memory-contracts';

// Session types
export interface Session {
  id: string;
  title: string;
  claudeSessionId?: string;
  openaiThreadId?: string;
  status: SessionStatus;
  cwd?: string;
  mountedPaths: MountedPath[];
  allowedTools: string[];
  memoryEnabled: boolean;
  model?: string;
  /** Omitted only by legacy in-memory callers; persisted sessions are normalized to general. */
  mode?: 'general' | 'specialized';
  /** Chat preserves the historical one-turn behavior; goal enables persistent verified execution. */
  agentMode?: 'chat' | 'goal';
  specializedSkill?: SpecializedSessionSkill;
  createdAt: number;
  updatedAt: number;
}

export interface SpecializedSessionSkill {
  id: string;
  name: string;
  displayName: string;
}

export type SessionStatus = 'idle' | 'running' | 'completed' | 'error';

export interface MountedPath {
  virtual: string;
  real: string;
}

// Message types
export interface Message {
  id: string;
  sessionId: string;
  role: MessageRole;
  content: ContentBlock[];
  timestamp: number;
  api?: string;
  provider?: string;
  model?: string;
  tokenUsage?: TokenUsage;
  localStatus?: 'queued' | 'cancelled';
  executionTimeMs?: number;
}

export type MessageRole = 'user' | 'assistant' | 'system';

export type ContentBlock =
  | TextContent
  | ImageContent
  | FileAttachmentContent
  | ToolUseContent
  | ToolResultContent
  | ThinkingContent
  | MemoryCitationContent;

export interface TextContent {
  type: 'text';
  text: string;
}

export interface ImageContent {
  type: 'image';
  source: {
    type: 'base64';
    media_type: 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp';
    data: string;
  };
}

export interface FileAttachmentContent {
  type: 'file_attachment';
  filename: string;
  relativePath: string; // Path relative to session's .tmp folder
  size: number;
  mimeType?: string;
  inlineDataBase64?: string;
}

export interface ToolUseContent {
  type: 'tool_use';
  id: string;
  name: string;
  displayName?: string;
  input: Record<string, unknown>;
}

export interface ToolResultContent {
  type: 'tool_result';
  toolUseId: string;
  content: string;
  isError?: boolean;
  images?: Array<{
    data: string; // base64 encoded image data
    mimeType: string; // e.g., 'image/png'
  }>;
}

export interface ThinkingContent {
  type: 'thinking';
  thinking: string;
}

export type MemoryCitationKind = 'core' | 'experience';

export interface MemoryCitation {
  id: string;
  kind: MemoryCitationKind;
  title: string;
  summary: string;
  sourceWorkspace?: string | null;
  sourceSessionId?: string;
  sourceSessionTitle?: string;
  sourceDate?: string;
}

/** UI-only provenance persisted with an assistant message; never replayed as model history. */
export interface MemoryCitationContent {
  type: 'memory_citation';
  citations: MemoryCitation[];
}

export interface TokenUsage {
  input: number;
  output: number;
}

// Trace types for visualization
export interface TraceStep {
  id: string;
  type: TraceStepType;
  status: TraceStepStatus;
  title: string;
  content?: string;
  toolName?: string;
  toolInput?: Record<string, unknown>;
  toolOutput?: string;
  toolProvenance?: {
    trustedBuiltin: boolean;
    serverName?: string;
    originalToolName?: string;
  };
  isError?: boolean;
  timestamp: number;
  duration?: number;
}

export type TraceStepType = 'thinking' | 'text' | 'tool_call' | 'tool_result';
export type TraceStepStatus = 'pending' | 'running' | 'completed' | 'error';

export type AgentRunStatus =
  | 'queued'
  | 'running'
  | 'awaiting_permission'
  | 'cancelling'
  | 'interrupted'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type AgentFailureCategory =
  | 'provider_config'
  | 'auth'
  | 'rate_limit'
  | 'network'
  | 'timeout'
  | 'permission_denied'
  | 'mcp'
  | 'sandbox'
  | 'tool_runtime'
  | 'command_not_found'
  | 'invalid_arguments'
  | 'file_conflict'
  | 'model_format'
  | 'loop_guard'
  | 'cancelled'
  | 'unknown';

export type TaskKind = 'general' | 'cad' | 'code';
export type WorkflowPhase = 'plan' | 'execute' | 'verify' | 'repair' | 'complete';

export interface AgentRun {
  id: string;
  sessionId: string;
  userMessageId?: string;
  status: AgentRunStatus;
  phase: string;
  model?: string;
  promptPreview: string;
  taskKind?: TaskKind;
  workflowPhase?: WorkflowPhase;
  workflowAttempt: number;
  workflowSummary?: unknown;
  parentRunId?: string;
  attemptNumber?: number;
  checkpointReason?: string;
  errorCategory?: AgentFailureCategory;
  errorMessage?: string;
  retryable: boolean;
  startedAt: number;
  updatedAt: number;
  endedAt?: number;
}

export interface AgentRunSnapshot {
  id: string;
  runId: string;
  sessionId: string;
  status: AgentRunStatus;
  snapshot: unknown;
  createdAt: number;
}

export type AgentGoalStatus =
  | 'active'
  | 'planning'
  | 'executing'
  | 'verifying'
  | 'repairing'
  | 'paused'
  | 'interrupted'
  | 'blocked'
  | 'budget_limited'
  | 'completed'
  | 'cancelled'
  | 'failed';

export interface AgentGoalGap {
  criterionId: string;
  summary: string;
  evidence: string[];
  severity: 'blocking' | 'warning';
}

export interface AgentGoal {
  id: string;
  sessionId: string;
  objective: string;
  name: string;
  status: AgentGoalStatus;
  phase: string;
  workerRounds: number;
  verifierRounds: number;
  gaps: AgentGoalGap[];
  stallCount: number;
  currentAction?: string;
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
  budget: {
    tokenLimit?: number;
    tokensUsed: number;
    timeLimitMs?: number;
    elapsedMs: number;
    maxWorkerRounds: number;
    maxVerifierRounds: number;
  };
}

export type ScheduleRepeatUnit = 'minute' | 'hour' | 'day';
export type ScheduleWeekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface DailyScheduleConfig {
  kind: 'daily';
  times: string[];
}

export interface WeeklyScheduleConfig {
  kind: 'weekly';
  weekdays: ScheduleWeekday[];
  times: string[];
}

export type ScheduleConfig = DailyScheduleConfig | WeeklyScheduleConfig;

export interface ScheduleTask {
  id: string;
  title: string;
  prompt: string;
  cwd: string;
  runAt: number;
  nextRunAt: number | null;
  scheduleConfig: ScheduleConfig | null;
  repeatEvery: number | null;
  repeatUnit: ScheduleRepeatUnit | null;
  enabled: boolean;
  lastRunAt: number | null;
  lastRunSessionId: string | null;
  lastError: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface ScheduleCreateInput {
  title?: string;
  prompt: string;
  cwd: string;
  runAt: number;
  nextRunAt?: number | null;
  scheduleConfig?: ScheduleConfig | null;
  repeatEvery?: number | null;
  repeatUnit?: ScheduleRepeatUnit | null;
  enabled?: boolean;
}

export interface ScheduleUpdateInput {
  title?: string;
  prompt?: string;
  cwd?: string;
  runAt?: number;
  nextRunAt?: number | null;
  scheduleConfig?: ScheduleConfig | null;
  repeatEvery?: number | null;
  repeatUnit?: ScheduleRepeatUnit | null;
  enabled?: boolean;
  lastRunAt?: number | null;
  lastRunSessionId?: string | null;
  lastError?: string | null;
}

// Skills types
export interface Skill {
  id: string;
  name: string;
  displayName?: string;
  /** Chinese business-facing name used only by the specialized applications workbench. */
  applicationDisplayName?: string;
  description?: string;
  category?: string;
  aliases?: string[];
  source?: SkillSource;
  rootPath?: string;
  runtimeStatus?: SkillRuntimeStatus;
  validation?: SkillValidation;
  resources?: SkillResource[];
  applicationGuide?: SkillApplicationGuide;
  type: SkillType;
  enabled: boolean;
  config?: Record<string, unknown>;
  createdAt: number;
}

export interface SkillApplicationGuide {
  summary: string;
  /** Always-present business-facing explanation of how to start and use this specialized agent. */
  howToUse: string;
  canDo: string[];
  requiredInputs: string[];
  outputs: string[];
  steps: string[];
  examples: Array<{ title: string; prompt: string }>;
  starterPrompt: string;
}

export type SkillSource = 'builtin' | 'global' | 'project' | 'plugin' | 'legacy';
export type SkillRuntimeStatus = 'ready' | 'invalid';
export type SkillResourceKind =
  | 'prompt'
  | 'manifest'
  | 'schema'
  | 'script'
  | 'reference'
  | 'example'
  | 'text'
  | 'binary';

export interface SkillResource {
  relativePath: string;
  kind: SkillResourceKind;
  size: number;
  editable: boolean;
  description?: string;
}

export interface SkillResourceDocument extends SkillResource {
  skillId: string;
  rootPath: string;
  content?: string;
}

export interface SkillValidation {
  errors: string[];
  warnings: string[];
}

export interface SkillPromptDocument {
  skillId: string;
  name: string;
  displayName?: string;
  description?: string;
  content: string;
  path: string;
  rootPath?: string;
  runtimeStatus?: SkillRuntimeStatus;
  validation?: SkillValidation;
  resources?: SkillResource[];
}

export type SkillType = 'builtin' | 'mcp' | 'custom';

export interface SkillInstallFromUrlInput {
  url: string;
  name?: string;
  description?: string;
  category?: string;
}

export interface SkillCreateFromTextInput {
  name: string;
  description?: string;
  category?: string;
  sourceText: string;
}

export interface SkillInstallOperationResult {
  success: boolean;
  installedSkills: Skill[];
  message: string;
  sourceType: 'github' | 'web' | 'raw' | 'text';
}

export interface SkillArtifactOutputContract {
  pattern: string;
  schema: string;
  required?: boolean;
  label?: string;
}

export interface SkillArtifactContract {
  version: 1;
  maxRepairAttempts?: number;
  outputs: SkillArtifactOutputContract[];
}

export interface ArtifactSchemaValidationResult {
  path: string;
  schemaPath: string;
  valid: boolean;
  errors: string[];
}

export interface ArtifactValidationReport {
  contractFound: boolean;
  passed: boolean;
  matchedFiles: string[];
  schemaResults: ArtifactSchemaValidationResult[];
  errors: string[];
  checkedAt: number;
}

export type PluginComponentKind = 'skills' | 'commands' | 'agents' | 'hooks' | 'mcp';

export interface PluginComponentCounts {
  skills: number;
  commands: number;
  agents: number;
  hooks: number;
  mcp: number;
}

export interface PluginComponentEnabledState {
  skills: boolean;
  commands: boolean;
  agents: boolean;
  hooks: boolean;
  mcp: boolean;
}

export interface PluginCatalogItemV2 {
  name: string;
  description?: string;
  version?: string;
  authorName?: string;
  installable: boolean;
  hasManifest: boolean;
  componentCounts: PluginComponentCounts;
  pluginId?: string;
  installCommand?: string;
  detailUrl?: string;
  catalogSource?: 'claude-marketplace';
}

export interface PluginCatalogItem extends PluginCatalogItemV2 {
  skillCount: number;
  hasSkills: boolean;
}

export interface InstalledPlugin {
  pluginId: string;
  name: string;
  description?: string;
  version?: string;
  authorName?: string;
  enabled: boolean;
  sourcePath: string;
  runtimePath: string;
  componentCounts: PluginComponentCounts;
  componentsEnabled: PluginComponentEnabledState;
  installedAt: number;
  updatedAt: number;
}

export interface PluginInstallResultV2 {
  plugin: InstalledPlugin;
  installedSkills: string[];
  warnings: string[];
}

export interface PluginToggleResult {
  success: boolean;
  plugin: InstalledPlugin;
}

export interface PluginInstallResult {
  pluginName: string;
  installedSkills: string[];
  skippedSkills: string[];
  errors: string[];
}

export interface SkillsStorageChangeEvent {
  path: string;
  reason: 'updated' | 'path_changed' | 'fallback' | 'watcher_error';
  message?: string;
}

export interface LicenseInfo {
  version: 1;
  appId: string;
  licenseId: string;
  customer: string;
  machineId: string;
  issuedAt: number;
  expiresAt?: number;
  features?: string[];
}

export interface LicenseStatus {
  required: boolean;
  activated: boolean;
  machineCode: string;
  machineId: string;
  licensePath: string;
  mode?: 'offline' | 'online';
  serverUrl?: string;
  onlineGraceExpiresAt?: number;
  lastOnlineCheckAt?: number;
  license?: LicenseInfo;
  error?: string;
}

export interface LicenseActivationResult {
  success: boolean;
  status: LicenseStatus;
  error?: string;
}

// Memory types
export interface MemoryEntry {
  id: string;
  sessionId: string;
  content: string;
  metadata: MemoryMetadata;
  createdAt: number;
}

export interface MemoryMetadata {
  source: string;
  timestamp: number;
  tags: string[];
}

export type MemorySearchScope = 'workspace' | 'global' | 'all';
export type MemorySearchKind = 'core' | 'experience_session' | 'experience_chunk' | 'raw_session';

export interface MemoryTranscriptTurn {
  role: string;
  content: string;
  messageId?: string;
  timestamp?: number;
}

export interface ChunkMemoryItem {
  id: string;
  sessionId: string;
  sourceWorkspace?: string | null;
  sourceWorkspaceLabel?: string;
  sourceSessionId: string;
  sourceSessionTitle?: string;
  sourceSessionDate?: string;
  summary: string;
  details: string;
  keywords: string[];
  sourceTurns: number[];
  rawText: string;
  sessionDate: string;
  createdAt: string;
  ingestedAt: string;
  embedding: number[];
}

export interface SessionMemoryItem {
  id: string;
  sessionId: string;
  sourceWorkspace?: string | null;
  sourceWorkspaceLabel?: string;
  sourceSessionId: string;
  sourceSessionTitle?: string;
  sourceSessionDate?: string;
  summary: string;
  keywords: string[];
  chunkIds: string[];
  rawSession: MemoryTranscriptTurn[];
  sessionDate: string;
  createdAt: string;
  ingestedAt: string;
  embedding: number[];
}

export interface MemoryDebugFileInfo {
  kind: 'core' | 'experience' | 'state' | 'artifacts';
  label: string;
  filePath: string;
  exists: boolean;
  sizeBytes: number;
  updatedAt: number | null;
  sessionCount?: number;
  chunkCount?: number;
}

export interface MemoryDebugFileContent {
  kind: MemoryDebugFileInfo['kind'];
  filePath: string;
  text: string;
  parsed: unknown | null;
  sizeBytes: number;
  updatedAt: number | null;
}

export interface MemoryInspectSessionResult {
  sourceWorkspace?: string | null;
  filePath: string;
  session: SessionMemoryItem;
  chunks: ChunkMemoryItem[];
}

export interface MemoryOverview {
  enabled: boolean;
  storageRoot: string;
  coreFilePath: string;
  experienceFilePath: string;
  stateFilePath: string;
  coreCount: number;
  experienceSessionCount: number;
  experienceChunkCount: number;
  sourceWorkspaceCount: number;
  failedSessionCount: number;
  latestIngestionAt: number | null;
  latestError: string | null;
  currentWorkspace?: {
    workspaceKey: string;
    experienceSessionCount: number;
    experienceChunkCount: number;
  };
  topSourceWorkspaces: Array<{
    workspaceKey: string;
    sessionCount: number;
    chunkCount: number;
  }>;
  assetOverview?: MemoryAssetOverview;
}

export interface MemorySearchResult {
  id: string;
  recordId: string;
  kind: MemorySearchKind;
  title: string;
  summary: string;
  contentPreview: string;
  workspaceKey?: string;
  sourceWorkspace?: string | null;
  sourceWorkspaceLabel?: string;
  sourceSessionId?: string;
  sourceSessionTitle?: string;
  sessionId?: string;
  sessionTitle?: string;
  category?: 'identity' | 'preferences' | 'skills' | 'interests';
  score: number;
  createdAt: number;
  updatedAt?: number;
  keywords?: string[];
  sourceFile?: string;
}

export interface MemoryReadResult extends MemorySearchResult {
  rawText?: string;
  details?: string;
  rawSession?: MemoryTranscriptTurn[];
  sourceTurns?: number[];
  chunkIds?: string[];
  sourceExcerpt?: string;
}

// Permission types
export interface PermissionRequest {
  toolUseId: string;
  toolName: string;
  input: Record<string, unknown>;
  sessionId: string;
}

export type PermissionResult = 'allow' | 'deny' | 'allow_always';

// Sudo password types
export interface SudoPasswordRequest {
  toolUseId: string;
  command: string;
  sessionId: string;
}

// AskUserQuestion display types - kept for rendering historical messages
export interface QuestionOption {
  label: string;
  description?: string;
}

export interface QuestionItem {
  question: string;
  header?: string;
  options?: QuestionOption[];
  multiSelect?: boolean;
}

export interface PermissionRule {
  tool: string;
  pattern?: string;
  action: 'allow' | 'deny' | 'ask';
}

export type PermissionMode = 'guided' | 'full_access';

// IPC Event types
export type ClientEvent =
  | {
      type: 'session.start';
      payload: {
        title: string;
        prompt: string;
        cwd?: string;
        allowedTools?: string[];
        content?: ContentBlock[];
        memoryEnabled?: boolean;
        specializedSkillId?: string;
        agentMode?: 'chat' | 'goal';
      };
    }
  | {
      type: 'session.continue';
      payload: { sessionId: string; prompt: string; content?: ContentBlock[] };
    }
  | { type: 'session.stop'; payload: { sessionId: string } }
  | { type: 'session.rename'; payload: { sessionId: string; title: string } }
  | { type: 'session.delete'; payload: { sessionId: string } }
  | { type: 'session.batchDelete'; payload: { sessionIds: string[] } }
  | { type: 'session.list'; payload: Record<string, never> }
  | { type: 'session.getMessages'; payload: { sessionId: string } }
  | { type: 'session.getTraceSteps'; payload: { sessionId: string } }
  | { type: 'permission.response'; payload: { toolUseId: string; result: PermissionResult } }
  | { type: 'sudo.password.response'; payload: { toolUseId: string; password: string | null } }
  | { type: 'settings.update'; payload: Record<string, unknown> }
  | { type: 'folder.select'; payload: Record<string, never> }
  | { type: 'workdir.get'; payload: Record<string, never> }
  | { type: 'workdir.set'; payload: { path: string; sessionId?: string } }
  | { type: 'workdir.select'; payload: { sessionId?: string; currentPath?: string } };

// Sandbox setup types (app startup)
export type SandboxSetupPhase =
  | 'checking' // Checking WSL/Lima availability
  | 'creating' // Creating Lima instance (macOS only)
  | 'starting' // Starting Lima instance (macOS only)
  | 'installing_node' // Installing Node.js
  | 'installing_python' // Installing Python
  | 'installing_pip' // Installing pip
  | 'installing_deps' // Installing skill dependencies (markitdown, pypdf, etc.)
  | 'ready' // Ready to use
  | 'skipped' // No sandbox needed (native mode)
  | 'error'; // Setup failed

export interface SandboxSetupProgress {
  phase: SandboxSetupPhase;
  message: string;
  detail?: string;
  progress?: number; // 0-100
  error?: string;
}

// Sandbox sync types (per-session file sync)
export type SandboxSyncPhase =
  | 'starting_agent' // Starting WSL/Lima agent
  | 'syncing_files' // Syncing files to sandbox
  | 'syncing_skills' // Copying skills
  | 'ready' // Sync complete
  | 'error'; // Sync failed

export interface SandboxSyncStatus {
  sessionId: string;
  phase: SandboxSyncPhase;
  message: string;
  detail?: string;
  fileCount?: number;
  totalSize?: number;
}

export type ServerEvent =
  | { type: 'stream.message'; payload: { sessionId: string; message: Message } }
  | { type: 'stream.partial'; payload: { sessionId: string; delta: string } }
  | { type: 'stream.thinking'; payload: { sessionId: string; delta: string } }
  | {
      type: 'stream.executionTime';
      payload: { sessionId: string; messageId: string; executionTimeMs: number };
    }
  | {
      type: 'session.status';
      payload: { sessionId: string; status: SessionStatus; error?: string };
    }
  | { type: 'session.update'; payload: { sessionId: string; updates: Partial<Session> } }
  | { type: 'session.list'; payload: { sessions: Session[] } }
  | { type: 'permission.request'; payload: PermissionRequest }
  | { type: 'permission.dismiss'; payload: { toolUseId: string } }
  | { type: 'sudo.password.request'; payload: SudoPasswordRequest }
  | { type: 'sudo.password.dismiss'; payload: { toolUseId: string } }
  | { type: 'trace.step'; payload: { sessionId: string; step: TraceStep } }
  | {
      type: 'trace.update';
      payload: { sessionId: string; stepId: string; updates: Partial<TraceStep> };
    }
  | { type: 'run.update'; payload: { sessionId: string; run: AgentRun } }
  | { type: 'run.snapshot'; payload: { sessionId: string; snapshot: AgentRunSnapshot } }
  | { type: 'folder.selected'; payload: { path: string } }
  | {
      type: 'config.status';
      payload: { isConfigured: boolean; config: AppConfig; permissionMode?: PermissionMode };
    }
  | { type: 'sandbox.progress'; payload: SandboxSetupProgress }
  | { type: 'sandbox.sync'; payload: SandboxSyncStatus }
  | { type: 'skills.storageChanged'; payload: SkillsStorageChangeEvent }
  | {
      type: 'plugins.runtimeApplied';
      payload: { sessionId: string; plugins: Array<{ name: string; path: string }> };
    }
  | { type: 'workdir.changed'; payload: { path: string } }
  | { type: 'session.contextInfo'; payload: { sessionId: string; contextWindow: number } }
  | {
      type: 'navigate.to';
      payload: { page: 'welcome' | 'settings' | 'session'; tab?: string; sessionId?: string };
    }
  | { type: 'native-theme.changed'; payload: { shouldUseDarkColors: boolean } }
  | { type: 'new-session' }
  | { type: 'navigate'; payload: string }
  | { type: 'scheduled-task.error'; payload: { taskId: string; error: string } }
  | {
      type: 'error';
      payload: {
        message: string;
        code?: 'CONFIG_REQUIRED_ACTIVE_SET';
        action?: 'open_api_settings';
      };
    };

// Settings types
export interface Settings {
  theme: AppTheme;
  apiKey?: string;
  defaultTools: string[];
  permissionMode: PermissionMode;
  permissionRules: PermissionRule[];
  globalSkillsPath: string;
  memoryStrategy: 'auto' | 'manual' | 'rolling';
  maxContextTokens: number;
}

// Tool types
export type ToolName =
  | 'read'
  | 'write'
  | 'edit'
  | 'glob'
  | 'grep'
  | 'bash'
  | 'webFetch'
  | 'webSearch';

export interface ToolResult {
  success: boolean;
  output?: string;
  error?: string;
}

// Execution context
export interface ExecutionContext {
  sessionId: string;
  cwd: string;
  mountedPaths: MountedPath[];
  allowedTools: string[];
}

// App Config types
export type ProviderType = 'openrouter' | 'anthropic' | 'custom' | 'openai' | 'gemini' | 'ollama';
export type CustomProtocolType = 'anthropic' | 'openai' | 'gemini';
export type AppTheme = 'dark' | 'light' | 'system';
export type ProviderProfileKey =
  | 'openrouter'
  | 'anthropic'
  | 'openai'
  | 'gemini'
  | 'ollama'
  | 'custom:anthropic'
  | 'custom:openai'
  | 'custom:gemini';
export type ConfigSetId = string;

export interface ProviderProfile {
  apiKey: string;
  baseUrl?: string;
  model: string;
  contextWindow?: number;
  maxTokens?: number;
}

export interface ApiConfigSet {
  id: ConfigSetId;
  name: string;
  isSystem?: boolean;
  provider: ProviderType;
  customProtocol: CustomProtocolType;
  activeProfileKey: ProviderProfileKey;
  profiles: Partial<Record<ProviderProfileKey, ProviderProfile>>;
  enableThinking: boolean;
  updatedAt: string;
}

export interface CreateSetPayload {
  name: string;
  mode: 'blank' | 'clone';
  fromSetId?: string;
}

export interface MemoryModelRuntimeConfig {
  inheritFromActive: boolean;
  provider?: ProviderType;
  customProtocol?: CustomProtocolType;
  apiKey?: string;
  baseUrl?: string;
  model?: string;
  timeoutMs: number;
}

export interface MemoryRuntimeConfig {
  llm: MemoryModelRuntimeConfig;
  embedding: MemoryModelRuntimeConfig;
  useEmbedding: boolean;
  maxNavSteps: number;
  ingestionConcurrency: number;
  storageRoot?: string;
  evalEnabled?: boolean;
  evalWorkspaces?: string[];
  evalMaxRounds?: number;
  evalArtifactsRoot?: string;
  promptIterationRounds?: number;
  autoDreamEnabled?: boolean;
  autoDreamIdleMinutes?: number;
  autoDreamIntervalMinutes?: number;
  syncEnabled?: boolean;
  syncBaseUrl?: string;
  syncToken?: string;
  syncTimeoutMs?: number;
  graphProvider?: 'sqlite' | 'cognee';
  cogneeEnabled?: boolean;
  cogneeBaseUrl?: string;
  cogneeApiKey?: string;
  cogneeBearerToken?: string;
  cogneeDatasetName?: string;
  cogneeTimeoutMs?: number;
}

export interface AppConfig {
  provider: ProviderType;
  apiKey: string;
  baseUrl?: string;
  customProtocol?: CustomProtocolType;
  model: string;
  contextWindow?: number;
  maxTokens?: number;
  activeProfileKey: ProviderProfileKey;
  profiles: Partial<Record<ProviderProfileKey, ProviderProfile>>;
  activeConfigSetId: ConfigSetId;
  configSets: ApiConfigSet[];
  claudeCodePath?: string;
  defaultWorkdir?: string;
  globalSkillsPath?: string;
  theme?: AppTheme;
  sandboxEnabled?: boolean;
  memoryEnabled?: boolean;
  memoryRuntime?: MemoryRuntimeConfig;
  harnessRuntime?: HarnessRuntimeConfig;
  enableThinking?: boolean;
  isConfigured: boolean;
}

export type HarnessPermissionMode = 'inherit' | 'workspace-write' | 'danger-full-access';

export interface HarnessRuntimeConfig {
  repoPath: string;
  homePath: string;
  permissionMode: HarnessPermissionMode;
  timeoutMs: number;
}

export interface HarnessRuntimeStatus {
  ready: boolean;
  repoPath: string;
  homePath: string;
  checks: {
    repository: boolean;
    dependencies: boolean;
    settings: boolean;
    credentials: boolean;
  };
  errors: string[];
}

export type HarnessWebState = 'stopped' | 'starting' | 'running' | 'error';

export interface HarnessWebStatus {
  state: HarnessWebState;
  running: boolean;
  url?: string;
  port?: number;
  pid?: number;
  error?: string;
}

export interface HarnessProvisionInput {
  homePath?: string;
  baseURL: string;
  model: string;
  models?: string[];
  apiKey: string;
}

export interface HarnessProvisionResult {
  homePath: string;
  settingsPath: string;
  credentialsPath: string;
  provider: 'dashscope';
  model: string;
  models: string[];
  credentialsConfigured: true;
}

export interface ProviderPreset {
  name: string;
  baseUrl: string;
  models: { id: string; name: string }[];
  keyPlaceholder: string;
  keyHint: string;
}

export interface ProviderPresets {
  openrouter: ProviderPreset;
  anthropic: ProviderPreset;
  custom: ProviderPreset;
  openai: ProviderPreset;
  gemini: ProviderPreset;
  ollama: ProviderPreset;
}

export interface ProviderModelInfo {
  id: string;
  name: string;
}

export interface ApiTestInput {
  provider: AppConfig['provider'];
  apiKey: string;
  baseUrl?: string;
  customProtocol?: AppConfig['customProtocol'];
  model?: string;
  useLiveRequest?: boolean;
  verificationLevel?: DiagnosticVerificationLevel;
}

export interface ApiTestResult {
  ok: boolean;
  latencyMs?: number;
  status?: number;
  errorType?:
    | 'missing_key'
    | 'missing_base_url'
    | 'unauthorized'
    | 'not_found'
    | 'rate_limited'
    | 'server_error'
    | 'network_error'
    | 'ollama_not_running'
    | 'ollama_loading'
    | 'unknown';
  details?: string;
}

// API Diagnostics types
export type DiagnosticStepName = 'dns' | 'tcp' | 'tls' | 'auth' | 'model';
export type DiagnosticStepStatus = 'pending' | 'running' | 'ok' | 'fail' | 'skip';
export type DiagnosticVerificationLevel = 'fast' | 'deep';
export type DiagnosticAdvisoryCode = 'not_deep_verified' | 'model_loading' | 'manual_model';

export interface DiagnosticStep {
  name: DiagnosticStepName;
  status: DiagnosticStepStatus;
  latencyMs?: number;
  error?: string;
  fix?: string;
}

export interface DiagnosticResult {
  steps: DiagnosticStep[];
  overallOk: boolean;
  /** Which step failed first (null if all ok) */
  failedAt?: DiagnosticStepName;
  totalLatencyMs: number;
  verificationLevel?: DiagnosticVerificationLevel;
  advisoryCode?: DiagnosticAdvisoryCode;
  advisoryText?: string;
  /** Present when the run was skipped (e.g. 'concurrent_run') */
  skippedReason?: string;
}

export interface DiagnosticInput {
  provider: AppConfig['provider'];
  apiKey: string;
  baseUrl?: string;
  customProtocol?: AppConfig['customProtocol'];
  model?: string;
  verificationLevel?: DiagnosticVerificationLevel;
}

export interface LocalServiceInfo {
  type: 'ollama';
  baseUrl: string;
  models?: string[];
}

export type LocalOllamaDiscoveryStatus = 'unavailable' | 'service_available' | 'models_available';

export interface LocalOllamaDiscoveryResult {
  available: boolean;
  baseUrl: string;
  models?: string[];
  status: LocalOllamaDiscoveryStatus;
}

// MCP types
export interface MCPServerInfo {
  id: string;
  name: string;
  connected: boolean;
  toolCount: number;
  tools?: MCPToolInfo[];
}

export interface MCPToolInfo {
  name: string;
  description: string;
  serverId: string;
  serverName: string;
}
