import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  createServer,
  type IncomingMessage,
  type Server as HttpServer,
  type ServerResponse,
} from 'node:http';
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { AgentRuntimeCustomTool } from '../extensions/agent-runtime-extension';
import type { MCPManager, MCPTool } from '../mcp/mcp-manager';
import type { MemoryService } from '../memory/memory-service';
import { log, logError } from '../utils/logger';

const LOOPBACK_HOST = '127.0.0.1';
const BRIDGE_AUTH_ENV = 'OPEN_COWORK_MCP_BRIDGE_TOKEN';
const MAX_REQUEST_BYTES = 2 * 1024 * 1024;
const MODEL_BACKED_MCP_TOOLS = new Set([
  'gui_locate_element',
  'gui_verify_vision',
  'gui_extract_info',
  'gui_assert',
  'gui_interact_vision',
]);

interface HarnessMcpBridgeDependencies {
  mcpManager: Pick<MCPManager, 'getTools' | 'callTool'>;
  memoryService?: Pick<MemoryService, 'getTools'>;
  baseCustomTools?: AgentRuntimeCustomTool[];
}

interface HarnessBridgeTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (args: Record<string, unknown>) => Promise<unknown>;
}

export interface HarnessMcpLease {
  patchPath: string;
  env: Record<string, string>;
  revoke(): void;
}

interface LeaseRecord {
  customTools: AgentRuntimeCustomTool[];
  expiresAt: number;
}

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function secureEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

function originalToolName(tool: MCPTool): string {
  if (tool.originalName) return tool.originalName;
  const match = tool.name.match(/^mcp__[^_]+(?:_[^_]*)?__(.+)$/);
  return match?.[1] || tool.name;
}

export function isHarnessSafeMcpTool(tool: MCPTool): boolean {
  return !MODEL_BACKED_MCP_TOOLS.has(originalToolName(tool).toLowerCase());
}

export function harnessBridgeMcpToolName(tool: MCPTool): string {
  return tool.name.startsWith('mcp__') ? tool.name.slice('mcp__'.length) : `External__${tool.name}`;
}

function normalizeToolResult(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object') {
    const candidate = value as Record<string, unknown>;
    if (Array.isArray(candidate.content)) {
      const normalized: Record<string, unknown> = { content: candidate.content };
      if (candidate.isError === true) normalized.isError = true;
      if (candidate.structuredContent !== undefined) {
        normalized.structuredContent = candidate.structuredContent;
      }
      if (candidate._meta !== undefined) normalized._meta = candidate._meta;
      return normalized;
    }
  }
  return {
    content: [
      {
        type: 'text',
        text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
      },
    ],
  };
}

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_REQUEST_BYTES) throw new Error('MCP request body is too large');
    chunks.push(buffer);
  }
  if (chunks.length === 0) return undefined;
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function respondJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

export class HarnessMcpBridge {
  private server?: HttpServer;
  private port?: number;
  private patchPath?: string;
  private readonly baseToken = randomBytes(32).toString('base64url');
  private readonly leases = new Map<string, LeaseRecord>();

  constructor(private readonly deps: HarnessMcpBridgeDependencies) {}

  async start(homePath: string): Promise<void> {
    if (this.server) return;
    this.server = createServer((request, response) => {
      void this.handleRequest(request, response).catch((error) => {
        logError('[HarnessMcpBridge] Request failed:', error);
        if (!response.headersSent) {
          respondJson(response, 500, {
            jsonrpc: '2.0',
            error: { code: -32603, message: 'Internal MCP bridge error' },
            id: null,
          });
        } else if (!response.writableEnded) {
          response.end();
        }
      });
    });
    await new Promise<void>((resolveStart, reject) => {
      const server = this.server!;
      server.once('error', reject);
      server.listen(0, LOOPBACK_HOST, () => {
        server.off('error', reject);
        resolveStart();
      });
    });
    const address = this.server.address();
    if (!address || typeof address === 'string') throw new Error('MCP bridge did not bind a port');
    this.port = address.port;
    mkdirSync(homePath, { recursive: true });
    this.patchPath = join(homePath, 'open-cowork-mcp-bridge.cordis.yml');
    const patch = [
      '- insert:',
      '    - id: open-cowork-mcp-bridge',
      "      name: '@deepseek-ai/dsh-mcp-client'",
      '      config:',
      '        serverName: open_cowork',
      '        transport: streamable-http',
      `        url: "http://${LOOPBACK_HOST}:${this.port}/mcp"`,
      '        headers:',
      `          Authorization: !!js '\`Bearer \${process.env.${BRIDGE_AUTH_ENV}}\`'`,
      '        toolCallTimeoutMs: 300000',
      '        failOnStartupError: true',
      '',
    ].join('\n');
    writeFileSync(this.patchPath, patch, { encoding: 'utf8', mode: 0o600 });
    try {
      chmodSync(this.patchPath, 0o600);
    } catch {
      // Windows ACLs are inherited from the private DSH_HOME directory.
    }
    log(`[HarnessMcpBridge] Listening on ${LOOPBACK_HOST}:${this.port}`);
  }

  createLease(
    customTools: AgentRuntimeCustomTool[] = [],
    ttlMs = 24 * 60 * 60 * 1000
  ): HarnessMcpLease {
    if (!this.patchPath || !this.server) throw new Error('Harness MCP bridge is not running');
    const token = customTools.length > 0 ? randomBytes(32).toString('base64url') : this.baseToken;
    const hash = tokenHash(token);
    if (customTools.length > 0) {
      this.leases.set(hash, { customTools: [...customTools], expiresAt: Date.now() + ttlMs });
    }
    return {
      patchPath: this.patchPath,
      env: { [BRIDGE_AUTH_ENV]: token },
      revoke: () => {
        if (customTools.length > 0) this.leases.delete(hash);
      },
    };
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    this.port = undefined;
    this.leases.clear();
    if (!server) return;
    await new Promise<void>((resolveStop) => server.close(() => resolveStop()));
  }

  stopImmediately(): void {
    this.server?.closeAllConnections?.();
    this.server?.close();
    this.server = undefined;
    this.port = undefined;
    this.leases.clear();
  }

  private resolveCustomTools(token: string): AgentRuntimeCustomTool[] | null {
    const baseCustomTools = this.deps.baseCustomTools || [];
    if (secureEqual(tokenHash(token), tokenHash(this.baseToken))) return [...baseCustomTools];
    const hash = tokenHash(token);
    const lease = this.leases.get(hash);
    if (!lease) return null;
    if (lease.expiresAt <= Date.now()) {
      this.leases.delete(hash);
      return null;
    }
    return [...baseCustomTools, ...lease.customTools];
  }

  private listTools(customTools: AgentRuntimeCustomTool[]): HarnessBridgeTool[] {
    const tools = new Map<string, HarnessBridgeTool>();
    for (const tool of this.deps.mcpManager.getTools().filter(isHarnessSafeMcpTool)) {
      const bridgeName = harnessBridgeMcpToolName(tool);
      tools.set(bridgeName, {
        name: bridgeName,
        description: tool.description,
        inputSchema: tool.inputSchema,
        execute: (args) => this.deps.mcpManager.callTool(tool.name, args),
      });
    }
    for (const tool of this.deps.memoryService?.getTools() || []) {
      tools.set(tool.name, {
        name: tool.name,
        description: tool.description || tool.label || tool.name,
        inputSchema: tool.parameters as Record<string, unknown>,
        execute: (args) =>
          tool.execute(randomBytes(12).toString('hex'), args, undefined, undefined, {} as never),
      });
    }
    for (const tool of customTools) {
      tools.set(tool.name, {
        name: tool.name,
        description: tool.description || tool.label || tool.name,
        inputSchema: tool.parameters as Record<string, unknown>,
        execute: (args) =>
          tool.execute(randomBytes(12).toString('hex'), args, undefined, undefined, {} as never),
      });
    }
    return Array.from(tools.values());
  }

  private async handleRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.url !== '/mcp') {
      respondJson(response, 404, { error: 'Not found' });
      return;
    }
    const authorization = request.headers.authorization || '';
    const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
    const customTools = token ? this.resolveCustomTools(token) : null;
    if (!customTools) {
      respondJson(response, 401, { error: 'Unauthorized' });
      return;
    }
    if (request.method !== 'POST') {
      respondJson(response, 405, {
        jsonrpc: '2.0',
        error: { code: -32000, message: 'Method not allowed' },
        id: null,
      });
      return;
    }

    const tools = this.listTools(customTools);
    const toolMap = new Map(tools.map((tool) => [tool.name, tool]));
    const mcpServer = new Server(
      { name: 'open-cowork-harness-bridge', version: '1.0.0' },
      {
        capabilities: { tools: {} },
        instructions:
          'Open Cowork capabilities for DeepSeek-Harness. Business reasoning remains inside Harness; tools provide deterministic actions, memory, skills, and enterprise data.',
      }
    );
    mcpServer.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema,
      })),
    }));
    mcpServer.setRequestHandler(CallToolRequestSchema, async (requestData) => {
      const tool = toolMap.get(requestData.params.name);
      if (!tool) {
        return {
          content: [{ type: 'text', text: `Tool not found: ${requestData.params.name}` }],
          isError: true,
        };
      }
      try {
        return normalizeToolResult(await tool.execute(requestData.params.arguments || {})) as never;
      } catch (error) {
        return {
          content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }],
          isError: true,
        };
      }
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await mcpServer.connect(transport);
    try {
      await transport.handleRequest(request, response, await readJsonBody(request));
    } finally {
      await transport.close().catch(() => undefined);
      await mcpServer.close().catch(() => undefined);
    }
  }
}

let activeBridge: HarnessMcpBridge | null = null;

export function setActiveHarnessMcpBridge(bridge: HarnessMcpBridge | null): void {
  activeBridge = bridge;
}

export function getActiveHarnessMcpBridge(): HarnessMcpBridge | null {
  return activeBridge;
}
