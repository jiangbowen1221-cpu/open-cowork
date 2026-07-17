import { createHash } from 'node:crypto';
import os from 'node:os';

import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: {
    isPackaged: false,
    getPath: () => os.tmpdir(),
    getVersion: () => '0.0.0-test',
    getAppPath: () => process.cwd(),
  },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { GoalOrchestrator } from '../src/main/goal/goal-orchestrator';
import { MCPManager } from '../src/main/mcp/mcp-manager';
import { AgentRunStore } from '../src/main/run/run-store';

type TestManagerInternals = {
  clients: Map<string, unknown>;
  tools: Map<string, unknown>;
};

describe('goal mode MCP integration', () => {
  let database: Database.Database;
  let store: AgentRunStore;

  beforeEach(() => {
    database = new Database(':memory:');
    database.exec('CREATE TABLE sessions (id TEXT PRIMARY KEY)');
    database.prepare('INSERT INTO sessions (id) VALUES (?)').run('mcp-goal-session');
    store = new AgentRunStore(database);
  });

  afterEach(() => database.close());

  it('runs an MCP tool through the real manager during a goal worker round', async () => {
    const manager = new MCPManager();
    const client = {
      callTool: vi.fn().mockResolvedValue({
        content: [{ type: 'text', text: '{"status":"ready","records":3}' }],
      }),
    };
    const toolName = 'mcp__Command_Center__get_goal_evidence';
    const internals = manager as MCPManager & TestManagerInternals;
    internals.clients = new Map([['command-center', client]]);
    internals.tools = new Map([
      [
        toolName,
        {
          name: toolName,
          description: '读取目标验收所需的实时证据',
          inputSchema: { type: 'object', properties: {} },
          serverId: 'command-center',
          serverName: 'Command_Center',
        },
      ],
    ]);

    const orchestrator = new GoalOrchestrator({
      store,
      planner: async () => ({
        title: 'MCP 目标验收',
        summary: '调用现有 MCP 管理器并保留运行轨迹',
        steps: [
          {
            id: 'call-mcp',
            description: '调用 MCP 工具',
            criterionIds: ['mcp-trace'],
            status: 'pending',
          },
        ],
        criteria: [
          {
            id: 'mcp-trace',
            description: 'MCP 工具运行轨迹成功',
            kind: 'required',
            evidenceRequired: ['真实 MCP 运行轨迹'],
          },
        ],
        deviations: [],
      }),
      worker: async () => {
        const result = await manager.callTool(toolName, { goalId: 'goal-1' });
        const serialized = JSON.stringify(result);
        return {
          output: serialized,
          summary: 'MCP 工具返回了目标验收数据',
          evidence: [
            {
              kind: 'runtime_trace' as const,
              summary: 'MCP 工具调用成功',
              source: toolName,
              passed: true,
              hash: createHash('sha256').update(serialized).digest('hex'),
              criterionIds: ['mcp-trace'],
              metadata: { toolName, idempotent: true },
            },
          ],
          tokensUsed: 10,
        };
      },
      verifier: async () => ({
        passed: true,
        summary: '已核对 MCP 返回值和运行轨迹',
        checkedCriterionIds: ['mcp-trace'],
        gaps: [],
      }),
      strategist: async () => ({
        reason: '无需重构',
        changedApproach: ['继续使用现有 MCPManager'],
        nextActions: ['保留 MCP 轨迹证据'],
      }),
    });

    const result = await orchestrator.run({
      sessionId: 'mcp-goal-session',
      objective: '在长期目标中调用现有 MCP 工具',
      name: 'MCP 长期目标',
      maxWorkerRounds: 1,
      maxVerifierRounds: 1,
    });

    expect(result.status).toBe('completed');
    expect(client.callTool).toHaveBeenCalledWith({
      name: 'get_goal_evidence',
      arguments: { goalId: 'goal-1' },
    });
    expect(store.listGoalEvidence(result.id)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'runtime_trace',
          source: toolName,
          criterionIds: ['mcp-trace'],
        }),
      ])
    );
  });
});
