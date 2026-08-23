import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { Type } from '@sinclair/typebox';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentRuntimeCustomTool } from '../../main/extensions/agent-runtime-extension';
import type { MCPTool } from '../../main/mcp/mcp-manager';
import { HarnessMcpBridge } from '../../main/harness/harness-mcp-bridge';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function tool(name: string, originalName: string): MCPTool {
  return {
    name,
    originalName,
    description: originalName,
    inputSchema: { type: 'object', properties: {} },
    serverId: 'gui',
    serverName: 'GUI_Operate',
  };
}

describe('HarnessMcpBridge', () => {
  it('authenticates official MCP clients and exposes safe MCP, memory, and leased extension tools', async () => {
    const homePath = mkdtempSync(join(tmpdir(), 'open-cowork-mcp-bridge-'));
    roots.push(homePath);
    const callTool = vi.fn(async (name: string) => ({
      content: [{ type: 'text', text: `called:${name}` }],
    }));
    const memoryExecute = vi.fn(async () => ({
      content: [{ type: 'text' as const, text: 'remembered cobalt' }],
      details: undefined as unknown,
    }));
    const knowledgeExecute = vi.fn(async () => ({
      content: [{ type: 'text' as const, text: 'knowledge-a' }],
      details: undefined as unknown,
    }));
    const bridge = new HarnessMcpBridge({
      mcpManager: {
        getTools: () => [
          tool('mcp__GUI_Operate__screenshot_for_display', 'screenshot_for_display'),
          tool('mcp__GUI_Operate__gui_verify_vision', 'gui_verify_vision'),
        ],
        callTool,
      },
      memoryService: {
        getTools: () => [
          {
            name: 'memory_search',
            label: 'memory_search',
            description: 'Search memory',
            parameters: Type.Object({ query: Type.String() }),
            execute: memoryExecute,
          },
        ],
      },
      baseCustomTools: [
        {
          name: 'enterprise_knowledge_search',
          label: 'enterprise_knowledge_search',
          description: 'Search enterprise knowledge',
          parameters: Type.Object({ query: Type.String() }),
          execute: knowledgeExecute,
        } as AgentRuntimeCustomTool,
      ],
    });
    await bridge.start(homePath);
    const skillExecute = vi.fn(async () => ({
      content: [{ type: 'text' as const, text: 'skill-a' }],
      details: undefined as unknown,
    }));
    const customTool = {
      name: 'skill_list',
      label: 'skill_list',
      description: 'List skills',
      parameters: Type.Object({}),
      execute: skillExecute,
    } as AgentRuntimeCustomTool;
    const lease = bridge.createLease([customTool]);
    const patch = readFileSync(lease.patchPath, 'utf8');
    expect(patch).toContain("name: '@deepseek-ai/dsh-mcp-client'");
    expect(patch).toContain('transport: streamable-http');
    expect(patch).not.toContain(Object.values(lease.env)[0]);
    const url = new URL(patch.match(/url: "([^"]+)"/)![1]);
    await expect(fetch(url)).resolves.toMatchObject({ status: 401 });

    const client = new Client({ name: 'bridge-test', version: '1.0.0' });
    const transport = new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { Authorization: `Bearer ${Object.values(lease.env)[0]}` } },
    });
    await client.connect(transport);
    const listed = await client.listTools();
    expect(listed.tools.map((entry) => entry.name)).toEqual(
      expect.arrayContaining([
        'GUI_Operate__screenshot_for_display',
        'memory_search',
        'skill_list',
        'enterprise_knowledge_search',
      ])
    );
    expect(listed.tools.map((entry) => entry.name)).not.toContain('GUI_Operate__gui_verify_vision');
    await expect(
      client.callTool({ name: 'memory_search', arguments: { query: 'cobalt' } })
    ).resolves.toMatchObject({ content: [{ type: 'text', text: 'remembered cobalt' }] });
    await expect(client.callTool({ name: 'skill_list', arguments: {} })).resolves.toMatchObject({
      content: [{ type: 'text', text: 'skill-a' }],
    });
    await expect(
      client.callTool({ name: 'GUI_Operate__screenshot_for_display', arguments: {} })
    ).resolves.toMatchObject({
      content: [{ type: 'text', text: 'called:mcp__GUI_Operate__screenshot_for_display' }],
    });
    expect(memoryExecute).toHaveBeenCalledOnce();
    expect(skillExecute).toHaveBeenCalledOnce();
    expect(callTool).toHaveBeenCalledOnce();
    await client.close();
    lease.revoke();

    const baseLease = bridge.createLease();
    const baseClient = new Client({ name: 'bridge-base-test', version: '1.0.0' });
    await baseClient.connect(
      new StreamableHTTPClientTransport(url, {
        requestInit: {
          headers: { Authorization: `Bearer ${Object.values(baseLease.env)[0]}` },
        },
      })
    );
    const baseTools = (await baseClient.listTools()).tools.map((entry) => entry.name);
    expect(baseTools).toContain('enterprise_knowledge_search');
    expect(baseTools).not.toContain('skill_list');
    await baseClient.close();
    baseLease.revoke();
    await bridge.stop();
  });
});
