import fs from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Message, Session, TraceStep } from '../src/renderer/types';

const runtime = vi.hoisted(() => ({
  userDataPath: '',
  workerCalls: [] as Array<{
    session: Session;
    prompt: string;
    existingMessages: Message[];
  }>,
  plannerCalls: [] as Array<{
    executionContext?: {
      platform?: string;
      taskKind?: string;
      availableTools?: string[];
      skill?: { id?: string; name?: string; instructions?: string };
    };
  }>,
  summaryCalls: [] as Array<{ status?: string; artifacts?: string[]; verification?: string[] }>,
  summaryShouldFail: false,
  verifierQueue: [] as Array<{
    passed: boolean;
    summary: string;
    checkedCriterionIds: string[];
    gaps: Array<{
      criterionId: string;
      summary: string;
      evidence: string[];
      severity: 'blocking';
    }>;
  }>,
  emitCompactionOnce: false,
  blockWorker: false,
  workerStarted: [] as string[],
  workerResolvers: new Map<string, () => void>(),
  cancelledSessions: new Set<string>(),
  onWorkerRelease: undefined as undefined | ((cancelled: boolean) => void),
  blockWorkspaceCapture: false,
  workspaceCaptureStarted: false,
  releaseWorkspaceCapture: undefined as undefined | (() => void),
  emitValidationEvidence: true,
  onCompaction: undefined as undefined | (() => void),
  visualScreenshotPath: '',
}));

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: () => runtime.userDataPath,
    getVersion: () => '0.0.0-test',
  },
}));

vi.mock('electron-store', () => {
  class MockStore<T extends Record<string, unknown>> {
    public store: Record<string, unknown>;
    public path = '/tmp/mock-goal-integration-config.json';

    constructor(options: { defaults?: Record<string, unknown> }) {
      this.store = { ...(options?.defaults || {}) };
    }

    get<K extends keyof T>(key: K): T[K] {
      return this.store[key as string] as T[K];
    }

    set(key: string | Record<string, unknown>, value?: unknown): void {
      if (typeof key === 'string') this.store[key] = value;
      else this.store = { ...this.store, ...key };
    }
  }

  return { default: MockStore };
});

vi.mock('../src/main/mcp/mcp-config-store', () => ({
  mcpConfigStore: { getEnabledServers: () => [] },
}));

vi.mock('../src/main/session/session-title-flow', () => ({
  maybeGenerateSessionTitle: vi.fn(async () => undefined),
}));

vi.mock('../src/main/utils/logger', () => ({
  log: vi.fn(),
  logError: vi.fn(),
  logWarn: vi.fn(),
  logCtx: vi.fn(),
  logCtxError: vi.fn(),
  generateTraceId: () => 'goal-integration-trace',
  runWithLogContext: async <T>(_context: unknown, task: () => Promise<T>) => task(),
}));

vi.mock('../src/main/goal/goal-role-runtime', () => ({
  createGoalRoleRuntime: () => ({
    planner: async (request: (typeof runtime.plannerCalls)[number]) => {
      runtime.plannerCalls.push(request);
      return {
        title: '真实入口集成验收',
        summary: '从 SessionManager 进入目标编排并收集真实工具轨迹',
        steps: [
          {
            id: 'run-and-verify',
            description: '运行检查并启动应用',
            criterionIds: ['test-and-startup'],
            status: 'pending' as const,
          },
        ],
        criteria: [
          {
            id: 'test-and-startup',
            description: '实际运行检查并启动 Electron',
            kind: 'required' as const,
            evidenceRequired: ['真实测试命令结果', '真实启动输出'],
          },
        ],
        deviations: [],
      };
    },
    verifier: async () =>
      runtime.verifierQueue.shift() || {
        passed: true,
        summary: '真实入口、测试和启动证据均已核对',
        checkedCriterionIds: ['test-and-startup'],
        gaps: [],
      },
    strategist: async () => ({
      reason: '无需重构',
      changedApproach: [],
      nextActions: [],
    }),
    summarizer: async (facts: (typeof runtime.summaryCalls)[number]) => {
      runtime.summaryCalls.push(facts);
      if (runtime.summaryShouldFail) throw new Error('summary provider unavailable');
      return '任务已完成真实检查，关键结果已经验收。';
    },
  }),
}));

vi.mock('../src/main/goal/goal-evidence', async () => {
  const actual = await vi.importActual<typeof import('../src/main/goal/goal-evidence')>(
    '../src/main/goal/goal-evidence'
  );
  return {
    ...actual,
    captureWorkspaceGitState: async (root: string) => {
      if (runtime.blockWorkspaceCapture) {
        runtime.blockWorkspaceCapture = false;
        runtime.workspaceCaptureStarted = true;
        await new Promise<void>((resolve) => {
          runtime.releaseWorkspaceCapture = resolve;
        });
      }
      return actual.captureWorkspaceGitState(root);
    },
  };
});

vi.mock('../src/main/claude/agent-runner', () => ({
  ClaudeAgentRunner: class {
    constructor(
      private readonly options: {
        sendToRenderer: (event: {
          type: 'trace.step';
          payload: { sessionId: string; step: TraceStep };
        }) => void;
        saveMessage: (message: Message) => void;
      }
    ) {}

    async run(session: Session, prompt: string, existingMessages: Message[]): Promise<void> {
      runtime.workerCalls.push({ session, prompt, existingMessages });
      if (runtime.blockWorker) {
        runtime.workerStarted.push(session.id);
        await new Promise<void>((resolve) => runtime.workerResolvers.set(session.id, resolve));
        runtime.workerResolvers.delete(session.id);
        const cancelled = runtime.cancelledSessions.has(session.id);
        runtime.onWorkerRelease?.(cancelled);
        if (cancelled) return;
      }
      if (runtime.emitCompactionOnce) {
        runtime.emitCompactionOnce = false;
        runtime.onCompaction?.();
        this.options.sendToRenderer({
          type: 'trace.step',
          payload: {
            sessionId: session.id,
            step: {
              id: `compaction-${runtime.workerCalls.length}`,
              type: 'thinking',
              status: 'completed',
              title: 'Context compaction completed',
              timestamp: Date.now(),
            },
          },
        });
      }
      if (runtime.emitValidationEvidence) {
        const startupTimestamp = Date.now();
        this.options.sendToRenderer({
          type: 'trace.step',
          payload: {
            sessionId: session.id,
            step: {
              id: `validation-${runtime.workerCalls.length}`,
              type: 'tool_call',
              status: 'completed',
              title: 'Typecheck and launch Electron',
              toolName: 'bash',
              toolInput: { command: 'npm run typecheck && npm run dev:desktop' },
              toolOutput: 'typecheck passed\nElectron process started',
              timestamp: startupTimestamp,
            },
          },
        });
        const visualCapturedAt = Date.now();
        fs.utimesSync(
          runtime.visualScreenshotPath,
          visualCapturedAt / 1_000,
          visualCapturedAt / 1_000
        );
        const visualScreenshotBytes = fs.readFileSync(runtime.visualScreenshotPath);
        this.options.sendToRenderer({
          type: 'trace.step',
          payload: {
            sessionId: session.id,
            step: {
              id: `visual-validation-${runtime.workerCalls.length}`,
              type: 'tool_call',
              status: 'completed',
              title: 'Verify Aladdin renderer',
              toolName: 'mcp__GUI_Operate__gui_verify_vision',
              toolProvenance: { trustedBuiltin: true, serverName: 'GUI_Operate' },
              toolInput: { question: '阿拉丁智能系统主界面是否可见且没有黑屏？' },
              toolOutput: JSON.stringify({
                success: true,
                question: '阿拉丁智能系统主界面是否可见且没有黑屏？',
                answer: '主界面内容清晰可见，没有黑屏。',
                operationSuccess: true,
                screenshot_path: runtime.visualScreenshotPath,
                verification_source: 'aladdin-bundled-gui-operate',
                attestation_version: 1,
                fresh_capture: true,
                captured_at: visualCapturedAt,
                screenshot_sha256: createHash('sha256').update(visualScreenshotBytes).digest('hex'),
                screenshot_size: visualScreenshotBytes.byteLength,
              }),
              timestamp: visualCapturedAt,
            },
          },
        });
      }
      this.options.saveMessage({
        id: `assistant-${runtime.workerCalls.length}`,
        sessionId: session.id,
        role: 'assistant',
        content: [{ type: 'text', text: '已完成真实检查并启动应用。' }],
        timestamp: Date.now(),
      });
    }

    cancel = vi.fn((sessionId: string) => {
      runtime.cancelledSessions.add(sessionId);
      runtime.workerResolvers.get(sessionId)?.();
    });
    handleQuestionResponse = vi.fn();
  },
}));

vi.mock('../src/main/harness/harness-agent-engine', async () => {
  const { ClaudeAgentRunner } = await import('../src/main/claude/agent-runner');
  return {
    HarnessAgentEngine: class {
      readonly name = 'harness' as const;
      private readonly runner: {
        run: (session: Session, prompt: string, existingMessages: Message[]) => Promise<void>;
        cancel: (sessionId: string) => void;
      };

      constructor(options: unknown) {
        const FakeRunner = ClaudeAgentRunner as unknown as new (options: unknown) => {
          run: (session: Session, prompt: string, existingMessages: Message[]) => Promise<void>;
          cancel: (sessionId: string) => void;
        };
        this.runner = new FakeRunner(options);
      }

      run(session: Session, prompt: string, existingMessages: Message[]): Promise<void> {
        return this.runner.run(session, prompt, existingMessages);
      }

      cancel(sessionId: string): void {
        this.runner.cancel(sessionId);
      }
    },
  };
});

import { closeDatabase, initDatabase } from '../src/main/db/database';
import { AgentRunStore } from '../src/main/run/run-store';
import { buildWorkspaceCheckpoint } from '../src/main/goal/goal-evidence';
import { SessionManager } from '../src/main/session/session-manager';

describe('SessionManager goal-mode integration', () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'aladdin-goal-session-'));
    runtime.userDataPath = path.join(root, 'user-data');
    runtime.workerCalls.length = 0;
    runtime.plannerCalls.length = 0;
    runtime.summaryCalls.length = 0;
    runtime.summaryShouldFail = false;
    runtime.verifierQueue.length = 0;
    runtime.emitCompactionOnce = false;
    runtime.blockWorker = false;
    runtime.workerStarted.length = 0;
    runtime.workerResolvers.clear();
    runtime.cancelledSessions.clear();
    runtime.onWorkerRelease = undefined;
    runtime.blockWorkspaceCapture = false;
    runtime.workspaceCaptureStarted = false;
    runtime.releaseWorkspaceCapture = undefined;
    runtime.emitValidationEvidence = true;
    runtime.onCompaction = undefined;
    runtime.visualScreenshotPath = path.join(
      root,
      'yuma-agent',
      'gui_operate',
      'screenshots',
      `gui_verify_${Date.now()}.png`
    );
    fs.mkdirSync(path.dirname(runtime.visualScreenshotPath), { recursive: true });
    fs.writeFileSync(
      runtime.visualScreenshotPath,
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64'
      )
    );
  });

  afterEach(() => {
    closeDatabase();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('runs the real goal entry with the same specialized session, attachment, and workspace context', async () => {
    const workspace = path.join(root, 'workspace');
    fs.mkdirSync(workspace, { recursive: true });
    fs.writeFileSync(
      path.join(workspace, 'SKILL.md'),
      '---\nname: customer-report\ndescription: Generate a customer report.\n---\n',
      'utf8'
    );
    const db = initDatabase();
    const skillsManager = {
      listSkills: vi.fn(async () => [
        {
          id: 'global-customer-report',
          name: 'customer-report',
          displayName: '客户经营报告',
          enabled: true,
          runtimeStatus: 'ready',
          rootPath: workspace,
          validation: { errors: [], warnings: [] },
          resources: [],
          source: 'global',
          type: 'custom',
          createdAt: 1,
        },
      ]),
    };
    const manager = new SessionManager(db, vi.fn(), undefined, undefined, skillsManager as never);

    const session = await manager.startSession(
      '客户报告长期任务',
      '读取附件并完成真实验证',
      workspace,
      ['read', 'bash'],
      [
        {
          type: 'file_attachment',
          filename: 'input.txt',
          relativePath: '',
          size: 0,
          mimeType: 'text/plain',
          inlineDataBase64: Buffer.from('customer input', 'utf8').toString('base64'),
        },
      ],
      true,
      'global-customer-report',
      'goal'
    );

    await vi.waitFor(
      () => {
        const goal = db.raw
          .prepare('SELECT status FROM agent_goals WHERE session_id = ?')
          .get(session.id) as { status: string } | undefined;
        expect(goal?.status).toBe('completed');
      },
      { timeout: 5_000, interval: 20 }
    );

    expect(session).toMatchObject({
      cwd: workspace,
      mode: 'specialized',
      agentMode: 'goal',
      mountedPaths: [{ virtual: '/mnt/workspace', real: workspace }],
      specializedSkill: {
        id: 'global-customer-report',
        name: 'customer-report',
        displayName: '客户经营报告',
      },
    });
    expect(runtime.workerCalls).toHaveLength(1);
    expect(runtime.plannerCalls).toHaveLength(1);
    expect(runtime.plannerCalls[0].executionContext).toMatchObject({
      platform: 'win32',
      skill: {
        id: 'global-customer-report',
        name: 'customer-report',
        instructions: expect.stringContaining('Generate a customer report'),
      },
    });
    expect(runtime.plannerCalls[0].executionContext?.availableTools).toEqual(
      expect.arrayContaining(['read', 'edit', 'skill_list', 'skill_inspect'])
    );
    expect(runtime.workerCalls[0].session.specializedSkill?.id).toBe('global-customer-report');
    expect(runtime.workerCalls[0].prompt).toContain('<goal_state>');
    expect(runtime.workerCalls[0].prompt).toContain('.tmp\\input.txt');
    expect(runtime.workerCalls[0].existingMessages.at(-1)?.content).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'file_attachment',
          filename: 'input.txt',
          relativePath: '.tmp\\input.txt',
          size: 14,
        }),
      ])
    );
    expect(fs.readFileSync(path.join(workspace, '.tmp', 'input.txt'), 'utf8')).toBe(
      'customer input'
    );

    const evidenceKinds = db.raw
      .prepare(
        'SELECT kind FROM goal_evidence WHERE goal_id = (SELECT id FROM agent_goals WHERE session_id = ?) ORDER BY created_at ASC'
      )
      .all(session.id) as Array<{ kind: string }>;
    expect(evidenceKinds.map((row) => row.kind)).toEqual(
      expect.arrayContaining(['checkpoint', 'test_result', 'startup_result'])
    );
    const evidenceMetadata = db.raw
      .prepare(
        'SELECT metadata_json FROM goal_evidence WHERE goal_id = (SELECT id FROM agent_goals WHERE session_id = ?)'
      )
      .all(session.id) as Array<{ metadata_json: string | null }>;
    expect(
      evidenceMetadata.some((row) => {
        const metadata = row.metadata_json ? JSON.parse(row.metadata_json) : {};
        return Boolean(metadata.workspaceCheckpoint);
      })
    ).toBe(true);
    await vi.waitFor(() => {
      const finalReport = manager
        .getMessages(session.id)
        .flatMap((message) => message.content)
        .find((block) => block.type === 'text' && block.text.includes('## 精准任务结果'));
      expect(finalReport).toMatchObject({
        type: 'text',
        text: expect.stringContaining('状态：验收通过'),
      });
      expect((finalReport as { text: string }).text).toContain('任务已完成真实检查');
      expect((finalReport as { text: string }).text).toContain('### 交付内容');
      expect((finalReport as { text: string }).text).toContain('### 验收结果');
      expect((finalReport as { text: string }).text).toContain('### 未完成事项');
    });
    expect(runtime.summaryCalls).toHaveLength(1);
    expect(runtime.summaryCalls[0]).toMatchObject({
      status: 'completed',
      verification: expect.arrayContaining([
        expect.stringContaining('Typecheck and launch Electron'),
      ]),
    });
  });

  it('falls back to a deterministic final report without changing a completed goal', async () => {
    const workspace = path.join(root, 'summary-fallback-workspace');
    fs.mkdirSync(workspace, { recursive: true });
    runtime.summaryShouldFail = true;
    const db = initDatabase();
    const manager = new SessionManager(db, vi.fn());

    const session = await manager.startSession(
      '总结回退',
      '完成真实检查并输出易读结果',
      workspace,
      ['read', 'bash'],
      undefined,
      true,
      undefined,
      'goal'
    );

    const store = new AgentRunStore(db.raw);
    await vi.waitFor(
      () => expect(store.getLatestGoalBySession(session.id)?.status).toBe('completed'),
      { timeout: 5_000 }
    );
    await vi.waitFor(() => {
      const text = manager
        .getMessages(session.id)
        .flatMap((message) => message.content)
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .find((content) => content.includes('## 精准任务结果'));
      expect(text).toContain('任务已完成，并已通过精准模式的逐项验收。');
      expect(text).toContain('- 无。');
    });
    expect(store.getLatestGoalBySession(session.id)?.status).toBe('completed');
    expect(runtime.summaryCalls).toHaveLength(1);
  });

  it('rebuilds the original goal and keeps the specialized skill bound after context compaction', async () => {
    const workspace = path.join(root, 'compaction-workspace');
    fs.mkdirSync(workspace, { recursive: true });
    fs.writeFileSync(
      path.join(workspace, 'SKILL.md'),
      '---\nname: customer-report\ndescription: Generate a customer report.\n---\n',
      'utf8'
    );
    runtime.emitCompactionOnce = true;
    runtime.verifierQueue.push(
      {
        passed: false,
        summary: '第一轮仍缺少可核验的最终启动结果',
        checkedCriterionIds: ['test-and-startup'],
        gaps: [
          {
            criterionId: 'test-and-startup',
            summary: '压缩后继续补齐最终启动证据',
            evidence: ['真实启动输出'],
            severity: 'blocking',
          },
        ],
      },
      {
        passed: true,
        summary: '压缩后的第二轮仍保留原目标、验收基线和技能绑定',
        checkedCriterionIds: ['test-and-startup'],
        gaps: [],
      }
    );
    const db = initDatabase();
    const skillsManager = {
      listSkills: vi.fn(async () => [
        {
          id: 'global-customer-report',
          name: 'customer-report',
          displayName: '客户经营报告',
          enabled: true,
          runtimeStatus: 'ready',
          rootPath: workspace,
          validation: { errors: [], warnings: [] },
          resources: [],
          source: 'global',
          type: 'custom',
          createdAt: 1,
        },
      ]),
    };
    const manager = new SessionManager(db, vi.fn(), undefined, undefined, skillsManager as never);
    runtime.onCompaction = () => {
      db.raw.prepare('DELETE FROM messages').run();
      (manager as unknown as { messageCache: Map<string, Message[]> }).messageCache.clear();
    };
    const objective = '压缩上下文后继续完成客户经营报告并真实启动验证';

    const session = await manager.startSession(
      '上下文压缩恢复',
      objective,
      workspace,
      ['read', 'bash'],
      undefined,
      true,
      'global-customer-report',
      'goal'
    );

    await vi.waitFor(
      () => {
        const goal = new AgentRunStore(db.raw).getLatestGoalBySession(session.id);
        expect(goal?.status).toBe('completed');
      },
      { timeout: 5_000, interval: 20 }
    );

    expect(runtime.workerCalls).toHaveLength(2);
    expect(runtime.workerCalls[0].session.specializedSkill?.id).toBe('global-customer-report');
    expect(runtime.workerCalls[1].session.specializedSkill?.id).toBe('global-customer-report');
    expect(runtime.workerCalls[0].prompt).toContain(objective);
    expect(runtime.workerCalls[1].prompt).toContain(objective);
    expect(
      runtime.workerCalls[1].existingMessages.some((message) =>
        message.content.some((block) => block.type === 'text' && block.text.includes(objective))
      )
    ).toBe(false);
    expect(runtime.workerCalls[1].prompt).toContain('真实入口集成验收');
    expect(runtime.workerCalls[1].prompt).toContain('压缩后继续补齐最终启动证据');
  });

  it('cancels an in-flight goal before the agent can perform a later file write', async () => {
    const workspace = path.join(root, 'cancel-workspace');
    fs.mkdirSync(workspace, { recursive: true });
    const lateWrite = path.join(workspace, 'must-not-exist.txt');
    runtime.blockWorker = true;
    runtime.onWorkerRelease = (cancelled) => {
      if (!cancelled) fs.writeFileSync(lateWrite, 'late side effect', 'utf8');
    };
    const db = initDatabase();
    const manager = new SessionManager(db, vi.fn());

    const session = await manager.startSession(
      '取消长期目标',
      '用户取消后不允许继续写文件',
      workspace,
      ['read', 'write', 'bash'],
      undefined,
      true,
      undefined,
      'goal'
    );

    await vi.waitFor(() => expect(runtime.workerStarted).toContain(session.id), {
      timeout: 5_000,
      interval: 20,
    });
    const store = new AgentRunStore(db.raw);
    const goal = store.getLatestGoalBySession(session.id);
    expect(goal?.status).toBe('executing');

    const cancelled = manager.cancelGoal(goal?.id || '');
    expect(cancelled.status).toBe('cancelled');

    await vi.waitFor(() => expect(store.getGoal(cancelled.id)?.status).toBe('cancelled'), {
      timeout: 5_000,
      interval: 20,
    });
    await vi.waitFor(() => expect(db.sessions.get(session.id)?.status).toBe('idle'));
    expect(runtime.cancelledSessions.has(session.id)).toBe(true);
    expect(fs.existsSync(lateWrite)).toBe(false);
    expect(runtime.summaryCalls).toHaveLength(0);
    expect(
      manager
        .getMessages(session.id)
        .flatMap((message) => message.content)
        .some(
          (block) =>
            block.type === 'text' &&
            block.text.includes('## 精准任务结果') &&
            block.text.includes('状态：已取消')
        )
    ).toBe(true);
  });

  it('does not start the agent when cancellation happens during checkpoint capture', async () => {
    const workspace = path.join(root, 'cancel-during-checkpoint');
    fs.mkdirSync(workspace, { recursive: true });
    runtime.blockWorkspaceCapture = true;
    const db = initDatabase();
    const manager = new SessionManager(db, vi.fn());

    const session = await manager.startSession(
      '检查点期间取消',
      '检查点期间取消后不能启动工作模型',
      workspace,
      ['read', 'write', 'bash'],
      undefined,
      true,
      undefined,
      'goal'
    );

    await vi.waitFor(() => expect(runtime.workspaceCaptureStarted).toBe(true));
    const store = new AgentRunStore(db.raw);
    const goal = store.getLatestGoalBySession(session.id);
    expect(goal?.status).toBe('executing');
    manager.cancelGoal(goal!.id);
    runtime.releaseWorkspaceCapture?.();

    await vi.waitFor(() => expect(store.getGoal(goal!.id)?.status).toBe('cancelled'));
    await vi.waitFor(() => expect(db.sessions.get(session.id)?.status).toBe('idle'), {
      timeout: 5_000,
      interval: 20,
    });
    expect(runtime.workerCalls).toHaveLength(0);
    expect(store.getLatestByGoal(goal!.id)).toBeUndefined();
  });

  it('recovers an in-flight persisted goal after restart and resumes the same immutable baseline', async () => {
    const workspace = path.join(root, 'restart-workspace');
    fs.mkdirSync(workspace, { recursive: true });
    const db = initDatabase();
    const now = Date.now();
    db.sessions.create({
      id: 'restart-session',
      title: '重启恢复目标',
      claude_session_id: null,
      openai_thread_id: null,
      status: 'idle',
      cwd: workspace,
      mounted_paths: JSON.stringify([{ virtual: '/mnt/workspace', real: workspace }]),
      allowed_tools: JSON.stringify(['read', 'bash']),
      memory_enabled: 1,
      model: null,
      mode: 'general',
      agent_mode: 'goal',
      specialized_skill_id: null,
      specialized_skill_name: null,
      specialized_skill_display_name: null,
      created_at: now,
      updated_at: now,
    });
    const store = new AgentRunStore(db.raw);
    const goal = store.createGoal({
      sessionId: 'restart-session',
      objective: '恢复后继续完成真实检查和应用启动',
      name: '重启恢复目标',
    });
    store.transitionGoal(goal.id, 'planning');
    store.saveGoalPlan(
      goal.id,
      {
        title: '不可变恢复计划',
        summary: '保留重启前验收标准',
        steps: [
          {
            id: 'resume-and-verify',
            description: '恢复并验证',
            criterionIds: ['test-and-startup'],
            status: 'pending',
          },
        ],
        criteria: [
          {
            id: 'test-and-startup',
            description: '实际运行检查并启动 Electron',
            kind: 'required',
            evidenceRequired: ['真实测试命令结果', '真实启动输出'],
          },
        ],
        deviations: [],
      },
      { freezeBaseline: true }
    );
    store.transitionGoal(goal.id, 'executing');
    fs.writeFileSync(path.join(workspace, 'owned.txt'), 'before', 'utf8');
    const persistedCheckpoint = await buildWorkspaceCheckpoint(workspace, ['owned.txt']);
    store.addGoalEvidence(goal.id, {
      kind: 'checkpoint',
      summary: '重启前目标文件检查点',
      source: workspace,
      hash: persistedCheckpoint.files[0].sha256,
      metadata: { workspaceCheckpoint: persistedCheckpoint },
    });
    fs.writeFileSync(path.join(workspace, 'owned.txt'), 'changed while interrupted', 'utf8');
    const priorRun = store.start({
      sessionId: 'restart-session',
      prompt: '重启前运行',
      goalId: goal.id,
    });

    const manager = new SessionManager(db, vi.fn());
    expect(store.getGoal(goal.id)?.status).toBe('interrupted');

    const claimed = manager.resumeGoal(goal.id);
    expect(claimed.status).toBe('executing');
    expect(() => manager.resumeGoal(goal.id)).toThrow(/不支持继续/);

    await vi.waitFor(
      () => {
        expect(store.getGoal(goal.id)?.status).toBe('completed');
      },
      { timeout: 5_000, interval: 20 }
    );

    const restored = store.getGoal(goal.id);
    expect(restored?.id).toBe(goal.id);
    expect(restored?.objective).toBe('恢复后继续完成真实检查和应用启动');
    expect(restored?.planBaseline?.title).toBe('不可变恢复计划');
    expect(runtime.workerCalls).toHaveLength(1);
    expect(runtime.workerCalls[0].prompt).toContain('恢复后继续完成真实检查和应用启动');
    const resumedRun = store.getLatestBySession('restart-session');
    expect(resumedRun?.id).not.toBe(priorRun.id);
    expect(resumedRun?.parent_run_id).toBe(priorRun.id);
    const resumeEvidence = store
      .listGoalEvidence(goal.id)
      .find((item) => item.metadata?.resumeComparison);
    expect(resumeEvidence?.metadata?.resumeComparison).toMatchObject({
      changed: ['owned.txt'],
    });
  });

  it('requires fresh passing evidence after a persisted goal is resumed', async () => {
    const workspace = path.join(root, 'fresh-evidence-workspace');
    fs.mkdirSync(workspace, { recursive: true });
    const db = initDatabase();
    const now = Date.now();
    db.sessions.create({
      id: 'fresh-evidence-session',
      title: '恢复后重新取证',
      claude_session_id: null,
      openai_thread_id: null,
      status: 'idle',
      cwd: workspace,
      mounted_paths: JSON.stringify([{ virtual: '/mnt/workspace', real: workspace }]),
      allowed_tools: JSON.stringify(['read', 'bash']),
      memory_enabled: 1,
      model: null,
      mode: 'general',
      agent_mode: 'goal',
      specialized_skill_id: null,
      specialized_skill_name: null,
      specialized_skill_display_name: null,
      created_at: now,
      updated_at: now,
    });
    const store = new AgentRunStore(db.raw);
    const goal = store.createGoal({
      sessionId: 'fresh-evidence-session',
      objective: '恢复后必须重新运行检查和启动验收',
      name: '恢复后重新取证',
      budget: { maxWorkerRounds: 1, maxVerifierRounds: 1 },
    });
    store.transitionGoal(goal.id, 'planning');
    store.saveGoalPlan(
      goal.id,
      {
        title: '恢复证据隔离计划',
        summary: '旧的通过记录不能证明恢复后的工作区仍然正确',
        steps: [
          {
            id: 'rerun-validation',
            description: '重新运行检查和界面启动验收',
            criterionIds: ['test-and-startup'],
            status: 'pending',
          },
        ],
        criteria: [
          {
            id: 'test-and-startup',
            description: '实际运行检查并启动 Electron 界面',
            kind: 'required',
            evidenceRequired: ['真实测试命令结果', '真实启动输出'],
          },
        ],
        deviations: [],
      },
      { freezeBaseline: true }
    );
    store.addGoalEvidence(goal.id, {
      kind: 'test_result',
      criterionIds: ['test-and-startup'],
      summary: '恢复前测试通过',
      source: 'npm run typecheck',
      passed: true,
      metadata: { exitCode: 0, skipped: false, output: '1 passed' },
    });
    store.addGoalEvidence(goal.id, {
      kind: 'startup_result',
      criterionIds: ['test-and-startup'],
      summary: '恢复前界面启动通过',
      source: 'npm run dev:desktop',
      passed: true,
      metadata: {
        exitCode: 0,
        skipped: false,
        rendererVisible: true,
        blackScreen: false,
        visualVerifier: 'gui_verify_vision',
        screenshotPath: runtime.visualScreenshotPath,
        screenshotExists: true,
        screenshotHash: 'prior-screenshot-hash',
        output: 'GUI vision verified the Aladdin renderer',
      },
    });
    store.transitionGoal(goal.id, 'executing');
    runtime.emitValidationEvidence = false;

    const manager = new SessionManager(db, vi.fn());
    expect(store.getGoal(goal.id)?.status).toBe('interrupted');
    expect(manager.resumeGoal(goal.id).evidenceEpoch).toBe(1);

    await vi.waitFor(() => expect(store.getGoal(goal.id)?.status).toBe('budget_limited'), {
      timeout: 5_000,
      interval: 20,
    });
    expect(
      store
        .listGoalEvidence(goal.id, { evidenceEpoch: 1 })
        .some(
          (item) =>
            (item.kind === 'test_result' || item.kind === 'startup_result') && item.passed === true
        )
    ).toBe(false);
  });

  it('does not leave a resumed goal executing when sandbox initialization fails', async () => {
    const workspace = path.join(root, 'resume-sandbox-failure');
    fs.mkdirSync(workspace, { recursive: true });
    const db = initDatabase();
    const now = Date.now();
    db.sessions.create({
      id: 'resume-sandbox-session',
      title: '恢复沙箱失败',
      claude_session_id: null,
      openai_thread_id: null,
      status: 'idle',
      cwd: workspace,
      mounted_paths: JSON.stringify([{ virtual: '/mnt/workspace', real: workspace }]),
      allowed_tools: JSON.stringify(['read', 'bash']),
      memory_enabled: 1,
      model: null,
      mode: 'general',
      agent_mode: 'goal',
      specialized_skill_id: null,
      specialized_skill_name: null,
      specialized_skill_display_name: null,
      created_at: now,
      updated_at: now,
    });
    const store = new AgentRunStore(db.raw);
    const goal = store.createGoal({
      sessionId: 'resume-sandbox-session',
      objective: '沙箱失败时保存恢复状态',
      name: '恢复沙箱失败',
    });
    store.transitionGoal(goal.id, 'planning');
    store.transitionGoal(goal.id, 'executing');
    const manager = new SessionManager(db, vi.fn());
    expect(store.getGoal(goal.id)?.status).toBe('interrupted');
    vi.spyOn(manager as never, 'ensureSandboxInitialized').mockRejectedValueOnce(
      new Error('sandbox initialization failed')
    );

    manager.resumeGoal(goal.id);

    await vi.waitFor(() => expect(store.getGoal(goal.id)?.status).not.toBe('executing'), {
      timeout: 1_000,
      interval: 20,
    });
    expect(store.getGoal(goal.id)?.status).toBe('blocked');
    expect(store.listGoalEvents(goal.id).map((event) => event.type)).toContain(
      'goal_resume_failed'
    );
  });
});
