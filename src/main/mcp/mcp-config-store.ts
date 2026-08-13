import Store, { type Options as StoreOptions } from 'electron-store';
import { app } from 'electron';
import * as fs from 'fs';
import * as crypto from 'crypto';
import path from 'path';
import type { MCPServerConfig } from './mcp-manager';
import { BUILTIN_GUI_OPERATE_SERVER_ID } from './gui-vision-attestation';
import { log, logError } from '../utils/logger';

/**
 * Preset MCP Server Configurations
 * These are common MCP servers that users can quickly add
 */
export const MCP_SERVER_PRESETS: Record<
  string,
  Omit<MCPServerConfig, 'id' | 'enabled'> & {
    requiresEnv?: string[];
    envDescription?: Record<string, string>;
  }
> = {
  'web-search': {
    name: 'Web_Search',
    type: 'stdio',
    command: 'node',
    args: ['{WEB_SEARCH_SERVER_PATH}'],
    env: {
      QIANFAN_SEARCH_API_KEY: '',
      BRAVE_SEARCH_API_KEY: '',
      SEARXNG_URL: '',
    },
    requiresEnv: [],
    envDescription: {
      QIANFAN_SEARCH_API_KEY: 'Optional Baidu Qianfan Search API key for strong Chinese web results',
      BRAVE_SEARCH_API_KEY: 'Optional Brave Search API key for an authorized, higher-quality provider',
      SEARXNG_URL: 'Optional self-hosted SearXNG base URL with JSON search enabled',
    },
  },
  context7: {
    name: 'Context7',
    type: 'stdio',
    command: 'npx',
    args: ['-y', '@upstash/context7-mcp@3.2.4'],
    env: {
      CONTEXT7_API_KEY: '',
    },
    requiresEnv: [],
    envDescription: {
      CONTEXT7_API_KEY: 'Optional Context7 API key for higher limits (anonymous access also works)',
    },
  },
  chrome: {
    name: 'Chrome',
    type: 'stdio',
    command: 'npx',
    args: ['-y', 'chrome-devtools-mcp@latest', '--browser-url', 'http://localhost:9222'],
  },
  notion: {
    name: 'Notion',
    type: 'stdio',
    command: 'npx',
    args: ['-y', '@notionhq/notion-mcp-server'],
    env: {
      NOTION_TOKEN: '',
    },
    requiresEnv: ['NOTION_TOKEN'],
    envDescription: {
      NOTION_TOKEN: 'Notion Internal Integration Token (get from notion.so/profile/integrations)',
    },
  },
  'software-development': {
    name: 'Software_Development',
    type: 'stdio',
    command: 'node',
    args: ['{SOFTWARE_DEV_SERVER_PATH}'], // Path will be resolved at runtime (compiled JS in production)
    env: {
      WORKSPACE_DIR: '',
      TEST_ENV: 'development',
    },
    requiresEnv: [],
    envDescription: {
      WORKSPACE_DIR: 'Workspace directory for code development (optional)',
      TEST_ENV: 'Test environment: development, staging, or production (optional)',
    },
  },
  'gui-operate': {
    name: 'GUI_Operate',
    type: 'stdio',
    command: 'node',
    args: ['{GUI_OPERATE_SERVER_PATH}'], // Path will be resolved at runtime (compiled JS in production)
    env: {},
    requiresEnv: [],
    envDescription: {
      // No environment variables required
    },
  },
};

/**
 * MCP Server Configuration Store
 */
class MCPConfigStore {
  private store: Store<{ servers: MCPServerConfig[] }>;
  private static readonly BUILTIN_WEB_SEARCH_SERVER_ID = 'builtin-web-search';

  constructor() {
    const storeOptions: StoreOptions<{ servers: MCPServerConfig[] }> & { projectName?: string } = {
      name: 'mcp-config',
      projectName: 'yuma-agent',
      defaults: {
        servers: [],
      },
    };

    this.store = new Store<{ servers: MCPServerConfig[] }>(storeOptions);
    this.ensureBuiltinWebSearchServer();
    this.ensureBuiltinGuiOperateServer();
  }

  /**
   * Get all MCP server configurations
   */
  getServers(): MCPServerConfig[] {
    return this.store.get('servers', []);
  }

  /**
   * Get a specific server configuration
   */
  getServer(serverId: string): MCPServerConfig | undefined {
    const servers = this.getServers();
    return servers.find((s) => s.id === serverId);
  }

  /**
   * Add or update a server configuration
   */
  saveServer(config: MCPServerConfig): void {
    if (
      config.id === BUILTIN_GUI_OPERATE_SERVER_ID ||
      config.name === MCP_SERVER_PRESETS['gui-operate'].name ||
      config.name === 'GUI Operate'
    ) {
      this.ensureBuiltinGuiOperateServer();
      return;
    }
    const servers = this.getServers();
    const index = servers.findIndex((s) => s.id === config.id);

    if (index >= 0) {
      servers[index] = config;
    } else {
      servers.push(config);
    }

    this.store.set('servers', servers);
  }

  /**
   * Delete a server configuration
   */
  deleteServer(serverId: string): void {
    if (serverId === BUILTIN_GUI_OPERATE_SERVER_ID) {
      this.ensureBuiltinGuiOperateServer();
      return;
    }
    const servers = this.getServers();
    const filtered = servers.filter((s) => s.id !== serverId);
    this.store.set('servers', filtered);
  }

  /**
   * Update all server configurations
   */
  setServers(servers: MCPServerConfig[]): void {
    this.store.set('servers', servers);
    this.ensureBuiltinGuiOperateServer();
  }

  /**
   * Get enabled servers only
   */
  getEnabledServers(): MCPServerConfig[] {
    return this.getServers().filter((s) => s.enabled);
  }

  /**
   * Get preset configurations
   */
  getPresets(): Record<string, Omit<MCPServerConfig, 'id' | 'enabled'>> {
    return MCP_SERVER_PRESETS;
  }

  /**
   * Get the path to a MCP server file in the mcp directory
   */
  private getMcpServerPath(filename: string): string | null {
    // In development: __dirname points to dist-electron/main
    // In production: appPath points to the app.asar or unpacked app
    if (app.isPackaged) {
      // Production: use compiled JavaScript files from extraResources/mcp
      // Convert .ts extension to .js
      const jsFilename = filename.replace(/\.ts$/, '.js');
      const mcpPath = path.join(process.resourcesPath || '', 'mcp', jsFilename);

      // Check if compiled JS file exists in resources
      try {
        if (fs.existsSync(mcpPath)) {
          return mcpPath;
        }
      } catch {
        // Fall through to development path
      }
    }

    // Development: __dirname is dist-electron/main
    // Need to go up 2 levels to get to project root (dist-electron/main -> dist-electron -> project root)
    const projectRoot = path.join(__dirname, '..', '..');

    // Prefer bundled JS from dist-mcp in development.
    // This avoids attempting to run TypeScript directly with `node`.
    const jsFilename = filename.replace(/\.ts$/, '.js');
    const devBundledPath = path.join(projectRoot, 'dist-mcp', jsFilename);
    try {
      if (fs.existsSync(devBundledPath)) {
        return devBundledPath;
      }
    } catch {
      // Fall through to source path
    }

    // Fallback: navigate to src/main/mcp/[filename]
    const sourcePath = path.join(projectRoot, 'src', 'main', 'mcp', filename);

    // Verify file exists and log for debugging
    try {
      if (fs.existsSync(sourcePath)) {
        log(`[MCPConfigStore] MCP Server path resolved (${filename}):`, sourcePath);
        return sourcePath;
      } else {
        logError(`[MCPConfigStore] File not found at:`, sourcePath);
        logError('[MCPConfigStore] __dirname:', __dirname);
        logError('[MCPConfigStore] projectRoot:', projectRoot);
      }
    } catch (error) {
      logError('[MCPConfigStore] Error checking file:', error);
    }

    return null;
  }

  /**
   * Get the path to the Software Development MCP server file
   */
  private getSoftwareDevServerPath(): string | null {
    return this.getMcpServerPath('software-dev-server-example.ts');
  }

  /**
   * Get the path to the GUI Operate MCP server file
   */
  private getGuiOperateServerPath(): string | null {
    return this.getMcpServerPath('gui-operate-server.ts');
  }

  /**
   * Get the path to the Web Search MCP server file
   */
  private getWebSearchServerPath(): string | null {
    return this.getMcpServerPath('web-search-server.ts');
  }

  /**
   * Ensure the built-in web search tools exist for new and existing installs.
   */
  private ensureBuiltinWebSearchServer(): void {
    const servers = this.getServers();
    const serverIndex = servers.findIndex(
      (server) =>
        server.id === MCPConfigStore.BUILTIN_WEB_SEARCH_SERVER_ID ||
        server.name === MCP_SERVER_PRESETS['web-search'].name
    );

    const freshServer = this.createFromPreset('web-search', true);
    if (!freshServer) {
      return;
    }

    if (serverIndex >= 0) {
      const existingServer = servers[serverIndex];
      const allowedEnvKeys = ['QIANFAN_SEARCH_API_KEY', 'BRAVE_SEARCH_API_KEY', 'SEARXNG_URL'] as const;
      const preservedEnv = Object.fromEntries(
        allowedEnvKeys.map((key) => [key, existingServer.env?.[key] || freshServer.env?.[key] || ''])
      );
      const updatedServer: MCPServerConfig = {
        ...freshServer,
        id: existingServer.id || MCPConfigStore.BUILTIN_WEB_SEARCH_SERVER_ID,
        enabled: true,
        env: preservedEnv,
      };
      if (JSON.stringify(existingServer) !== JSON.stringify(updatedServer)) {
        servers[serverIndex] = updatedServer;
        this.store.set('servers', servers);
        log('[MCPConfigStore] Refreshed built-in Web_Search MCP server');
      }
      return;
    }

    this.store.set('servers', [
      {
        ...freshServer,
        id: MCPConfigStore.BUILTIN_WEB_SEARCH_SERVER_ID,
      },
      ...servers,
    ]);
    log('[MCPConfigStore] Added built-in Web_Search MCP server');
  }

  /**
   * Keep the visual verifier on one reserved, immutable local definition.
   * User-supplied servers may not reuse its name or inject environment variables.
   */
  private ensureBuiltinGuiOperateServer(): void {
    const freshServer = this.createFromPreset('gui-operate', true);
    if (!freshServer) return;
    const lockedServer: MCPServerConfig = {
      ...freshServer,
      id: BUILTIN_GUI_OPERATE_SERVER_ID,
      enabled: true,
      env: {},
    };
    const retainedServers = this.getServers().filter(
      (server) =>
        server.id !== BUILTIN_GUI_OPERATE_SERVER_ID &&
        server.name !== MCP_SERVER_PRESETS['gui-operate'].name &&
        server.name !== 'GUI Operate'
    );
    const nextServers = [lockedServer, ...retainedServers];
    if (JSON.stringify(this.getServers()) !== JSON.stringify(nextServers)) {
      this.store.set('servers', nextServers);
      log('[MCPConfigStore] Locked built-in GUI_Operate MCP server');
    }
  }

  /**
   * Create a server config from a preset
   */
  createFromPreset(presetKey: string, enabled: boolean = false): MCPServerConfig | null {
    const preset = MCP_SERVER_PRESETS[presetKey];
    if (!preset) {
      return null;
    }

    // Resolve path placeholders for presets
    let resolvedPreset = { ...preset };

    if (preset.args) {
      resolvedPreset = {
        ...preset,
        args: preset.args.map((arg) => {
          // Software Development server path
          if (arg === '{SOFTWARE_DEV_SERVER_PATH}') {
            return this.getSoftwareDevServerPath() || arg;
          }
          // GUI Operate server path
          if (arg === '{GUI_OPERATE_SERVER_PATH}') {
            return this.getGuiOperateServerPath() || arg;
          }
          // Web Search server path
          if (arg === '{WEB_SEARCH_SERVER_PATH}') {
            return this.getWebSearchServerPath() || arg;
          }
          return arg;
        }),
      };
    }

    return {
      ...resolvedPreset,
      id: `mcp-${presetKey}-${crypto.randomUUID()}`,
      enabled,
    };
  }
}

// Singleton instance
export const mcpConfigStore = new MCPConfigStore();
