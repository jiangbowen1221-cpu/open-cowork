/**
 * @module main/session/session-manager
 *
 * Session lifecycle manager (957 lines).
 *
 * Responsibilities:
 * - Session CRUD: create, continue, stop, delete, list
 * - Chat history persistence to SQLite via DatabaseInstance
 * - Workspace-scoped sessions with sandbox integration
 * - Delegates AI execution to ClaudeAgentRunner
 *
 * Dependencies: database, agent-runner, config-store, mcp-manager, sandbox-adapter
 */
import { v4 as uuidv4 } from 'uuid';
import * as fs from 'fs';
import * as path from 'path';
import type {
  Session,
  Message,
  ServerEvent,
  PermissionResult,
  ContentBlock,
  TextContent,
  TraceStep,
  FileAttachmentContent,
  AgentRun,
  AgentRunSnapshot,
  Skill,
} from '../../renderer/types';
import type { DatabaseInstance, TraceStepRow } from '../db/database';
import { PathResolver } from '../sandbox/path-resolver';
import {
  SandboxAdapter,
  getSandboxAdapter,
  initializeSandbox,
  reinitializeSandbox,
} from '../sandbox/sandbox-adapter';
import { SandboxSync } from '../sandbox/sandbox-sync';
import { ClaudeAgentRunner } from '../claude/agent-runner';
import { configStore } from '../config/config-store';
import { MCPManager } from '../mcp/mcp-manager';
import { mcpConfigStore } from '../mcp/mcp-config-store';
import { PluginRuntimeService } from '../skills/plugin-runtime-service';
import type { SkillsManager } from '../skills/skills-manager';
import { AgentRuntimeExtensionManager } from '../extensions/agent-runtime-extension-manager';
import { forgetSessionPermissions, getPermissionMode } from '../config/permission-rules-store';
import {
  log,
  logError,
  logWarn,
  logCtx,
  logCtxError,
  runWithLogContext,
  generateTraceId,
} from '../utils/logger';
import { maybeGenerateSessionTitle } from './session-title-flow';
import {
  buildTitlePrompt,
  getDefaultTitleFromPrompt,
  normalizeGeneratedTitle,
} from './session-title-utils';
import { generateTitleWithClaudeSdk } from '../claude/claude-sdk-one-shot';
import { buildScheduledTaskTitle } from '../../shared/schedule/task-title';
import { AgentRunStore, type AgentRunRow, type AgentRunStatus } from '../run/run-store';
import { buildRecoveryPrompt, buildRunSnapshot } from '../run/run-snapshot';
import { classifyAgentFailure } from '../claude/tool-failure-classifier';
import { RunnerAgentEngine, type AgentEngine, type AgentEngineName } from '../engine/agent-engine';
import { chooseAgentEngine } from '../engine/agent-engine-router';
import { HarnessAgentEngine } from '../harness/harness-agent-engine';
import {
  buildWorkflowPromptPrefix,
  classifyTaskKind,
  getWorkflowPolicy,
  type TaskKind,
} from '../workflow/task-workflow';
import { evaluateCadWorkflow } from '../workflow/cad-workflow';
import {
  loadSkillArtifactContract,
  runArtifactValidationWithRepair,
} from '../workflow/artifact-validation';
import { getBusinessSkillName } from '../../shared/skill-business';
import { isSkillRunnable } from '../skills/skill-runtime-readiness';
import { GoalOrchestrator } from '../goal/goal-orchestrator';
import { createGoalRoleRuntime } from '../goal/goal-role-runtime';
import { buildGoalWorkerContext } from '../goal/goal-role-prompts';
import {
  buildAssistantResponseEvidence,
  buildWorkspaceCheckpoint,
  buildWorkspaceGitEvidence,
  captureWorkspaceGitState,
  collectWorkspaceArtifactEvidence,
  collectGoalEvidenceFromTrace,
  compareWorkspaceCheckpoint,
  formatWorkspaceGitStateForVerifier,
  type WorkspaceCheckpoint,
} from '../goal/goal-evidence';
import type { GoalRecord } from '../goal/goal-types';
import type { PrecisionExecutionContext } from '../goal/precision-mode-policy';
import {
  buildGoalFinalReportFacts,
  renderGoalFinalReport,
  type GoalFinalReportFacts,
} from '../goal/goal-final-report';

interface AgentRunner {
  run(session: Session, prompt: string, existingMessages: Message[]): Promise<void>;
  cancel(sessionId: string): void;
  clearSdkSession?(sessionId: string): void;
  clearAllSdkSessions?(): void;
}

interface QueuedPrompt {
  prompt: string;
  content?: ContentBlock[];
  resumeFromRunId?: string;
  resumeGoalId?: string;
}

const WORKSPACE_MOUNT_VIRTUAL_PATH = '/mnt/workspace';
const TITLE_GENERATION_TIMEOUT_MS = 20000;

export class SessionManager {
  private db: DatabaseInstance;
  private sendToRenderer: (event: ServerEvent) => void;
  private pathResolver: PathResolver;
  private sandboxAdapter: SandboxAdapter;
  private agentRunner!: AgentRunner;
  private agentEngines: Map<AgentEngineName, AgentEngine> = new Map();
  private mcpManager: MCPManager;
  private pluginRuntimeService?: PluginRuntimeService;
  private skillsManager?: SkillsManager;
  private extensionManager?: AgentRuntimeExtensionManager;
  private activeSessions: Map<string, AbortController> = new Map();
  private goalRoleControllers: Map<string, AbortController> = new Map();
  private promptQueues: Map<string, QueuedPrompt[]> = new Map();
  private pendingPermissions: Map<string, (result: PermissionResult) => void> = new Map();
  private pendingSudoPasswords: Map<
    string,
    { sessionId: string; resolve: (password: string | null) => void }
  > = new Map();
  private sandboxInitPromises: Map<string, Promise<void>> = new Map();
  private sessionTitleAttempts: Set<string> = new Set();
  private titleGenerationTokens: Map<string, symbol> = new Map();
  private messageCache: Map<string, Message[]> = new Map();
  private runStore?: AgentRunStore;
  private static readonly MAX_CACHE_SIZE = 100;

  constructor(
    db: DatabaseInstance,
    sendToRenderer: (event: ServerEvent) => void,
    pluginRuntimeService?: PluginRuntimeService,
    extensionManager?: AgentRuntimeExtensionManager,
    skillsManager?: SkillsManager
  ) {
    this.db = db;
    let recoveredRuns: AgentRunRow[] = [];
    if (db.raw) {
      try {
        this.runStore = new AgentRunStore(db.raw);
        recoveredRuns = this.runStore.recoverInterruptedRuns();
        this.runStore.recoverInterruptedGoals();
      } catch (error) {
        logWarn(
          '[SessionManager] Failed to initialize run store; continuing without run state:',
          error
        );
      }
    }
    this.sendToRenderer = (event) => {
      if (event.type === 'trace.step') {
        this.saveTraceStep(event.payload.sessionId, event.payload.step);
        this.updateActiveRunPhase(
          event.payload.sessionId,
          this.phaseFromTraceStep(event.payload.step)
        );
      }
      if (event.type === 'trace.update') {
        this.updateTraceStep(event.payload.stepId, event.payload.updates);
        if (
          event.payload.updates.status === 'completed' ||
          event.payload.updates.status === 'error'
        ) {
          const activeRun = this.runStore?.getActiveBySession(event.payload.sessionId);
          if (activeRun) {
            this.saveRunSnapshot(
              event.payload.sessionId,
              activeRun.id,
              event.payload.updates.status === 'completed' ? 'tool_completed' : 'tool_failed'
            );
          }
        }
      }
      sendToRenderer(event);
    };
    for (const recoveredRun of recoveredRuns) this.emitRunUpdate(recoveredRun);
    this.pathResolver = new PathResolver();
    this.sandboxAdapter = getSandboxAdapter();
    this.pluginRuntimeService = pluginRuntimeService;
    this.extensionManager = extensionManager;
    this.skillsManager = skillsManager;

    // Initialize MCP Manager
    this.mcpManager = new MCPManager();
    this.initializeMCP();

    // Create agent runner based on current config
    this.createAgentRunner();

    log('[SessionManager] Initialized with persistent database and MCP support');
  }

  /**
   * Create agent runner based on current config
   * Can be called to recreate runner when config changes
   */
  private createAgentRunner(): void {
    const runner = this.createClaudeAgentRunner();
    this.agentRunner = runner;
    this.agentEngines = new Map<AgentEngineName, AgentEngine>([
      ['pi', new RunnerAgentEngine('pi', runner)],
      [
        'harness',
        new HarnessAgentEngine({
          sendToRenderer: this.sendToRenderer,
          saveMessage: (message) => this.saveMessage(message),
          extensionManager: this.extensionManager,
          getConfig: () => configStore.getAll(),
          getPermissionMode,
        }),
      ],
    ]);
    log('[SessionManager] Using 阿拉丁智能系统 agent runner');
  }

  private cancelAgentEngines(sessionId: string): void {
    for (const engine of this.agentEngines.values()) {
      engine.cancel(sessionId);
    }
  }

  private getAgentEngine(taskKind: TaskKind): AgentEngine {
    const engineName = chooseAgentEngine({
      taskKind,
      engineHints: this.extensionManager?.getEngineHints(),
    });
    const selected = this.agentEngines.get(engineName);
    if (selected) {
      return selected;
    }
    logWarn(`[SessionManager] Agent engine ${engineName} is not registered; falling back to pi`);
    const fallback = this.agentEngines.get('pi');
    if (fallback) {
      return fallback;
    }
    const runner = new RunnerAgentEngine('pi', this.agentRunner);
    this.agentEngines.set('pi', runner);
    return runner;
  }

  private runAgentTask(
    session: Session,
    prompt: string,
    existingMessages: Message[],
    taskKind: TaskKind
  ): Promise<void> {
    return this.getAgentEngine(taskKind).run(session, prompt, existingMessages);
  }

  private assertGoalWorkerActive(goalId: string, signal?: AbortSignal): void {
    const latest = this.runStore?.getGoal(goalId);
    if (signal?.aborted || latest?.status !== 'executing') {
      const error = new Error('Goal worker stopped before the next side effect.');
      error.name = 'AbortError';
      throw error;
    }
  }

  private async runGoalAgentTask(input: {
    session: Session;
    objective: string;
    workflowPrompt: string;
    messagesForContext: Message[];
    taskKind: TaskKind;
    userMessageId: string;
    resumeFromRunId?: string;
    resumeGoalId?: string;
  }): Promise<void> {
    if (!this.runStore) throw new Error('目标运行时需要可用的持久化数据库。');
    const roles = createGoalRoleRuntime({ getConfig: () => configStore.getAll() });
    const roleController = new AbortController();
    this.goalRoleControllers.get(input.session.id)?.abort();
    this.goalRoleControllers.set(input.session.id, roleController);
    const workspaceRoot = input.session.cwd || process.cwd();
    const precisionContext = await this.buildPrecisionExecutionContext(
      input.session,
      input.objective,
      input.taskKind
    );
    let previousRunId = input.resumeFromRunId;
    let resumeReconciled = false;
    const orchestrator = new GoalOrchestrator({
      store: this.runStore,
      planner: roles.planner,
      verifier: roles.verifier,
      strategist: roles.strategist,
      signal: roleController.signal,
      worker: async ({
        goal,
        objective,
        planBaseline,
        currentPlan,
        gaps,
        strategy,
        workerRound,
        signal,
      }) => {
        this.assertGoalWorkerActive(goal.id, signal);
        const workerStartedAt = Date.now();
        const messagesBefore = this.getMessages(input.session.id).length;
        const tracesBefore = this.getTraceSteps(input.session.id).length;
        const workspaceBefore = await captureWorkspaceGitState(workspaceRoot);
        this.assertGoalWorkerActive(goal.id, signal);
        if (input.resumeGoalId && !resumeReconciled) {
          resumeReconciled = true;
          const priorCheckpointEvidence = [...(this.runStore?.listGoalEvidence(goal.id) || [])]
            .reverse()
            .find((item) => item.metadata?.workspaceCheckpoint);
          const priorCheckpoint = priorCheckpointEvidence?.metadata?.workspaceCheckpoint;
          if (priorCheckpoint && typeof priorCheckpoint === 'object') {
            const comparison = await compareWorkspaceCheckpoint(
              workspaceRoot,
              priorCheckpoint as WorkspaceCheckpoint
            );
            this.assertGoalWorkerActive(goal.id, signal);
            this.runStore?.addGoalEvidence(
              goal.id,
              {
                kind: 'checkpoint',
                summary: `恢复前已重新核验目标文件：${
                  comparison.changed.length + comparison.created.length + comparison.deleted.length
                } 个状态变化`,
                source: workspaceRoot,
                metadata: {
                  resumeComparison: comparison,
                  priorCheckpointEvidenceId: priorCheckpointEvidence?.id,
                },
              },
              { expectedEvidenceEpoch: goal.evidenceEpoch }
            );
          }
        }
        this.assertGoalWorkerActive(goal.id, signal);
        const checkpointEvidence = buildWorkspaceGitEvidence(workspaceBefore, workspaceBefore)[0];
        this.runStore?.addGoalEvidence(goal.id, checkpointEvidence, {
          expectedEvidenceEpoch: goal.evidenceEpoch,
        });
        const evidence = this.runStore?.listGoalEvidence(goal.id) || [];
        const goalContext = buildGoalWorkerContext({
          objective,
          planBaseline,
          currentPlan,
          gaps,
          completedWork: evidence
            .filter((item) => item.passed)
            .slice(-12)
            .map((item) => item.summary),
          keyDecisions: strategy?.changedApproach || [],
          keyFiles: evidence
            .filter((item) => item.kind === 'changed_file')
            .slice(-20)
            .map((item) => item.source),
          evidenceSummary: evidence.slice(-20).map((item) => item.summary),
          nextStep:
            gaps.length > 0
              ? `优先修复：${gaps.map((gap) => gap.summary).join('；')}`
              : '按当前计划执行并运行真实验证',
        });
        const workerPrompt = `${goalContext}\n\n${input.workflowPrompt}`;
        this.assertGoalWorkerActive(goal.id, signal);
        const run = this.startRun({
          session: input.session,
          userMessageId: input.userMessageId,
          prompt: workerPrompt,
          taskKind: input.taskKind,
          resumeFromRunId: previousRunId,
          goalId: goal.id,
        });
        if (!run) throw new Error('无法创建目标工作运行记录。');
        previousRunId = run.id;
        if (!goal.rootRunId) this.runStore?.updateGoalProgress(goal.id, { rootRunId: run.id });
        this.updateRun(run.id, { phase: `goal_worker_round_${workerRound}` });

        try {
          this.assertGoalWorkerActive(goal.id, signal);
          await this.runAgentTask(
            input.session,
            workerPrompt,
            workerRound === 1 ? input.messagesForContext : this.getMessages(input.session.id),
            input.taskKind
          );
          this.assertGoalWorkerActive(goal.id, signal);
          const currentRun = this.runStore?.get(run.id);
          if (currentRun?.status !== 'cancelled') {
            this.runStore?.complete(run.id);
            this.emitRunUpdate(this.runStore?.get(run.id));
          }
          this.saveRunSnapshot(input.session.id, run.id, 'goal_worker_completed');
        } catch (error) {
          const latestGoal = this.runStore?.getGoal(goal.id);
          if (signal?.aborted || latestGoal?.status !== 'executing') throw error;
          const workspaceAfterFailure = await captureWorkspaceGitState(workspaceRoot);
          const workspaceFailureEvidence = buildWorkspaceGitEvidence(
            workspaceBefore,
            workspaceAfterFailure
          ).slice(1);
          const traceFailureEvidence = collectGoalEvidenceFromTrace(
            this.getTraceSteps(input.session.id).slice(tracesBefore)
          );
          for (const item of [...traceFailureEvidence, ...workspaceFailureEvidence]) {
            this.runStore?.addGoalEvidence(goal.id, item, {
              expectedEvidenceEpoch: goal.evidenceEpoch,
            });
          }
          const failureOwnedPaths = workspaceFailureEvidence
            .filter((item) => item.kind === 'changed_file')
            .map((item) => item.source);
          const failureCheckpoint = await buildWorkspaceCheckpoint(
            workspaceRoot,
            failureOwnedPaths
          );
          this.runStore?.addGoalEvidence(
            goal.id,
            {
              kind: 'checkpoint',
              summary: `失败轮次已保存 ${failureOwnedPaths.length} 个目标文件检查点`,
              source: workspaceRoot,
              metadata: { workspaceCheckpoint: failureCheckpoint, workerRound, failedRound: true },
            },
            { expectedEvidenceEpoch: goal.evidenceEpoch }
          );
          const currentRun = this.runStore?.get(run.id);
          if (currentRun?.status !== 'cancelled') {
            this.runStore?.fail(run.id, classifyAgentFailure(error));
            this.emitRunUpdate(this.runStore?.get(run.id));
          }
          this.saveRunSnapshot(input.session.id, run.id, 'goal_worker_failed');
          const retrySafe =
            failureOwnedPaths.length === 0 &&
            traceFailureEvidence.length > 0 &&
            traceFailureEvidence.every((item) => item.metadata?.idempotent === true);
          const workerError = error instanceof Error ? error : new Error(String(error));
          Object.assign(workerError, { goalRetrySafe: retrySafe });
          throw workerError;
        }

        const newMessages = this.getMessages(input.session.id).slice(messagesBefore);
        const output = newMessages
          .filter((message) => message.role === 'assistant')
          .flatMap((message) => message.content)
          .filter((block): block is TextContent => block.type === 'text')
          .map((block) => block.text)
          .join('\n')
          .trim();
        const traceEvidence = collectGoalEvidenceFromTrace(
          this.getTraceSteps(input.session.id).slice(tracesBefore)
        );
        const responseEvidence = buildAssistantResponseEvidence(output);
        const workspaceAfter = await captureWorkspaceGitState(workspaceRoot);
        const workspaceEvidence = buildWorkspaceGitEvidence(workspaceBefore, workspaceAfter).slice(
          1
        );
        const artifactEvidence = await collectWorkspaceArtifactEvidence(
          workspaceRoot,
          goal.objective,
          {
            modifiedAfterMs: workerStartedAt,
            expectedPatterns: precisionContext.skill?.artifactPatterns,
          }
        );
        const goalOwnedPaths = workspaceEvidence
          .filter((item) => item.kind === 'changed_file')
          .map((item) => item.source);
        const goalOwnedCheckpoint = await buildWorkspaceCheckpoint(workspaceRoot, goalOwnedPaths);
        this.runStore?.addGoalEvidence(
          goal.id,
          {
            kind: 'checkpoint',
            summary: `工作轮次已保存 ${goalOwnedPaths.length} 个目标文件检查点`,
            source: workspaceRoot,
            metadata: { workspaceCheckpoint: goalOwnedCheckpoint, workerRound },
          },
          { expectedEvidenceEpoch: goal.evidenceEpoch }
        );
        const tokensUsed = newMessages.reduce(
          (sum, message) =>
            sum + (message.tokenUsage?.input || 0) + (message.tokenUsage?.output || 0),
          0
        );
        return {
          output,
          summary: output.slice(0, 4_000) || '工作轮次已结束，但没有可用的文字总结。',
          evidence: [
            ...traceEvidence,
            ...responseEvidence,
            ...workspaceEvidence,
            ...artifactEvidence,
          ],
          workspaceDiff: formatWorkspaceGitStateForVerifier(workspaceAfter),
          tokensUsed,
        };
      },
    });

    try {
      const finalGoal = await orchestrator.run({
        goalId: input.resumeGoalId,
        sessionId: input.session.id,
        objective: input.objective,
        name: input.session.title || input.objective.slice(0, 40),
        classification: {
          taskKind: input.taskKind,
          source: 'session-task-classifier',
        },
        precisionContext,
      });
      try {
        await this.emitGoalFinalReport(input.session, finalGoal, roles.summarizer);
      } catch (error) {
        logWarn('[SessionManager] Failed to publish precision-mode final report:', error);
      }
    } finally {
      if (this.goalRoleControllers.get(input.session.id) === roleController) {
        this.goalRoleControllers.delete(input.session.id);
      }
    }
  }

  private async emitGoalFinalReport(
    session: Session,
    goal: GoalRecord,
    summarize: (facts: GoalFinalReportFacts) => Promise<string>
  ): Promise<void> {
    if (!this.runStore) return;
    const evidence = this.runStore.listGoalEvidence(goal.id, {
      evidenceEpoch: goal.evidenceEpoch,
    });
    const facts = buildGoalFinalReportFacts(goal, evidence);
    let polishedOverview: string | undefined;
    if (!['paused', 'interrupted', 'cancelled'].includes(goal.status)) {
      try {
        polishedOverview = await summarize(facts);
      } catch (error) {
        logWarn('[SessionManager] Goal final summary polish failed; using template:', error);
      }
    }
    const message: Message = {
      id: uuidv4(),
      sessionId: session.id,
      role: 'assistant',
      content: [{ type: 'text', text: renderGoalFinalReport(facts, polishedOverview) }],
      timestamp: Date.now(),
    };
    this.saveMessage(message);
    this.sendToRenderer({
      type: 'stream.message',
      payload: { sessionId: session.id, message },
    });
    this.runStore.addGoalEvent(goal.id, 'goal_user_summary_emitted', {
      status: goal.status,
      evidenceEpoch: goal.evidenceEpoch,
      polished: Boolean(polishedOverview),
      messageId: message.id,
    });
  }

  private createClaudeAgentRunner(): ClaudeAgentRunner {
    return new ClaudeAgentRunner(
      {
        sendToRenderer: this.sendToRenderer,
        saveMessage: (message: Message) => this.saveMessage(message),
        requestSudoPassword: (sessionId: string, toolUseId: string, command: string) =>
          this.requestSudoPassword(sessionId, toolUseId, command),
        requestPermission: (
          sessionId: string,
          toolUseId: string,
          toolName: string,
          input: Record<string, unknown>
        ) => this.requestPermission(sessionId, toolUseId, toolName, input),
      },
      this.pathResolver,
      this.mcpManager,
      this.pluginRuntimeService,
      this.skillsManager,
      this.extensionManager
    );
  }

  /**
   * Notify that API config changed.
   * Model/apiKey/baseUrl changes are picked up per-query via configStore.getAll()
   * and hot-swapped via piSession.setModel(). No need to recreate the runner.
   */
  reloadConfig(): void {
    log('[SessionManager] API config changed — will apply on next query');
  }

  /**
   * Reinitialize MCP servers (call only when MCP config actually changes)
   */
  async reloadMCP(): Promise<void> {
    log('[SessionManager] Reloading MCP servers');
    await this.initializeMCP();
  }

  /**
   * Invalidate cached MCP servers config so the next query rebuilds tools.
   * Call after MCP server add/update/delete.
   */
  invalidateMcpServersCache(): void {
    if (this.agentRunner && 'invalidateMcpServersCache' in this.agentRunner) {
      (this.agentRunner as ClaudeAgentRunner).invalidateMcpServersCache();
    }
  }

  /**
   * Invalidate skills setup so the next query re-links skills.
   * Call after skill install/uninstall/toggle.
   */
  invalidateSkillsSetup(): void {
    if (this.agentRunner && 'invalidateSkillsSetup' in this.agentRunner) {
      (this.agentRunner as ClaudeAgentRunner).invalidateSkillsSetup();
    }
  }

  /**
   * Reinitialize sandbox adapter (call only when sandbox config changes)
   */
  async reloadSandbox(): Promise<void> {
    await this.reinitializeSandboxAsync();
  }

  /**
   * Reinitialize sandbox adapter asynchronously
   */
  private async reinitializeSandboxAsync(): Promise<void> {
    try {
      log('[SessionManager] Reinitializing sandbox adapter...');
      await reinitializeSandbox();
      this.sandboxAdapter = getSandboxAdapter();
      log('[SessionManager] Sandbox adapter reinitialized, mode:', this.sandboxAdapter.mode);
    } catch (error) {
      logError('[SessionManager] Failed to reinitialize sandbox:', error);
    }
  }

  /**
   * Initialize MCP servers from configuration
   */
  private async initializeMCP(): Promise<void> {
    try {
      const servers = mcpConfigStore.getEnabledServers();
      await this.mcpManager.initializeServers(servers);
      log(`[SessionManager] Initialized ${servers.length} MCP servers`);
    } catch (error) {
      logError('[SessionManager] Failed to initialize MCP servers:', error);
      this.sendToRenderer({
        type: 'error',
        payload: {
          message: `Failed to initialize MCP servers: ${error instanceof Error ? error.message : String(error)}`,
        },
      });
    }
  }

  /**
   * Get MCP manager instance
   */
  getMCPManager(): MCPManager {
    return this.mcpManager;
  }

  /**
   * Get sandbox adapter instance
   */
  getSandboxAdapter(): SandboxAdapter {
    return this.sandboxAdapter;
  }

  // Create and start a new session
  async startSession(
    title: string,
    prompt: string,
    cwd?: string,
    allowedTools?: string[],
    content?: ContentBlock[],
    memoryEnabled?: boolean,
    specializedSkillId?: string,
    agentMode: NonNullable<Session['agentMode']> = 'chat'
  ): Promise<Session> {
    log('[SessionManager] Starting new session:', title);

    let specializedSkill: Session['specializedSkill'];
    if (specializedSkillId) {
      const skill = (await this.skillsManager?.listSkills())?.find(
        (candidate) => candidate.id === specializedSkillId && isSkillRunnable(candidate)
      );
      if (!skill) throw new Error('该专项能力已被停用、删除或暂不可运行，请返回专项应用重新选择。');
      specializedSkill = {
        id: skill.id,
        name: skill.name,
        displayName: getBusinessSkillName(skill),
      };
    }
    const session = this.createSession(
      title,
      cwd,
      allowedTools,
      memoryEnabled,
      specializedSkill,
      agentMode
    );

    // Save to database
    this.saveSession(session);

    // Start processing the prompt with content blocks
    this.enqueuePrompt(session, prompt, content);

    return session;
  }

  // Create a new session object
  private buildMountedPaths(cwd?: string): Session['mountedPaths'] {
    if (!cwd) {
      return [];
    }
    return [{ virtual: WORKSPACE_MOUNT_VIRTUAL_PATH, real: cwd }];
  }

  private createSession(
    title: string,
    cwd?: string,
    allowedTools?: string[],
    memoryEnabled?: boolean,
    specializedSkill?: Session['specializedSkill'],
    agentMode: NonNullable<Session['agentMode']> = 'chat'
  ): Session {
    const now = Date.now();
    // Prefer frontend-provided cwd; fallback to env vars if provided
    const envCwd = process.env.YUMA_AGENT_WORKDIR || process.env.WORKDIR || process.env.DEFAULT_CWD;
    const effectiveCwd = cwd || envCwd;
    const resolvedMemoryEnabled =
      typeof memoryEnabled === 'boolean'
        ? memoryEnabled
        : configStore.get('memoryEnabled') !== false;
    return {
      id: uuidv4(),
      title,
      status: 'idle',
      cwd: effectiveCwd,
      mountedPaths: this.buildMountedPaths(effectiveCwd),
      allowedTools: allowedTools || [
        'askuserquestion',
        'todowrite',
        'todoread',
        'webfetch',
        'websearch',
        'read',
        'write',
        'edit',
        'list_directory',
        'glob',
        'grep',
      ],
      memoryEnabled: resolvedMemoryEnabled,
      model: configStore.get('model') || undefined,
      mode: specializedSkill ? 'specialized' : 'general',
      agentMode,
      ...(specializedSkill ? { specializedSkill } : {}),
      createdAt: now,
      updatedAt: now,
    };
  }

  // Save session to database
  private saveSession(session: Session) {
    this.db.sessions.create({
      id: session.id,
      title: session.title,
      claude_session_id: session.claudeSessionId || null,
      openai_thread_id: session.openaiThreadId || null,
      status: session.status,
      cwd: session.cwd || null,
      mounted_paths: JSON.stringify(session.mountedPaths),
      allowed_tools: JSON.stringify(session.allowedTools),
      memory_enabled: session.memoryEnabled ? 1 : 0,
      model: session.model || null,
      mode: session.mode || 'general',
      agent_mode: session.agentMode || 'chat',
      specialized_skill_id: session.specializedSkill?.id || null,
      specialized_skill_name: session.specializedSkill?.name || null,
      specialized_skill_display_name: session.specializedSkill?.displayName || null,
      created_at: session.createdAt,
      updated_at: session.updatedAt,
    });
  }

  // Load session from database
  private loadSession(sessionId: string): Session | null {
    const row = this.db.sessions.get(sessionId);
    if (!row) return null;

    let mountedPaths;
    try {
      mountedPaths = JSON.parse(row.mounted_paths);
    } catch (e) {
      logError('[SessionManager] Failed to parse mounted_paths:', e);
      mountedPaths = [];
    }

    let allowedTools;
    try {
      allowedTools = JSON.parse(row.allowed_tools);
    } catch (e) {
      logError('[SessionManager] Failed to parse allowed_tools:', e);
      allowedTools = [];
    }

    return {
      id: row.id,
      title: row.title,
      claudeSessionId: row.claude_session_id || undefined,
      openaiThreadId: row.openai_thread_id || undefined,
      status: row.status as Session['status'],
      cwd: row.cwd || undefined,
      mountedPaths,
      allowedTools,
      memoryEnabled: row.memory_enabled === 1,
      model: row.model || undefined,
      mode: row.mode === 'specialized' ? 'specialized' : 'general',
      agentMode: row.agent_mode === 'goal' ? 'goal' : 'chat',
      ...(row.mode === 'specialized' && row.specialized_skill_id && row.specialized_skill_name
        ? {
            specializedSkill: {
              id: row.specialized_skill_id,
              name: row.specialized_skill_name,
              displayName: row.specialized_skill_display_name || row.specialized_skill_name,
            },
          }
        : {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  // List all sessions
  private safeParseArray<T = unknown>(value: string | null | undefined): T[] {
    if (!value) {
      return [];
    }
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }

  listSessions(): Session[] {
    const rows = this.db.sessions.getAll();

    return rows.map((row) => {
      let mountedPaths;
      try {
        mountedPaths = JSON.parse(row.mounted_paths);
      } catch (e) {
        logError('[SessionManager] Failed to parse mounted_paths:', e);
        mountedPaths = [];
      }

      let allowedTools;
      try {
        allowedTools = JSON.parse(row.allowed_tools);
      } catch (e) {
        logError('[SessionManager] Failed to parse allowed_tools:', e);
        allowedTools = [];
      }

      return {
        id: row.id,
        title: row.title,
        claudeSessionId: row.claude_session_id || undefined,
        openaiThreadId: row.openai_thread_id || undefined,
        status: row.status as Session['status'],
        cwd: row.cwd || undefined,
        mountedPaths,
        allowedTools,
        memoryEnabled: row.memory_enabled === 1,
        model: row.model || undefined,
        mode: row.mode === 'specialized' ? 'specialized' : 'general',
        agentMode: row.agent_mode === 'goal' ? 'goal' : 'chat',
        ...(row.mode === 'specialized' && row.specialized_skill_id && row.specialized_skill_name
          ? {
              specializedSkill: {
                id: row.specialized_skill_id,
                name: row.specialized_skill_name,
                displayName: row.specialized_skill_display_name || row.specialized_skill_name,
              },
            }
          : {}),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    });
  }

  // Continue an existing session
  async continueSession(
    sessionId: string,
    prompt: string,
    content?: ContentBlock[]
  ): Promise<void> {
    log('[SessionManager] Continuing session:', sessionId);

    const session = this.loadSession(sessionId);
    if (!session) {
      throw new Error(`Session not found: ${sessionId}`);
    }

    if (session.mode === 'specialized' && session.specializedSkill) {
      const skill = (await this.skillsManager?.listSkills())?.find(
        (candidate) => candidate.id === session.specializedSkill!.id && isSkillRunnable(candidate)
      );
      if (!skill)
        throw new Error(
          `专项能力“${session.specializedSkill.displayName}”已失效，请返回专项应用重新选择。`
        );
    }

    this.enqueuePrompt(session, prompt, content);
  }

  resumeRun(runId: string): { accepted: true; sessionId: string; parentRunId: string } {
    if (!this.runStore) throw new Error('Run recovery is unavailable');
    const priorRun = this.runStore.get(runId);
    if (!priorRun) throw new Error(`Run not found: ${runId}`);
    if (!['interrupted', 'failed'].includes(priorRun.status)) {
      throw new Error(`Run ${runId} is not resumable from status ${priorRun.status}`);
    }
    const snapshot = this.runStore.getLatestSnapshotByRun(runId);
    if (!snapshot) throw new Error(`No recovery snapshot exists for run ${runId}`);
    const session = this.loadSession(priorRun.session_id);
    if (!session) throw new Error(`Session not found: ${priorRun.session_id}`);
    const recoveryPrompt = buildRecoveryPrompt({ run: priorRun, snapshot: snapshot.snapshot });
    this.enqueuePrompt(session, recoveryPrompt, undefined, runId);
    return { accepted: true, sessionId: session.id, parentRunId: runId };
  }

  getLatestRun(sessionId: string): AgentRun | null {
    const run = this.runStore?.getLatestBySession(sessionId);
    return run ? this.toAgentRun(run) : null;
  }

  getLatestRunSnapshot(sessionId: string): AgentRunSnapshot | null {
    const snapshot = this.runStore?.getLatestSnapshot(sessionId);
    return snapshot ? this.toAgentRunSnapshot(snapshot) : null;
  }

  getLatestGoal(sessionId: string): GoalRecord | null {
    return this.runStore?.getLatestGoalBySession(sessionId) || null;
  }

  pauseGoal(goalId: string): GoalRecord {
    if (!this.runStore) throw new Error('目标运行时不可用。');
    const goal = this.runStore.getGoal(goalId);
    if (!goal) throw new Error(`Goal not found: ${goalId}`);
    const paused = this.runStore.transitionGoal(goalId, 'paused', {
      currentAction: '用户已暂停，全部进度和证据已保存',
    });
    const cancelledRun = this.runStore.cancelActiveBySession(goal.sessionId, 'Goal paused by user');
    this.emitRunUpdate(cancelledRun);
    this.goalRoleControllers.get(goal.sessionId)?.abort();
    this.cancelAgentEngines(goal.sessionId);
    return paused;
  }

  resumeGoal(goalId: string): GoalRecord {
    if (!this.runStore) throw new Error('目标运行时不可用。');
    const goal = this.runStore.getGoal(goalId);
    if (!goal) throw new Error(`Goal not found: ${goalId}`);
    if (!['paused', 'interrupted', 'blocked', 'budget_limited'].includes(goal.status)) {
      throw new Error(`目标当前状态 ${goal.status} 不支持继续。`);
    }
    const session = this.loadSession(goal.sessionId);
    if (!session) throw new Error(`Session not found: ${goal.sessionId}`);
    const previousRun = this.runStore.getLatestByGoal(goal.id);
    const claimed = this.runStore.claimGoalForResume(goal.id, {
      phase: 'execution',
      currentAction: '已领取恢复请求，正在重新核验上次运行与文件状态',
    });
    try {
      this.enqueuePrompt(
        session,
        `继续未完成目标：${goal.objective}`,
        undefined,
        previousRun?.id,
        goal.id
      );
    } catch (error) {
      this.runStore.transitionGoal(goal.id, 'paused', {
        currentAction: '恢复请求入队失败，目标保持暂停',
      });
      throw error;
    }
    return claimed;
  }

  cancelGoal(goalId: string): GoalRecord {
    if (!this.runStore) throw new Error('目标运行时不可用。');
    const goal = this.runStore.getGoal(goalId);
    if (!goal) throw new Error(`Goal not found: ${goalId}`);
    const cancelled = this.runStore.transitionGoal(goalId, 'cancelled', {
      currentAction: '用户已取消目标',
    });
    const cancelledRun = this.runStore.cancelActiveBySession(goal.sessionId);
    this.emitRunUpdate(cancelledRun);
    this.goalRoleControllers.get(goal.sessionId)?.abort();
    this.cancelAgentEngines(goal.sessionId);
    return cancelled;
  }

  async generateSessionTitleFromPrompt(prompt: string): Promise<string> {
    const normalizedPrompt = prompt.trim();
    if (!normalizedPrompt) {
      return 'New Session';
    }

    const generated = await this.withTimeout(
      this.generateTitleWithConfig(buildTitlePrompt(normalizedPrompt)),
      TITLE_GENERATION_TIMEOUT_MS,
      'session-title-preview'
    );
    const normalizedGenerated = normalizeGeneratedTitle(generated);
    return normalizedGenerated ?? getDefaultTitleFromPrompt(normalizedPrompt);
  }

  async generateScheduledTaskTitle(prompt: string): Promise<string> {
    const sessionTitle = await this.generateSessionTitleFromPrompt(prompt);
    return buildScheduledTaskTitle(sessionTitle);
  }

  /**
   * Ensure sandbox is initialized for the session's workspace
   */
  private async ensureSandboxInitialized(session: Session): Promise<void> {
    if (!session.cwd) {
      log('[SessionManager] No workspace directory, skipping sandbox init');
      return;
    }

    // Check if already initialized with this exact workspace
    if (this.sandboxAdapter.initialized && this.sandboxAdapter.workspacePath === session.cwd) {
      return;
    }

    // Check if initialization is already in progress
    const existingPromise = this.sandboxInitPromises.get(session.cwd);
    if (existingPromise) {
      await existingPromise;
      return;
    }

    // Initialize sandbox with workspace
    const initPromise = initializeSandbox({
      workspacePath: session.cwd,
      mainWindow: null, // Will show dialogs globally
    }).then(() => {
      /* void */
    });

    this.sandboxInitPromises.set(session.cwd, initPromise);

    try {
      await initPromise;
      log('[SessionManager] Sandbox initialized for workspace:', session.cwd);
      log('[SessionManager] Sandbox mode:', this.sandboxAdapter.mode);
    } catch (error) {
      logError('[SessionManager] Failed to initialize sandbox:', error);
      this.sendToRenderer({
        type: 'error',
        payload: {
          message: `Failed to initialize sandbox: ${error instanceof Error ? error.message : String(error)}`,
        },
      });
      // Continue anyway - sandbox adapter will fallback to native
    } finally {
      this.sandboxInitPromises.delete(session.cwd);
    }
  }

  // Helper: Copy files to session's .tmp directory and sync to sandbox if needed
  private async processFileAttachments(
    session: Session,
    content: ContentBlock[]
  ): Promise<ContentBlock[]> {
    const processedContent: ContentBlock[] = [];

    for (const block of content) {
      if (block.type === 'file_attachment') {
        const fileBlock = block as FileAttachmentContent;

        try {
          // Create .tmp directory if it doesn't exist
          const tmpDir = path.join(session.cwd || process.cwd(), '.tmp');
          if (!fs.existsSync(tmpDir)) {
            fs.mkdirSync(tmpDir, { recursive: true });
            log('[SessionManager] Created .tmp directory:', tmpDir);
          }

          // Get source file path from the file attachment
          const sourcePath = (fileBlock.relativePath || '').trim(); // This is the full path from Electron
          // IMPORTANT: Use path.basename() to extract only the filename, not the full path
          const fallbackFilename = fileBlock.filename || sourcePath || `attachment-${Date.now()}`;
          const destFilename = path.basename(fallbackFilename);
          if (!destFilename) continue;
          const destPath = path.join(tmpDir, destFilename);
          let actualSize = 0;

          // Copy file to .tmp directory
          if (sourcePath && fs.existsSync(sourcePath)) {
            fs.copyFileSync(sourcePath, destPath);

            // Get actual file size
            const stats = fs.statSync(destPath);
            actualSize = stats.size;

            log(
              '[SessionManager] Copied file:',
              sourcePath,
              '->',
              destPath,
              `(${actualSize} bytes)`
            );
          } else if (fileBlock.inlineDataBase64) {
            const buffer = Buffer.from(fileBlock.inlineDataBase64, 'base64');
            fs.writeFileSync(destPath, buffer);
            actualSize = buffer.length;
            log('[SessionManager] Wrote file from inline data:', destPath, `(${actualSize} bytes)`);
          } else {
            logError(
              '[SessionManager] Source file not found and inline data missing:',
              sourcePath || '(empty path)'
            );
            // Skip this file attachment
            continue;
          }

          // If sandbox is already initialized, sync the file to sandbox as well
          // This handles the case where user attaches files in subsequent messages
          const sandboxPath = SandboxSync.getSandboxPath(session.id);
          if (sandboxPath) {
            const sandboxRelativePath = `.tmp/${destFilename}`;
            log('[SessionManager] Syncing attached file to sandbox:', sandboxRelativePath);
            const syncResult = await SandboxSync.syncFileToSandbox(
              session.id,
              destPath,
              sandboxRelativePath
            );
            if (syncResult.success) {
              log('[SessionManager] File synced to sandbox:', syncResult.sandboxPath);
            } else {
              logError('[SessionManager] Failed to sync file to sandbox:', syncResult.error);
              // Continue anyway - file is in Windows .tmp, agent might still work via /mnt/
            }
          } else {
            // Check for Lima sandbox
            const { LimaSync } = await import('../sandbox/lima-sync');
            const limaSandboxPath = LimaSync.getSandboxPath(session.id);
            if (limaSandboxPath) {
              const sandboxRelativePath = `.tmp/${destFilename}`;
              log('[SessionManager] Syncing attached file to Lima sandbox:', sandboxRelativePath);
              const syncResult = await LimaSync.syncFileToSandbox(
                session.id,
                destPath,
                sandboxRelativePath
              );
              if (syncResult.success) {
                log('[SessionManager] File synced to Lima sandbox:', syncResult.sandboxPath);
              } else {
                logError('[SessionManager] Failed to sync file to Lima sandbox:', syncResult.error);
                // Continue anyway - file is in macOS .tmp, agent might still work via direct access
              }
            }
          }

          // Update the content block with the new relative path and actual size
          const relativePathFromCwd = path.join('.tmp', destFilename);
          const restFileBlock = { ...fileBlock };
          delete restFileBlock.inlineDataBase64;
          processedContent.push({
            ...restFileBlock,
            relativePath: relativePathFromCwd,
            size: actualSize,
          });
        } catch (error) {
          logError('[SessionManager] Error copying file:', error);
          this.sendToRenderer({
            type: 'error',
            payload: {
              message: `Failed to process file attachment: ${error instanceof Error ? error.message : String(error)}`,
            },
          });
          // Skip this file attachment
        }
      } else {
        // Keep other content blocks as-is
        processedContent.push(block);
      }
    }

    return processedContent;
  }

  private async resolvePrecisionSkill(
    session: Session,
    prompt: string
  ): Promise<Skill | undefined> {
    if (!this.skillsManager) return undefined;
    const readySkills = (await this.skillsManager.listSkills()).filter(isSkillRunnable);
    if (session.mode === 'specialized' && session.specializedSkill) {
      return readySkills.find((skill) => skill.id === session.specializedSkill?.id);
    }
    const normalizedPrompt = prompt.toLowerCase();
    return readySkills
      .flatMap((skill) =>
        [skill.name, skill.displayName, ...(skill.aliases || [])]
          .filter((name): name is string => Boolean(name?.trim()))
          .map((name) => ({ skill, matchedName: name.trim() }))
      )
      .filter(({ matchedName }) => normalizedPrompt.includes(matchedName.toLowerCase()))
      .sort((left, right) => right.matchedName.length - left.matchedName.length)[0]?.skill;
  }

  private async buildPrecisionExecutionContext(
    session: Session,
    prompt: string,
    taskKind: TaskKind
  ): Promise<PrecisionExecutionContext> {
    let selectedSkill: Skill | undefined;
    try {
      selectedSkill = await this.resolvePrecisionSkill(session, prompt);
    } catch (error) {
      logWarn('[SessionManager] Failed to resolve precision-mode skill context:', error);
    }
    let instructions: string | undefined;
    let artifactPatterns: string[] = [];
    if (selectedSkill?.rootPath) {
      try {
        const skillPath = path.join(selectedSkill.rootPath, 'SKILL.md');
        instructions = fs.readFileSync(skillPath, 'utf8').slice(0, 12_000);
        artifactPatterns =
          loadSkillArtifactContract(selectedSkill.rootPath)?.outputs.map(
            (output) => output.pattern
          ) || [];
      } catch (error) {
        logWarn(
          `[SessionManager] Failed to load precision-mode context for skill ${selectedSkill.name}:`,
          error
        );
      }
    }
    return {
      platform: process.platform,
      taskKind,
      workspaceRoot: session.cwd || process.cwd(),
      availableTools: [
        'read',
        'write',
        'edit',
        'bash',
        'skill_list',
        'skill_inspect',
        ...this.mcpManager.getTools().map((tool) => tool.name),
      ],
      ...(selectedSkill
        ? {
            skill: {
              id: selectedSkill.id,
              name: selectedSkill.name,
              displayName: selectedSkill.displayName,
              rootPath: selectedSkill.rootPath,
              instructions,
              artifactPatterns,
            },
          }
        : {}),
    };
  }

  private async resolveArtifactValidationTarget(
    session: Session,
    prompt: string
  ): Promise<
    | {
        skillRoot: string;
        contract: NonNullable<ReturnType<typeof loadSkillArtifactContract>>;
      }
    | undefined
  > {
    if (!this.skillsManager) return undefined;
    const normalizedPrompt = prompt.toLowerCase();
    const runnableSkills = (await this.skillsManager.listSkills()).filter(
      (skill) => skill.enabled && skill.runtimeStatus === 'ready' && Boolean(skill.rootPath)
    );
    const boundSkill =
      session.mode === 'specialized' && session.specializedSkill
        ? runnableSkills.find((skill) => skill.id === session.specializedSkill?.id)
        : undefined;
    const candidates = runnableSkills
      .flatMap((skill) =>
        [skill.name, skill.displayName, ...(skill.aliases || [])]
          .filter((name): name is string => Boolean(name?.trim()))
          .map((name) => ({ skill, matchedName: name.trim() }))
      )
      .filter(({ matchedName }) => normalizedPrompt.includes(matchedName.toLowerCase()))
      .sort((left, right) => right.matchedName.length - left.matchedName.length);

    for (const skill of [boundSkill, ...candidates.map((candidate) => candidate.skill)].filter(
      (candidate): candidate is Skill => Boolean(candidate)
    )) {
      try {
        const contract = loadSkillArtifactContract(skill.rootPath!);
        if (contract) return { skillRoot: skill.rootPath!, contract };
      } catch (error) {
        logWarn(`[SessionManager] Invalid artifact contract for skill ${skill.name}:`, error);
      }
    }
    return undefined;
  }

  // Process a prompt using ClaudeAgentRunner
  private async processPrompt(
    session: Session,
    prompt: string,
    content?: ContentBlock[],
    resumeFromRunId?: string,
    resumeGoalId?: string
  ): Promise<void> {
    const traceId = generateTraceId();
    return runWithLogContext({ sessionId: session.id, traceId }, async () => {
      logCtx('[SessionManager] Processing prompt for session:', session.id, 'traceId:', traceId);
      logCtx(
        '[SessionManager] Received content:',
        content
          ? JSON.stringify(
              content.map((c) => ({
                type: c.type,
                hasData: !!(c as { source?: { data?: unknown } }).source?.data,
              }))
            )
          : 'none'
      );

      try {
        // Keep initialization inside the guarded section so a failed resume cannot
        // leave a durably claimed goal in the executing state.
        await this.ensureSandboxInitialized(session);

        // Use provided content blocks or fall back to simple text
        let messageContent: ContentBlock[] =
          content && content.length > 0 ? content : [{ type: 'text', text: prompt } as TextContent];

        // Process file attachments - copy to .tmp directory
        messageContent = await this.processFileAttachments(session, messageContent);

        logCtx(
          '[SessionManager] Final message content types:',
          messageContent.map((c) => c.type)
        );

        // Build enhanced prompt with file information
        let enhancedPrompt = prompt;
        const fileAttachments = messageContent.filter(
          (c) => c.type === 'file_attachment'
        ) as FileAttachmentContent[];
        if (fileAttachments.length > 0) {
          const fileInfo = fileAttachments
            .map(
              (f) => `- ${f.filename} (${(f.size / 1024).toFixed(1)} KB) at path: ${f.relativePath}`
            )
            .join('\n');
          enhancedPrompt = `${prompt}\n\n[Attached files - use Read tool to access them]:\n${fileInfo}`;
          logCtx('[SessionManager] Enhanced prompt with file info:', enhancedPrompt);
        }

        // Save user message to database for persistence
        const existingMessages = this.getMessages(session.id);
        const userMessage: Message = {
          id: uuidv4(),
          sessionId: session.id,
          role: 'user',
          content: messageContent, // Save full content including images and files
          timestamp: Date.now(),
        };
        this.saveMessage(userMessage);
        logCtx(
          '[SessionManager] User message saved:',
          userMessage.id,
          'with',
          messageContent.length,
          'content blocks'
        );
        const messagesForContext = [...existingMessages, userMessage];

        // Update session model to match current config (may have changed since session creation)
        const currentModel = configStore.get('model');
        if (currentModel && currentModel !== session.model) {
          session.model = currentModel;
          this.db.sessions.update(session.id, { model: currentModel });
          this.sendToRenderer({
            type: 'session.update',
            payload: { sessionId: session.id, updates: { model: currentModel } },
          });
        }

        const taskKind = classifyTaskKind(enhancedPrompt);
        const workflowPolicy = getWorkflowPolicy(taskKind);
        const workflowPrefix = buildWorkflowPromptPrefix(taskKind);
        const workflowPrompt = workflowPrefix
          ? `${workflowPrefix}\n\n${enhancedPrompt}`
          : enhancedPrompt;

        if (session.agentMode === 'goal') {
          await this.runGoalAgentTask({
            session,
            objective: enhancedPrompt,
            workflowPrompt,
            messagesForContext,
            taskKind,
            userMessageId: userMessage.id,
            resumeFromRunId,
            resumeGoalId,
          });
        } else {
          const run = this.startRun({
            session,
            userMessageId: userMessage.id,
            prompt: workflowPrompt,
            taskKind,
            resumeFromRunId,
          });
          if (run) {
            this.updateRun(run.id, { phase: 'agent_running' });
            this.updateRunWorkflow(run.id, { workflowPhase: 'execute' });
          }

          try {
            // Run the agent
            await this.runAgentTask(session, workflowPrompt, messagesForContext, taskKind);

            if (run && taskKind === 'cad') {
              this.updateRunWorkflow(run.id, { workflowPhase: 'verify' });
              let cadEvaluation = evaluateCadWorkflow({
                traceSteps: this.getTraceSteps(session.id),
                messages: this.getMessages(session.id),
              });

              if (!cadEvaluation.passed && workflowPolicy.maxRepairAttempts > 0) {
                this.updateRunWorkflow(run.id, {
                  workflowPhase: 'repair',
                  workflowAttempt: 1,
                  workflowSummary: cadEvaluation,
                });
                await this.runAgentTask(
                  session,
                  `${workflowPrefix}\n\n${cadEvaluation.repairPrompt}`,
                  this.getMessages(session.id),
                  taskKind
                );
                cadEvaluation = evaluateCadWorkflow({
                  traceSteps: this.getTraceSteps(session.id),
                  messages: this.getMessages(session.id),
                });
              }

              this.updateRunWorkflow(run.id, {
                workflowPhase: cadEvaluation.passed ? 'complete' : 'verify',
                workflowSummary: cadEvaluation,
              });
            }

            const artifactTarget = await this.resolveArtifactValidationTarget(
              session,
              workflowPrompt
            );
            if (artifactTarget && session.cwd) {
              if (run) this.updateRunWorkflow(run.id, { workflowPhase: 'verify' });
              const artifactResult = await runArtifactValidationWithRepair({
                workspacePath: session.cwd,
                skillRoot: artifactTarget.skillRoot,
                contract: artifactTarget.contract,
                repair: async (repairPrompt, attempt, validationReport) => {
                  if (run) {
                    this.updateRunWorkflow(run.id, {
                      workflowPhase: 'repair',
                      workflowAttempt: attempt,
                      workflowSummary: { artifactValidation: validationReport },
                    });
                  }
                  await this.runAgentTask(
                    session,
                    repairPrompt,
                    this.getMessages(session.id),
                    taskKind
                  );
                },
              });
              if (run) {
                this.updateRunWorkflow(run.id, {
                  workflowPhase: artifactResult.report.passed ? 'complete' : 'verify',
                  workflowAttempt: artifactResult.repairAttempts,
                  workflowSummary: { artifactValidation: artifactResult.report },
                });
              }
              if (!artifactResult.report.passed) {
                throw new Error(
                  `artifact_validation_failed: ${artifactResult.report.errors.slice(0, 8).join(' | ')}`
                );
              }
            }

            if (run) {
              const current = this.runStore?.get(run.id);
              if (current && current.status !== 'cancelled') {
                this.runStore?.complete(run.id);
                this.emitRunUpdate(this.runStore?.get(run.id));
              }
              this.saveRunSnapshot(session.id, run.id);
            }
          } catch (error) {
            if (run) {
              const current = this.runStore?.get(run.id);
              if (current?.status === 'cancelled') {
                this.emitRunUpdate(current);
              } else {
                const failure = classifyAgentFailure(error);
                this.runStore?.fail(run.id, failure);
                this.emitRunUpdate(this.runStore?.get(run.id));
              }
              this.saveRunSnapshot(session.id, run.id);
            }
            throw error;
          }
        }

        if (this.extensionManager) {
          const stableMessages = this.getMessages(session.id);
          this.extensionManager
            .afterSessionRun({
              session,
              prompt: enhancedPrompt,
              messages: stableMessages,
              outcome: 'success',
            })
            .catch((error) =>
              logCtxError('[SessionManager] Runtime extension post-run hook failed:', error)
            );
        }

        // 标题生成不再与首轮对话并发，避免与主请求竞争同一上游配额/通道导致体感变慢。
        this.runSessionTitleGeneration(session, prompt, existingMessages).catch((err) =>
          logCtxError('[SessionManager] Title generation failed:', err)
        );
      } catch (error) {
        logCtxError('[SessionManager] Error processing prompt:', error);
        const errorText = error instanceof Error ? error.message : 'Unknown error';
        if (resumeGoalId && this.runStore) {
          const resumedGoal = this.runStore.getGoal(resumeGoalId);
          if (
            resumedGoal &&
            ['active', 'planning', 'executing', 'verifying', 'repairing'].includes(
              resumedGoal.status
            )
          ) {
            const failure = classifyAgentFailure(error);
            this.runStore.addGoalEvent(resumeGoalId, 'goal_resume_failed', {
              category: failure.category,
              retryable: failure.retryable,
              message: failure.message,
            });
            this.runStore.transitionGoal(resumeGoalId, 'blocked', {
              phase: 'repair',
              currentAction: `恢复初始化失败，进度已保存：${failure.message}`,
            });
          }
        }
        const alreadyReportedToUser = Boolean(
          error &&
          typeof error === 'object' &&
          (error as { alreadyReportedToUser?: boolean }).alreadyReportedToUser
        );
        if (!alreadyReportedToUser) {
          const assistantMessage: Message = {
            id: uuidv4(),
            sessionId: session.id,
            role: 'assistant',
            content: [{ type: 'text', text: `**Error**: ${errorText}` }],
            timestamp: Date.now(),
          };
          this.saveMessage(assistantMessage);
          this.sendToRenderer({
            type: 'stream.message',
            payload: { sessionId: session.id, message: assistantMessage },
          });
        }
        this.sendToRenderer({
          type: 'error',
          payload: { message: errorText },
        });
        if (this.extensionManager) {
          await this.extensionManager.afterSessionRun({
            session,
            prompt,
            messages: this.getMessages(session.id),
            outcome: 'failure',
            error: errorText,
          });
        }
      }
    }); // end runWithLogContext
  }

  private async runSessionTitleGeneration(
    session: Session,
    prompt: string,
    existingMessages: Message[]
  ): Promise<void> {
    const token = Symbol(`title:${session.id}`);
    this.titleGenerationTokens.set(session.id, token);
    const shouldAbort = () => {
      if (this.titleGenerationTokens.get(session.id) !== token) {
        return true;
      }
      return !this.db.sessions.get(session.id);
    };
    const userMessageCount =
      existingMessages.filter((message) => message.role === 'user').length + 1;
    try {
      await maybeGenerateSessionTitle({
        sessionId: session.id,
        prompt,
        userMessageCount,
        currentTitle: session.title,
        hasAttempted: this.sessionTitleAttempts.has(session.id),
        generateTitle: async (titlePrompt) => {
          if (shouldAbort()) {
            return null;
          }
          const title = await this.withTimeout(
            this.generateTitleWithConfig(titlePrompt),
            TITLE_GENERATION_TIMEOUT_MS,
            session.id
          );
          return normalizeGeneratedTitle(title);
        },
        getLatestTitle: () => this.db.sessions.get(session.id)?.title ?? null,
        markAttempt: () => {
          this.sessionTitleAttempts.add(session.id);
        },
        updateTitle: async (title) => {
          if (shouldAbort()) {
            log('[SessionTitle] Skip update: session no longer active', session.id);
            return false;
          }
          const updated = this.updateSessionTitle(session.id, title);
          if (updated) {
            session.title = title;
          }
          return updated;
        },
        shouldAbort,
        log,
      });
    } catch (error) {
      logError('[SessionTitle] Unexpected error', session.id, error);
    } finally {
      if (this.titleGenerationTokens.get(session.id) === token) {
        this.titleGenerationTokens.delete(session.id);
      }
    }
  }

  private async withTimeout<T>(
    promise: Promise<T>,
    timeoutMs: number,
    sessionId: string
  ): Promise<T | null> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        logError('[SessionTitle] Generation timed out', { sessionId, timeoutMs });
        resolve(null);
      }, timeoutMs);
      promise
        .then((value) => {
          clearTimeout(timer);
          resolve(value);
        })
        .catch((error) => {
          clearTimeout(timer);
          logError('[SessionTitle] Generation rejected', { sessionId, error });
          resolve(null);
        });
    });
  }

  private async generateTitleWithConfig(titlePrompt: string): Promise<string | null> {
    // Always use pi-ai SDK for title generation
    return normalizeGeneratedTitle(
      await generateTitleWithClaudeSdk(titlePrompt, configStore.getAll())
    );
  }

  private enqueuePrompt(
    session: Session,
    prompt: string,
    content?: ContentBlock[],
    resumeFromRunId?: string,
    resumeGoalId?: string
  ): void {
    const queue = this.promptQueues.get(session.id) || [];
    queue.push({ prompt, content, resumeFromRunId, resumeGoalId });
    this.promptQueues.set(session.id, queue);

    if (!this.activeSessions.has(session.id)) {
      this.processQueue(session).catch((err) => {
        logError('[SessionManager] Queue processing error:', err);
        this.sendToRenderer({
          type: 'error',
          payload: {
            message: `Failed to process message: ${err instanceof Error ? err.message : String(err)}`,
          },
        });
      });
    } else {
      log('[SessionManager] Session running, queued prompt:', session.id);
    }
  }

  private async processQueue(session: Session): Promise<void> {
    if (this.activeSessions.has(session.id)) return;

    const controller = new AbortController();
    this.activeSessions.set(session.id, controller);
    this.updateSessionStatus(session.id, 'running');

    try {
      // Outer loop: after the inner loop drains, re-check for items that
      // arrived while processPrompt was awaited. This keeps the session in
      // activeSessions the entire time, preventing enqueuePrompt from
      // spawning a duplicate processQueue during the gap that previously
      // existed between activeSessions.delete and the restart call.
      let shouldContinue = true;
      while (shouldContinue) {
        while (!controller.signal.aborted) {
          const queue = this.promptQueues.get(session.id);
          if (!queue || queue.length === 0) break;

          const item = queue.shift();
          if (!item) continue;

          const latestSession = this.loadSession(session.id);
          if (!latestSession) {
            log('[SessionManager] Session removed while processing queue:', session.id);
            return; // finally handles cleanup
          }

          await this.processPrompt(
            latestSession,
            item.prompt,
            item.content,
            item.resumeFromRunId,
            item.resumeGoalId
          );

          if (controller.signal.aborted) return; // finally handles cleanup
        }

        // If aborted, exit immediately — finally handles cleanup.
        if (controller.signal.aborted) {
          shouldContinue = false;
          continue;
        }

        // Re-check: items may have been enqueued during the last processPrompt await.
        const pendingQueue = this.promptQueues.get(session.id);
        if (!pendingQueue || pendingQueue.length === 0) {
          shouldContinue = false;
          continue;
        }

        // Reload session before continuing with newly arrived prompts.
        const latestSession = this.loadSession(session.id);
        if (!latestSession) {
          this.promptQueues.delete(session.id);
          shouldContinue = false;
          continue;
        }
        session = latestSession;
        log('[SessionManager] Continuing queue with newly arrived prompts:', session.id);
      }
    } finally {
      // Only clean up here — no restart logic needed since the outer loop
      // already handles re-checking. activeSessions is only deleted once
      // there are truly no pending items remaining.
      this.activeSessions.delete(session.id);
      const queue = this.promptQueues.get(session.id);
      if (queue && queue.length === 0) {
        this.promptQueues.delete(session.id);
      }
      this.updateSessionStatus(session.id, 'idle');
    }
  }

  // Stop a running session
  stopSession(sessionId: string): void {
    log('[SessionManager] Stopping session:', sessionId);
    this.titleGenerationTokens.delete(sessionId);
    const cancelledRun = this.runStore?.cancelActiveBySession(sessionId);
    const activeGoal = this.runStore?.getActiveGoalBySession(sessionId);
    if (activeGoal && activeGoal.status !== 'cancelled') {
      this.runStore?.transitionGoal(activeGoal.id, 'cancelled', {
        currentAction: '用户停止会话，目标已取消',
      });
    }
    this.emitRunUpdate(cancelledRun);
    if (cancelledRun) {
      this.saveRunSnapshot(sessionId, cancelledRun.id);
    }
    this.cancelAgentEngines(sessionId);
    // Cancel any pending sudo password requests for this session
    for (const [toolUseId, entry] of this.pendingSudoPasswords) {
      if (entry.sessionId === sessionId) {
        entry.resolve(null);
        this.pendingSudoPasswords.delete(toolUseId);
        this.sendToRenderer({ type: 'sudo.password.dismiss', payload: { toolUseId } });
      }
    }
    // Also abort any pending controller we tracked
    const controller = this.activeSessions.get(sessionId);
    if (controller) {
      controller.abort();
    }
    this.promptQueues.delete(sessionId);
    this.messageCache.delete(sessionId);
    this.updateSessionStatus(sessionId, 'idle');
  }

  private startRun(input: {
    session: Session;
    userMessageId: string;
    prompt: string;
    taskKind?: TaskKind;
    resumeFromRunId?: string;
    goalId?: string;
  }): AgentRunRow | undefined {
    if (!this.runStore) return undefined;
    const startInput = {
      sessionId: input.session.id,
      userMessageId: input.userMessageId,
      prompt: input.prompt,
      model: input.session.model,
      taskKind: input.taskKind,
      goalId: input.goalId,
    };
    const run = input.resumeFromRunId
      ? this.runStore.startLinkedAttempt(input.resumeFromRunId, startInput)
      : this.runStore.start(startInput);
    this.emitRunUpdate(run);
    this.saveRunSnapshot(input.session.id, run.id, 'run_started');
    return run;
  }

  private updateRun(
    runId: string,
    updates: { status?: AgentRunStatus; phase?: string; model?: string }
  ): void {
    if (!this.runStore) return;
    this.runStore.update(runId, updates);
    this.runStore.checkpoint(runId, `phase:${updates.phase || updates.status || 'updated'}`);
    this.emitRunUpdate(this.runStore.get(runId));
    const run = this.runStore.get(runId);
    if (run) this.saveRunSnapshot(run.session_id, runId, run.checkpoint_reason || 'phase_updated');
  }

  private updateActiveRunPhase(sessionId: string, phase: string | undefined): void {
    if (!phase || !this.runStore) return;
    const run = this.runStore.getActiveBySession(sessionId);
    if (!run || run.phase === phase) return;
    this.updateRun(run.id, { phase });
  }

  private updateRunWorkflow(
    runId: string,
    updates: Parameters<AgentRunStore['updateWorkflow']>[1]
  ): void {
    if (!this.runStore) return;
    this.runStore.updateWorkflow(runId, updates);
    this.runStore.checkpoint(runId, `workflow:${updates.workflowPhase || 'updated'}`);
    this.emitRunUpdate(this.runStore.get(runId));
    const run = this.runStore.get(runId);
    if (run)
      this.saveRunSnapshot(run.session_id, runId, run.checkpoint_reason || 'workflow_updated');
  }

  private phaseFromTraceStep(step: TraceStep): string | undefined {
    if (step.type === 'tool_call') {
      return step.toolName ? `tool:${step.toolName}` : 'tool_execution';
    }
    if (step.type === 'thinking') {
      return 'reasoning';
    }
    return undefined;
  }

  private emitRunUpdate(run: AgentRunRow | undefined): void {
    if (!run) return;
    this.sendToRenderer({
      type: 'run.update',
      payload: { sessionId: run.session_id, run: this.toAgentRun(run) },
    });
  }

  private saveRunSnapshot(sessionId: string, runId: string, checkpointReason?: string): void {
    if (!this.runStore) return;
    if (checkpointReason) this.runStore.checkpoint(runId, checkpointReason);
    const session = this.loadSession(sessionId);
    const run = this.runStore.get(runId);
    if (!session || !run) return;
    const snapshot = this.runStore.saveSnapshot({
      runId,
      sessionId,
      status: run.status,
      snapshot: buildRunSnapshot({
        session,
        run,
        messages: this.getMessages(sessionId),
        traceSteps: this.getTraceSteps(sessionId),
      }),
    });
    this.sendToRenderer({
      type: 'run.snapshot',
      payload: { sessionId, snapshot: this.toAgentRunSnapshot(snapshot) },
    });
  }

  private toAgentRun(run: AgentRunRow): AgentRun {
    return {
      id: run.id,
      sessionId: run.session_id,
      ...(run.user_message_id ? { userMessageId: run.user_message_id } : {}),
      status: run.status,
      phase: run.phase,
      ...(run.model ? { model: run.model } : {}),
      promptPreview: run.prompt_preview,
      ...(run.task_kind ? { taskKind: run.task_kind } : {}),
      ...(run.workflow_phase ? { workflowPhase: run.workflow_phase } : {}),
      workflowAttempt: run.workflow_attempt,
      ...(run.workflow_summary_json
        ? { workflowSummary: this.parseRunWorkflowSummary(run.workflow_summary_json) }
        : {}),
      ...(run.error_category ? { errorCategory: run.error_category } : {}),
      ...(run.error_message ? { errorMessage: run.error_message } : {}),
      retryable: run.retryable === 1,
      ...(run.parent_run_id ? { parentRunId: run.parent_run_id } : {}),
      attemptNumber: run.attempt_number,
      ...(run.checkpoint_reason ? { checkpointReason: run.checkpoint_reason } : {}),
      startedAt: run.started_at,
      updatedAt: run.updated_at,
      ...(run.ended_at ? { endedAt: run.ended_at } : {}),
    };
  }

  private parseRunWorkflowSummary(raw: string): unknown {
    try {
      return JSON.parse(raw);
    } catch {
      return undefined;
    }
  }

  private toAgentRunSnapshot(
    snapshot: import('../run/run-store').AgentRunSnapshot
  ): AgentRunSnapshot {
    return {
      id: snapshot.id,
      runId: snapshot.runId,
      sessionId: snapshot.sessionId,
      status: snapshot.status,
      snapshot: snapshot.snapshot,
      createdAt: snapshot.createdAt,
    };
  }

  // Delete a session
  async deleteSession(sessionId: string): Promise<void> {
    const existingSession = this.loadSession(sessionId);

    // Stop if running
    this.stopSession(sessionId);

    // Sync and cleanup sandbox if it exists for this session
    if (SandboxSync.hasSession(sessionId)) {
      log('[SessionManager] Cleaning up sandbox for session:', sessionId);
      try {
        await SandboxSync.syncAndCleanup(sessionId);
        log('[SessionManager] Sandbox cleanup complete for session:', sessionId);
      } catch (error) {
        logError('[SessionManager] Failed to cleanup sandbox:', error);
        // Continue with session deletion even if sandbox cleanup fails
      }
    }

    // Delete from database (messages will be deleted automatically via CASCADE)
    this.db.sessions.delete(sessionId);
    this.messageCache.delete(sessionId);
    this.sessionTitleAttempts.delete(sessionId);
    this.titleGenerationTokens.delete(sessionId);
    if (this.extensionManager) {
      await this.extensionManager.onSessionDeleted({
        sessionId,
        session: existingSession,
      });
    }
    forgetSessionPermissions(sessionId);

    log('[SessionManager] Session deleted:', sessionId);
  }

  async batchDeleteSessions(sessionIds: string[]): Promise<void> {
    const sessionsById = new Map(
      sessionIds.map((sessionId) => [sessionId, this.loadSession(sessionId)] as const)
    );
    // Stop sessions and clean up sandboxes first (async, cannot run inside SQLite transaction)
    for (const sessionId of sessionIds) {
      this.stopSession(sessionId);
      if (SandboxSync.hasSession(sessionId)) {
        try {
          await SandboxSync.syncAndCleanup(sessionId);
        } catch (error) {
          logError('[SessionManager] Failed to cleanup sandbox during batch delete:', error);
        }
      }
    }

    // Perform all SQLite deletions atomically
    this.db.raw.transaction(() => {
      for (const sessionId of sessionIds) {
        this.db.sessions.delete(sessionId);
        this.messageCache.delete(sessionId);
        this.sessionTitleAttempts.delete(sessionId);
        this.titleGenerationTokens.delete(sessionId);
        forgetSessionPermissions(sessionId);
      }
    })();

    if (this.extensionManager) {
      for (const sessionId of sessionIds) {
        await this.extensionManager.onSessionDeleted({
          sessionId,
          session: sessionsById.get(sessionId) || null,
        });
      }
    }

    log('[SessionManager] Batch deleted sessions:', sessionIds.length);
  }

  // Update session status
  private updateSessionStatus(sessionId: string, status: Session['status']): void {
    this.db.sessions.update(sessionId, { status, updated_at: Date.now() });

    this.sendToRenderer({
      type: 'session.status',
      payload: { sessionId, status },
    });
  }

  private updateSessionTitle(sessionId: string, title: string): boolean {
    const existing = this.db.sessions.get(sessionId);
    if (!existing) {
      log('[SessionTitle] Skip title update for deleted session:', sessionId);
      return false;
    }
    const updatedAt = Date.now();
    this.db.sessions.update(sessionId, { title, updated_at: updatedAt });
    this.sendToRenderer({
      type: 'session.update',
      payload: { sessionId, updates: { title, updatedAt } },
    });
    return true;
  }

  renameSession(sessionId: string, title: string): Session {
    const normalizedTitle = title.trim().replace(/\s+/g, ' ');
    if (!normalizedTitle) {
      throw new Error('Session title cannot be empty');
    }
    if (normalizedTitle.length > 120) {
      throw new Error('Session title cannot exceed 120 characters');
    }

    const existing = this.db.sessions.get(sessionId);
    if (!existing) {
      throw new Error('Session not found');
    }

    const updatedAt = Date.now();
    this.db.sessions.update(sessionId, { title: normalizedTitle, updated_at: updatedAt });
    this.sendToRenderer({
      type: 'session.update',
      payload: {
        sessionId,
        updates: { title: normalizedTitle, updatedAt },
      },
    });

    return {
      id: existing.id,
      title: normalizedTitle,
      claudeSessionId: existing.claude_session_id || undefined,
      openaiThreadId: existing.openai_thread_id || undefined,
      status: existing.status as Session['status'],
      cwd: existing.cwd || undefined,
      mountedPaths: this.safeParseArray(existing.mounted_paths),
      allowedTools: this.safeParseArray(existing.allowed_tools),
      memoryEnabled: existing.memory_enabled === 1,
      model: existing.model || undefined,
      createdAt: existing.created_at,
      updatedAt,
    };
  }

  // Update session's working directory
  // Also clears SDK session cache because Claude SDK sessions are bound to cwd
  updateSessionCwd(sessionId: string, cwd: string): void {
    if (this.activeSessions.has(sessionId)) {
      logWarn(
        '[SessionManager] CWD change requested while session running; stopping active run first',
        { sessionId, cwd }
      );
      this.stopSession(sessionId);
    }
    const mountedPaths = this.buildMountedPaths(cwd);
    // Clear claude_session_id in DB so next query creates a new SDK session
    // (Claude SDK sessions cannot change cwd mid-session)
    this.db.sessions.update(sessionId, {
      cwd,
      mounted_paths: JSON.stringify(mountedPaths),
      claude_session_id: null,
      openai_thread_id: null,
      updated_at: Date.now(),
    });

    // Also clear the in-memory SDK session cache
    if (this.agentRunner?.clearSdkSession) {
      this.agentRunner.clearSdkSession(sessionId);
    }

    this.sendToRenderer({
      type: 'session.update',
      payload: { sessionId, updates: { cwd, mountedPaths } },
    });

    log('[SessionManager] Session cwd updated:', sessionId, '->', cwd, '(SDK session cleared)');
  }

  clearAllCachedAgentSessions(): void {
    this.agentRunner?.clearAllSdkSessions?.();
  }

  // Save message to database
  saveMessage(message: Message): void {
    this.db.messages.create({
      id: message.id,
      session_id: message.sessionId,
      role: message.role,
      content: JSON.stringify(message.content),
      timestamp: message.timestamp,
      token_usage: message.tokenUsage ? JSON.stringify(message.tokenUsage) : null,
      execution_time_ms: message.executionTimeMs ?? null,
    });
    const cached = this.messageCache.get(message.sessionId);
    if (cached) {
      cached.push(message);
    } else {
      // Only evict when the cache could actually grow (i.e. the session is
      // not cached yet). Evicting on every saveMessage call is wrong because
      // the Map size didn't increase — we just appended to an existing array —
      // and the oldest entry could be the very session we just updated.
      if (this.messageCache.size > SessionManager.MAX_CACHE_SIZE) {
        const firstKey = this.messageCache.keys().next().value;
        if (firstKey) this.messageCache.delete(firstKey);
      }
      this.messageCache.set(message.sessionId, [message]);
    }

    log('[SessionManager] Message saved:', message.id, 'role:', message.role);
  }

  // Get messages for a session
  getMessages(sessionId: string): Message[] {
    const cached = this.messageCache.get(sessionId);
    if (cached) {
      return [...cached];
    }

    const rows = this.db.messages.getBySessionId(sessionId);
    const messages = rows.map((row) => ({
      id: row.id,
      sessionId: row.session_id,
      role: row.role as Message['role'],
      content: this.normalizeContent(row.content),
      timestamp: row.timestamp,
      tokenUsage: this.normalizeTokenUsage(row.token_usage),
      executionTimeMs: row.execution_time_ms ?? undefined,
    }));
    this.messageCache.set(sessionId, messages);
    return [...messages];
  }

  private normalizeTokenUsage(raw: string | null): Message['tokenUsage'] | undefined {
    if (!raw) {
      return undefined;
    }
    try {
      return JSON.parse(raw) as Message['tokenUsage'];
    } catch (error) {
      logWarn('[SessionManager] Ignoring malformed token_usage in message row:', error);
      return undefined;
    }
  }

  private normalizeContent(raw: string): ContentBlock[] {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        return parsed as ContentBlock[];
      }
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        'type' in parsed &&
        typeof (parsed as { type: unknown }).type === 'string'
      ) {
        return [parsed as ContentBlock];
      }
      if (typeof parsed === 'string') {
        return [{ type: 'text', text: parsed } as TextContent];
      }
      return [{ type: 'text', text: String(parsed) } as TextContent];
    } catch {
      return [{ type: 'text', text: raw } as TextContent];
    }
  }

  getTraceSteps(sessionId: string): TraceStep[] {
    const rows = this.db.traceSteps.getBySessionId(sessionId);
    const parseToolInput = (value: string | null): Record<string, unknown> | undefined => {
      if (!value) return undefined;
      try {
        return JSON.parse(value) as Record<string, unknown>;
      } catch {
        return undefined;
      }
    };
    const parseToolProvenance = (value: string | null): TraceStep['toolProvenance'] | undefined => {
      if (!value) return undefined;
      try {
        const parsed = JSON.parse(value) as TraceStep['toolProvenance'];
        return typeof parsed?.trustedBuiltin === 'boolean' ? parsed : undefined;
      } catch {
        return undefined;
      }
    };
    return rows.map((row) => ({
      id: row.id,
      type: row.type as TraceStep['type'],
      status: row.status as TraceStep['status'],
      title: row.title,
      content: row.content || undefined,
      toolName: row.tool_name || undefined,
      toolInput: parseToolInput(row.tool_input),
      toolOutput: row.tool_output || undefined,
      toolProvenance: parseToolProvenance(row.tool_provenance),
      isError: row.is_error === 1 ? true : undefined,
      timestamp: row.timestamp,
      duration: row.duration ?? undefined,
    }));
  }

  // Handle permission response
  handlePermissionResponse(toolUseId: string, result: PermissionResult): void {
    const resolver = this.pendingPermissions.get(toolUseId);
    if (resolver) {
      resolver(result);
      this.pendingPermissions.delete(toolUseId);
    }
  }

  // Request permission for a tool
  async requestPermission(
    sessionId: string,
    toolUseId: string,
    toolName: string,
    input: Record<string, unknown>
  ): Promise<PermissionResult> {
    return new Promise((resolve) => {
      const timeoutId = setTimeout(() => {
        this.pendingPermissions.delete(toolUseId);
        resolve('deny');
        this.sendToRenderer({ type: 'permission.dismiss', payload: { toolUseId } });
      }, 60_000);
      this.pendingPermissions.set(toolUseId, (result: PermissionResult) => {
        clearTimeout(timeoutId);
        resolve(result);
      });
      this.sendToRenderer({
        type: 'permission.request',
        payload: { toolUseId, toolName, input, sessionId },
      });
    });
  }

  // Request sudo password from the user
  async requestSudoPassword(
    sessionId: string,
    toolUseId: string,
    command: string
  ): Promise<string | null> {
    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        this.pendingSudoPasswords.delete(toolUseId);
        resolve(null);
        this.sendToRenderer({ type: 'sudo.password.dismiss', payload: { toolUseId } });
      }, 60_000);
      this.pendingSudoPasswords.set(toolUseId, {
        sessionId,
        resolve: (password: string | null) => {
          clearTimeout(timeout);
          resolve(password);
        },
      });
      this.sendToRenderer({
        type: 'sudo.password.request',
        payload: { toolUseId, command, sessionId },
      });
    });
  }

  // Handle sudo password response from renderer
  handleSudoPasswordResponse(toolUseId: string, password: string | null): void {
    const entry = this.pendingSudoPasswords.get(toolUseId);
    if (entry) {
      entry.resolve(password);
      this.pendingSudoPasswords.delete(toolUseId);
    }
  }

  private saveTraceStep(sessionId: string, step: TraceStep): void {
    this.db.traceSteps.create({
      id: step.id,
      session_id: sessionId,
      type: step.type,
      status: step.status,
      title: step.title,
      content: step.content ?? null,
      tool_name: step.toolName ?? null,
      tool_input: step.toolInput ? JSON.stringify(step.toolInput) : null,
      tool_output: step.toolOutput ?? null,
      tool_provenance: step.toolProvenance ? JSON.stringify(step.toolProvenance) : null,
      is_error: step.isError ? 1 : null,
      timestamp: step.timestamp,
      duration: step.duration ?? null,
    });
  }

  private updateTraceStep(stepId: string, updates: Partial<TraceStep>): void {
    const rowUpdates: Partial<TraceStepRow> = {};
    if (updates.type !== undefined) rowUpdates.type = updates.type;
    if (updates.status !== undefined) rowUpdates.status = updates.status;
    if (updates.title !== undefined) rowUpdates.title = updates.title;
    if (updates.content !== undefined) rowUpdates.content = updates.content;
    if (updates.toolName !== undefined) rowUpdates.tool_name = updates.toolName;
    if (updates.toolInput !== undefined) {
      rowUpdates.tool_input = updates.toolInput ? JSON.stringify(updates.toolInput) : null;
    }
    if (updates.toolOutput !== undefined) rowUpdates.tool_output = updates.toolOutput;
    if (updates.toolProvenance !== undefined) {
      rowUpdates.tool_provenance = updates.toolProvenance
        ? JSON.stringify(updates.toolProvenance)
        : null;
    }
    if (updates.isError !== undefined) rowUpdates.is_error = updates.isError ? 1 : 0;
    if (updates.timestamp !== undefined) rowUpdates.timestamp = updates.timestamp;
    if (updates.duration !== undefined) rowUpdates.duration = updates.duration;

    this.db.traceSteps.update(stepId, rowUpdates);
  }
}
