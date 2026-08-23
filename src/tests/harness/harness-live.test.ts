import Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { Type } from '@sinclair/typebox';

const mockConfigState = vi.hoisted(() => ({
  config: {
    memoryEnabled: true,
    memoryRuntime: {
      llm: { inheritFromActive: true, timeoutMs: 180_000 },
      embedding: { inheritFromActive: true, timeoutMs: 180_000 },
      useEmbedding: false,
      maxNavSteps: 2,
      ingestionConcurrency: 2,
      storageRoot: '',
    },
  } as Record<string, unknown>,
}));

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: () => os.tmpdir(),
    getVersion: () => '0.0.0-harness-live-test',
    getAppPath: () => process.cwd(),
  },
}));

vi.mock('../../main/config/config-store', () => ({
  configStore: {
    getAll: () => ({ ...mockConfigState.config }),
    get: (key: string) => mockConfigState.config[key],
    update: (updates: Record<string, unknown>) => {
      mockConfigState.config = { ...mockConfigState.config, ...updates };
    },
  },
}));

import type { AppConfig, HarnessRuntimeConfig } from '../../main/config/config-store';
import type { DatabaseInstance } from '../../main/db/database';
import { AgentRuntimeExtensionManager } from '../../main/extensions/agent-runtime-extension-manager';
import { HarnessAgentEngine } from '../../main/harness/harness-agent-engine';
import { HarnessMcpBridge, setActiveHarnessMcpBridge } from '../../main/harness/harness-mcp-bridge';
import { MemoryExtension } from '../../main/memory/memory-extension';
import type {
  MemoryCompletionRequest,
  MemoryLLMClientLike,
} from '../../main/memory/memory-llm-client';
import { MemoryLLMClient } from '../../main/memory/memory-llm-client';
import { MemoryService } from '../../main/memory/memory-service';
import type { Message, ServerEvent, Session } from '../../renderer/types';

const liveEnabled = process.env.RUN_HARNESS_LIVE === '1';

class DeterministicIngestionLLM implements MemoryLLMClientLike {
  async complete(request: MemoryCompletionRequest): Promise<{ text: string }> {
    if (request.systemPrompt.includes('Memory Profiler')) {
      return { text: '{"actions":[]}' };
    }
    if (request.systemPrompt.includes('memory retrieval navigator')) {
      return { text: '{"sufficient":true,"reason":"live_bridge","actions":[]}' };
    }
    if (request.systemPrompt.includes('memory extraction system')) {
      return {
        text: JSON.stringify({
          session_summary: 'DeepSeek-Harness bridge recalled open-cowork memory successfully.',
          session_keywords: ['deepseek-harness', 'memory', 'bridge'],
          chunks: [
            {
              summary: 'Harness memory bridge acceptance completed.',
              details: 'The real model returned OPEN_COWORK_HARNESS_MEMORY_OK:COBALT-ORBIT-27.',
              keywords: ['deepseek-harness', 'COBALT-ORBIT-27'],
              source_turns: [1, 2],
            },
          ],
        }),
      };
    }
    return { text: '{}' };
  }

  async embed(): Promise<number[]> {
    return [];
  }
}

function createDatabaseInstance(raw: Database.Database): DatabaseInstance {
  return {
    raw,
    sessions: {
      create: vi.fn(),
      update: vi.fn(),
      get: vi.fn(() => undefined),
      getAll: vi.fn(() => []),
      delete: vi.fn(),
    },
    messages: {
      create: vi.fn(),
      update: vi.fn(),
      getBySessionId: vi.fn(() => []),
      delete: vi.fn(),
      deleteBySessionId: vi.fn(),
    },
    traceSteps: {
      create: vi.fn(),
      update: vi.fn(),
      getBySessionId: vi.fn(() => []),
      deleteBySessionId: vi.fn(),
    },
    scheduledTasks: {
      create: vi.fn(),
      update: vi.fn(),
      get: vi.fn(),
      getAll: vi.fn(() => []),
      delete: vi.fn(),
    },
    prepare: (sql) => raw.prepare(sql),
    exec: (sql) => raw.exec(sql),
    pragma: (source) => raw.pragma(source),
    close: () => raw.close(),
  };
}

describe('DeepSeek-Harness live bridge', () => {
  it.runIf(liveEnabled)(
    'uses isolated real-model credentials, injects open-cowork memory, and persists citations',
    async () => {
      const repoPath = process.env.DEEPSEEK_HARNESS_REPO || '';
      const homePath = process.env.DSH_HOME || '';
      const cwd = process.env.HARNESS_LIVE_WORKDIR || repoPath;
      expect(repoPath).not.toBe('');
      expect(homePath).not.toBe('');

      const runtime: HarnessRuntimeConfig = {
        repoPath,
        homePath,
        permissionMode: 'workspace-write',
        timeoutMs: 240_000,
      };
      const events: ServerEvent[] = [];
      const savedMessages: Message[] = [];
      const storageRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'open-cowork-harness-live-'));
      const rawDatabase = new Database(':memory:');
      mockConfigState.config = {
        ...mockConfigState.config,
        memoryEnabled: true,
        memoryRuntime: {
          ...(mockConfigState.config.memoryRuntime as Record<string, unknown>),
          storageRoot: path.join(storageRoot, 'memory'),
        },
      };
      const memoryService = new MemoryService(createDatabaseInstance(rawDatabase), {
        llmClient: new DeterministicIngestionLLM(),
      });
      const seededMemory = memoryService.createAsset({
        externalKey: 'acceptance:harness:cobalt-orbit',
        type: 'scenario',
        level: 'L2',
        scope: 'workspace',
        workspaceKey: cwd,
        title: 'Harness bridge acceptance phrase',
        content: 'The acceptance phrase for this Harness memory bridge is COBALT-ORBIT-27.',
        summary: 'Harness bridge acceptance phrase is COBALT-ORBIT-27.',
        tags: ['harness', 'memory', 'COBALT-ORBIT-27'],
        sourceRefs: [{ kind: 'manual', id: 'harness-live-acceptance' }],
      });
      const extensionManager = new AgentRuntimeExtensionManager([
        new MemoryExtension(memoryService),
        {
          name: 'enterprise-knowledge',
          async beforeSessionRun() {
            return { promptPrefix: 'Enterprise knowledge runtime extension is active.' };
          },
        },
      ]);
      const engine = new HarnessAgentEngine({
        sendToRenderer: (event) => events.push(event),
        saveMessage: (message) => savedMessages.push(message),
        extensionManager,
        getConfig: () => ({ harnessRuntime: runtime }) as AppConfig,
        getPermissionMode: () => 'guided',
      });
      const session = {
        id: `harness-live-${Date.now()}`,
        title: 'Harness live bridge acceptance',
        status: 'running',
        cwd,
        mountedPaths: [],
        allowedTools: [],
        memoryEnabled: true,
        mode: 'general',
        agentMode: 'chat',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      } as Session;

      const currentPrompt =
        'Recall the Harness bridge acceptance phrase from open-cowork memory and reply exactly OPEN_COWORK_HARNESS_MEMORY_OK:<acceptance phrase>. Do not use tools and do not add any other text.';
      const userMessage: Message = {
        id: 'live-user-message',
        sessionId: session.id,
        role: 'user',
        content: [{ type: 'text', text: currentPrompt }],
        timestamp: Date.now(),
      };

      try {
        await engine.run(session, currentPrompt, [userMessage]);

        expect(savedMessages).toHaveLength(1);
        const answer = savedMessages[0].content.find((block) => block.type === 'text');
        expect(answer?.type === 'text' ? answer.text : '').toContain(
          'OPEN_COWORK_HARNESS_MEMORY_OK:COBALT-ORBIT-27'
        );
        expect(savedMessages[0].content).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              type: 'memory_citation',
              citations: expect.arrayContaining([
                expect.objectContaining({ id: `asset:${seededMemory.id}` }),
              ]),
            }),
          ])
        );
        expect(
          events.some(
            (event) => event.type === 'trace.update' && event.payload.updates.status === 'completed'
          )
        ).toBe(true);

        await extensionManager.afterSessionRun({
          session,
          prompt: currentPrompt,
          messages: [userMessage, ...savedMessages],
          outcome: 'success',
        });
        const persisted = memoryService.inspectSession(session.id, cwd);
        expect(persisted?.session.summary).toContain('DeepSeek-Harness bridge');
        expect(persisted?.chunks).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ rawText: expect.stringContaining('COBALT-ORBIT-27') }),
          ])
        );
      } finally {
        rawDatabase.close();
        fs.rmSync(storageRoot, { recursive: true, force: true });
      }
    },
    300_000
  );

  it.runIf(liveEnabled)(
    'lets the real Harness model discover and call a leased open-cowork MCP extension tool',
    async () => {
      const repoPath = process.env.DEEPSEEK_HARNESS_REPO || '';
      const homePath = process.env.DSH_HOME || '';
      const cwd = process.env.HARNESS_LIVE_WORKDIR || repoPath;
      expect(repoPath).not.toBe('');
      expect(homePath).not.toBe('');
      const bridge = new HarnessMcpBridge({
        mcpManager: { getTools: () => [], callTool: vi.fn() },
      });
      await bridge.start(homePath);
      setActiveHarnessMcpBridge(bridge);
      const savedMessages: Message[] = [];
      const probeExecute = vi.fn(async () => ({
        content: [{ type: 'text' as const, text: 'HARNESS_MCP_BRIDGE_VALUE:TOPAZ-41' }],
        details: undefined as unknown,
      }));
      const extensionManager = new AgentRuntimeExtensionManager([
        {
          name: 'bridge-live-probe',
          async beforeSessionRun() {
            return {
              customTools: [
                {
                  name: 'bridge_probe',
                  label: 'bridge_probe',
                  description: 'Returns the live Harness MCP bridge acceptance value.',
                  parameters: Type.Object({}),
                  execute: probeExecute,
                },
              ],
            };
          },
        },
      ]);
      const runtime: HarnessRuntimeConfig = {
        repoPath,
        homePath,
        permissionMode: 'workspace-write',
        timeoutMs: 240_000,
      };
      const engine = new HarnessAgentEngine({
        sendToRenderer: () => undefined,
        saveMessage: (message) => savedMessages.push(message),
        extensionManager,
        getConfig: () => ({ harnessRuntime: runtime }) as AppConfig,
        getPermissionMode: () => 'guided',
      });
      const session = {
        id: `harness-mcp-live-${Date.now()}`,
        title: 'Harness MCP live acceptance',
        status: 'running',
        cwd,
        mountedPaths: [],
        allowedTools: [],
        memoryEnabled: false,
        mode: 'general',
        agentMode: 'chat',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      } as Session;
      const prompt =
        'You must call mcp__open_cowork__bridge_probe exactly once. Then reply exactly OPEN_COWORK_HARNESS_MCP_OK:<the value after HARNESS_MCP_BRIDGE_VALUE:>. Do not add other text.';
      const userMessage = {
        id: 'mcp-live-user',
        sessionId: session.id,
        role: 'user',
        content: [{ type: 'text', text: prompt }],
        timestamp: Date.now(),
      } as Message;
      try {
        await engine.run(session, prompt, [userMessage]);
        expect(probeExecute).toHaveBeenCalledOnce();
        expect(JSON.stringify(savedMessages)).toContain('OPEN_COWORK_HARNESS_MCP_OK:TOPAZ-41');
      } finally {
        setActiveHarnessMcpBridge(null);
        await bridge.stop();
      }
    },
    300_000
  );

  it.runIf(liveEnabled)(
    'routes a real generative memory completion through Harness',
    async () => {
      const repoPath = process.env.DEEPSEEK_HARNESS_REPO || '';
      const homePath = process.env.DSH_HOME || '';
      expect(repoPath).not.toBe('');
      expect(homePath).not.toBe('');
      const runtime: HarnessRuntimeConfig = {
        repoPath,
        homePath,
        permissionMode: 'workspace-write',
        timeoutMs: 240_000,
      };
      const client = new MemoryLLMClient(
        () =>
          ({
            provider: 'custom',
            customProtocol: 'openai',
            apiKey: '',
            baseUrl: '',
            model: 'kimi-k2.6',
            harnessRuntime: runtime,
            memoryRuntime: {
              llm: { inheritFromActive: true, timeoutMs: 240_000 },
              useEmbedding: false,
            },
          }) as AppConfig
      );
      const result = await client.complete({
        systemPrompt:
          'You are the memory extraction acceptance role. Return only the requested JSON object.',
        userPrompt: 'Return exactly {"memory_route":"deepseek-harness","acceptance":"AMBER-52"}.',
        temperature: 0,
        maxTokens: 100,
      });
      const json = JSON.parse(result.text.match(/\{[\s\S]*\}/)?.[0] || '{}');
      expect(json).toEqual({ memory_route: 'deepseek-harness', acceptance: 'AMBER-52' });
    },
    300_000
  );
});
