import { contextBridge, ipcRenderer } from 'electron';
import type {
  ClientEvent,
  ServerEvent,
  AppConfig,
  CreateSetPayload,
  ProviderPresets,
  Skill,
  SkillPromptDocument,
  SkillResourceDocument,
  SkillCreateFromTextInput,
  SkillInstallFromUrlInput,
  SkillInstallOperationResult,
  ApiTestInput,
  ApiTestResult,
  PluginCatalogItemV2,
  InstalledPlugin,
  PluginInstallResultV2,
  PluginToggleResult,
  PluginComponentKind,
  ScheduleTask,
  ScheduleCreateInput,
  ScheduleUpdateInput,
  ProviderModelInfo,
  LocalOllamaDiscoveryResult,
  HarnessProvisionInput,
  HarnessProvisionResult,
  HarnessRuntimeStatus,
  HarnessWebStatus,
  MemoryOverview,
  MemorySearchResult,
  MemoryReadResult,
  MemorySearchScope,
  MemoryDebugFileInfo,
  MemoryDebugFileContent,
  MemoryInspectSessionResult,
  LicenseStatus,
  LicenseActivationResult,
  AgentRun,
  AgentRunSnapshot,
  AgentGoal,
} from '../renderer/types';
import type { DiagnosticInput, DiagnosticResult } from '../renderer/types';
import type {
  McpServerConfig,
  McpTool,
  McpServerStatus,
  McpPresetsMap,
  RemoteConfig,
  GatewayConfig,
  FeishuChannelConfig,
  PairedUser,
  PairingRequest,
  RemoteSessionMapping,
} from '../shared/ipc-types';
import type {
  AlertEvent,
  AlertIngestInput,
  AlertRule,
  KnowledgeBase,
  KnowledgeDocument,
  KnowledgeImportInput,
  KnowledgeIndexAudit,
  KnowledgeIndexRepairResult,
  KnowledgeOverview,
  KnowledgePermission,
  KnowledgeSearchResult,
  ReportGenerationInput,
  ReportGenerationResult,
  ReportTemplate,
  ReportTemplateImportInput,
  ReportTemplateOverview,
} from '../shared/enterprise-types';
import type {
  AgentAdaptiveDraft,
  AgentAdaptiveDraftCreateInput,
  AgentBindingInput,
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
  SkillFixtureDefinition,
  SkillObservation,
  SkillObservationCreateInput,
  SkillVersion,
  MemoryAsset,
  MemoryAssetCreateInput,
  MemoryAssetOverview,
  MemoryAssetQuery,
  MemoryAssetUpdateInput,
  MemoryAssetVersion,
  MemoryAuditEvent,
  MemoryDreamCandidate,
  MemoryDreamCandidateQuery,
  MemoryDreamReviewInput,
  MemoryDreamRun,
  MemoryDreamRunInput,
  MemoryGrant,
  MemoryGrantPermission,
  MemoryGrantSubjectType,
  MemoryPurgeResult,
  MemoryPortableBundle,
  MemoryPortableImportResult,
  MemorySyncConflict,
  MemorySyncRun,
} from '../shared/memory-contracts';

// Track registered callbacks to prevent duplicate listeners
let registeredCallback: ((event: ServerEvent) => void) | null = null;
let ipcListener: ((event: Electron.IpcRendererEvent, data: ServerEvent) => void) | null = null;

// Allowlist of valid ClientEvent types to prevent spoofing arbitrary IPC channels
const ALLOWED_CLIENT_EVENTS: ReadonlySet<string> = new Set<ClientEvent['type']>([
  'session.start',
  'session.continue',
  'session.stop',
  'session.delete',
  'session.batchDelete',
  'session.list',
  'session.getMessages',
  'session.getTraceSteps',
  'permission.response',
  'sudo.password.response',
  'settings.update',
  'folder.select',
  'workdir.get',
  'workdir.set',
  'workdir.select',
]);

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('electronAPI', {
  // Send events to main process
  send: (event: ClientEvent) => {
    if (!ALLOWED_CLIENT_EVENTS.has(event.type)) {
      console.warn('[Preload] Blocked unauthorized event type:', event.type);
      return;
    }
    console.log('[Preload] Sending event:', event.type);
    ipcRenderer.send('client-event', event);
  },

  // Receive events from main process - ensures only ONE listener
  on: (callback: (event: ServerEvent) => void) => {
    // Remove previous listener if exists
    if (ipcListener) {
      console.log('[Preload] Removing previous listener');
      ipcRenderer.removeListener('server-event', ipcListener);
    }

    registeredCallback = callback;
    ipcListener = (_: Electron.IpcRendererEvent, data: ServerEvent) => {
      console.log('[Preload] Received event:', data.type);
      if (registeredCallback) {
        registeredCallback(data);
      }
    };

    console.log('[Preload] Registering new listener');
    ipcRenderer.on('server-event', ipcListener);

    // Return cleanup function
    return () => {
      console.log('[Preload] Cleanup called');
      if (ipcListener) {
        ipcRenderer.removeListener('server-event', ipcListener);
        ipcListener = null;
        registeredCallback = null;
      }
    };
  },

  // Invoke and wait for response
  invoke: async <T>(event: ClientEvent): Promise<T> => {
    if (!ALLOWED_CLIENT_EVENTS.has(event.type)) {
      console.warn('[Preload] Blocked unauthorized invoke type:', event.type);
      throw new Error(`Unauthorized event type: ${event.type}`);
    }
    console.log('[Preload] Invoking:', event.type);
    return ipcRenderer.invoke('client-invoke', event);
  },

  // Platform info
  platform: process.platform,

  // System theme
  getSystemTheme: () => ipcRenderer.invoke('system.getTheme'),

  // App info
  getVersion: () => ipcRenderer.invoke('get-version'),

  license: {
    getStatus: (): Promise<LicenseStatus> => ipcRenderer.invoke('license.getStatus'),
    activate: (licenseKey: string): Promise<LicenseActivationResult> =>
      ipcRenderer.invoke('license.activate', licenseKey),
    deactivate: (): Promise<LicenseStatus> => ipcRenderer.invoke('license.deactivate'),
  },

  // Open links in default browser
  openExternal: (url: string) => {
    // Sanitize mailto: URLs to strip dangerous query params that could attach files
    let safeUrl = url;
    if (/^mailto:/i.test(url)) {
      try {
        const parsed = new URL(url);
        parsed.searchParams.delete('attach');
        parsed.searchParams.delete('attachment');
        safeUrl = parsed.toString();
      } catch {
        // If URL parsing fails, block the call
        return Promise.resolve(false);
      }
    }
    return ipcRenderer.invoke('shell.openExternal', safeUrl);
  },
  showItemInFolder: (filePath: string, cwd?: string) =>
    ipcRenderer.invoke('shell.showItemInFolder', filePath, cwd),

  // Select files using native dialog
  selectFiles: (): Promise<string[]> => ipcRenderer.invoke('dialog.selectFiles'),

  artifacts: {
    listRecentFiles: (
      cwd: string,
      sinceMs: number,
      limit = 50
    ): Promise<Array<{ path: string; modifiedAt: number; size: number }>> =>
      ipcRenderer.invoke('artifacts.listRecentFiles', cwd, sinceMs, Math.min(limit, 500)),
  },

  // Config methods
  config: {
    get: (): Promise<AppConfig> => ipcRenderer.invoke('config.get'),
    getPresets: (): Promise<ProviderPresets> => ipcRenderer.invoke('config.getPresets'),
    save: (config: Partial<AppConfig>): Promise<{ success: boolean; config: AppConfig }> =>
      ipcRenderer.invoke('config.save', config),
    createSet: (payload: CreateSetPayload): Promise<{ success: boolean; config: AppConfig }> =>
      ipcRenderer.invoke('config.createSet', payload),
    renameSet: (payload: {
      id: string;
      name: string;
    }): Promise<{ success: boolean; config: AppConfig }> =>
      ipcRenderer.invoke('config.renameSet', payload),
    deleteSet: (payload: { id: string }): Promise<{ success: boolean; config: AppConfig }> =>
      ipcRenderer.invoke('config.deleteSet', payload),
    switchSet: (payload: { id: string }): Promise<{ success: boolean; config: AppConfig }> =>
      ipcRenderer.invoke('config.switchSet', payload),
    isConfigured: (): Promise<boolean> => ipcRenderer.invoke('config.isConfigured'),
    test: (config: ApiTestInput): Promise<ApiTestResult> =>
      ipcRenderer.invoke('config.test', config),
    listModels: (payload: {
      provider: AppConfig['provider'];
      apiKey: string;
      baseUrl?: string;
    }): Promise<ProviderModelInfo[]> => ipcRenderer.invoke('config.listModels', payload),
    diagnose: (input: DiagnosticInput): Promise<DiagnosticResult> =>
      ipcRenderer.invoke('config.diagnose', input),
    discoverLocal: (payload?: { baseUrl?: string }): Promise<LocalOllamaDiscoveryResult> =>
      ipcRenderer.invoke('config.discover-local', payload),
  },

  harness: {
    getStatus: (): Promise<HarnessRuntimeStatus> => ipcRenderer.invoke('harness.getStatus'),
    provision: (input: HarnessProvisionInput): Promise<HarnessProvisionResult> =>
      ipcRenderer.invoke('harness.provision', input),
    getWebStatus: (): Promise<HarnessWebStatus> => ipcRenderer.invoke('harness.web.getStatus'),
    startWeb: (): Promise<HarnessWebStatus> => ipcRenderer.invoke('harness.web.start'),
    stopWeb: (): Promise<HarnessWebStatus> => ipcRenderer.invoke('harness.web.stop'),
    openWeb: (): Promise<boolean> => ipcRenderer.invoke('harness.web.open'),
  },

  // Window control methods
  window: {
    minimize: () => ipcRenderer.send('window.minimize'),
    maximize: () => ipcRenderer.send('window.maximize'),
    close: () => ipcRenderer.send('window.close'),
  },

  // MCP methods
  mcp: {
    getServers: (): Promise<McpServerConfig[]> => ipcRenderer.invoke('mcp.getServers'),
    getServer: (serverId: string): Promise<McpServerConfig | undefined> =>
      ipcRenderer.invoke('mcp.getServer', serverId),
    saveServer: (config: McpServerConfig): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('mcp.saveServer', config),
    deleteServer: (serverId: string): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('mcp.deleteServer', serverId),
    getTools: (): Promise<McpTool[]> => ipcRenderer.invoke('mcp.getTools'),
    getServerStatus: (): Promise<McpServerStatus[]> => ipcRenderer.invoke('mcp.getServerStatus'),
    getPresets: (): Promise<McpPresetsMap> => ipcRenderer.invoke('mcp.getPresets'),
  },

  // Skills methods
  skills: {
    getAll: (): Promise<Skill[]> => ipcRenderer.invoke('skills.getAll'),
    install: (skillPath: string): Promise<{ success: boolean; skill: Skill }> =>
      ipcRenderer.invoke('skills.install', skillPath),
    installFromUrl: (input: SkillInstallFromUrlInput): Promise<SkillInstallOperationResult> =>
      ipcRenderer.invoke('skills.installFromUrl', input),
    createFromText: (input: SkillCreateFromTextInput): Promise<SkillInstallOperationResult> =>
      ipcRenderer.invoke('skills.createFromText', input),
    delete: (skillId: string): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('skills.delete', skillId),
    setEnabled: (skillId: string, enabled: boolean): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('skills.setEnabled', skillId, enabled),
    validate: (skillPath: string): Promise<{ valid: boolean; errors: string[] }> =>
      ipcRenderer.invoke('skills.validate', skillPath),
    readPrompt: (skillId: string): Promise<SkillPromptDocument> =>
      ipcRenderer.invoke('skills.readPrompt', skillId),
    readResource: (skillId: string, relativePath: string): Promise<SkillResourceDocument> =>
      ipcRenderer.invoke('skills:readResource', skillId, relativePath),
    updatePrompt: (skillId: string, content: string): Promise<SkillPromptDocument> =>
      ipcRenderer.invoke('skills.updatePrompt', skillId, content),
    getStoragePath: (): Promise<string> => ipcRenderer.invoke('skills.getStoragePath'),
    setStoragePath: (
      targetPath: string,
      migrate = true
    ): Promise<{
      success: boolean;
      path: string;
      migratedCount: number;
      skippedCount: number;
      error?: string;
    }> => ipcRenderer.invoke('skills.setStoragePath', targetPath, migrate),
    openStoragePath: (): Promise<{ success: boolean; path: string; error?: string }> =>
      ipcRenderer.invoke('skills.openStoragePath'),
  },

  plugins: {
    listCatalog: (options?: { installableOnly?: boolean }): Promise<PluginCatalogItemV2[]> =>
      ipcRenderer.invoke('plugins.listCatalog', options),
    listInstalled: (): Promise<InstalledPlugin[]> => ipcRenderer.invoke('plugins.listInstalled'),
    install: (pluginName: string): Promise<PluginInstallResultV2> =>
      ipcRenderer.invoke('plugins.install', pluginName),
    setEnabled: (pluginId: string, enabled: boolean): Promise<PluginToggleResult> =>
      ipcRenderer.invoke('plugins.setEnabled', pluginId, enabled),
    setComponentEnabled: (
      pluginId: string,
      component: PluginComponentKind,
      enabled: boolean
    ): Promise<PluginToggleResult> =>
      ipcRenderer.invoke('plugins.setComponentEnabled', pluginId, component, enabled),
    uninstall: (pluginId: string): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('plugins.uninstall', pluginId),
  },

  // Sandbox methods
  sandbox: {
    getStatus: (): Promise<{
      platform: string;
      mode: string;
      initialized: boolean;
      wsl?: {
        available: boolean;
        distro?: string;
        nodeAvailable?: boolean;
        version?: string;
        pythonAvailable?: boolean;
        pythonVersion?: string;
        pipAvailable?: boolean;
        claudeCodeAvailable?: boolean;
      };
      lima?: {
        available: boolean;
        instanceExists?: boolean;
        instanceRunning?: boolean;
        instanceName?: string;
        nodeAvailable?: boolean;
        version?: string;
        pythonAvailable?: boolean;
        pythonVersion?: string;
        pipAvailable?: boolean;
        claudeCodeAvailable?: boolean;
      };
      error?: string;
    }> => ipcRenderer.invoke('sandbox.getStatus'),
    checkWSL: (): Promise<{
      available: boolean;
      distro?: string;
      nodeAvailable?: boolean;
      version?: string;
      pythonAvailable?: boolean;
      pythonVersion?: string;
      pipAvailable?: boolean;
      claudeCodeAvailable?: boolean;
    }> => ipcRenderer.invoke('sandbox.checkWSL'),
    checkLima: (): Promise<{
      available: boolean;
      instanceExists?: boolean;
      instanceRunning?: boolean;
      instanceName?: string;
      nodeAvailable?: boolean;
      version?: string;
      pythonAvailable?: boolean;
      pythonVersion?: string;
      pipAvailable?: boolean;
      claudeCodeAvailable?: boolean;
    }> => ipcRenderer.invoke('sandbox.checkLima'),
    installNodeInWSL: (distro: string): Promise<boolean> =>
      ipcRenderer.invoke('sandbox.installNodeInWSL', distro),
    installPythonInWSL: (distro: string): Promise<boolean> =>
      ipcRenderer.invoke('sandbox.installPythonInWSL', distro),
    installNodeInLima: (): Promise<boolean> => ipcRenderer.invoke('sandbox.installNodeInLima'),
    installPythonInLima: (): Promise<boolean> => ipcRenderer.invoke('sandbox.installPythonInLima'),
    startLimaInstance: (): Promise<boolean> => ipcRenderer.invoke('sandbox.startLimaInstance'),
    stopLimaInstance: (): Promise<boolean> => ipcRenderer.invoke('sandbox.stopLimaInstance'),
    retrySetup: (): Promise<{ success: boolean; error?: string; result?: unknown }> =>
      ipcRenderer.invoke('sandbox.retrySetup'),
    retryLimaSetup: (): Promise<{ success: boolean; error?: string; result?: unknown }> =>
      ipcRenderer.invoke('sandbox.retryLimaSetup'),
  },

  // Logs methods
  logs: {
    getPath: (): Promise<string | null> => ipcRenderer.invoke('logs.getPath'),
    getDirectory: (): Promise<string> => ipcRenderer.invoke('logs.getDirectory'),
    getAll: (): Promise<Array<{ name: string; path: string; size: number; mtime: Date }>> =>
      ipcRenderer.invoke('logs.getAll'),
    export: (): Promise<{ success: boolean; path?: string; size?: number; error?: string }> =>
      ipcRenderer.invoke('logs.export'),
    open: (): Promise<{ success: boolean; error?: string }> => ipcRenderer.invoke('logs.open'),
    clear: (): Promise<{ success: boolean; deletedCount?: number; error?: string }> =>
      ipcRenderer.invoke('logs.clear'),
    setEnabled: (
      enabled: boolean
    ): Promise<{ success: boolean; enabled?: boolean; error?: string }> =>
      ipcRenderer.invoke('logs.setEnabled', enabled),
    isEnabled: (): Promise<{ success: boolean; enabled?: boolean; error?: string }> =>
      ipcRenderer.invoke('logs.isEnabled'),
    write: (
      level: 'info' | 'warn' | 'error',
      ...args: unknown[]
    ): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('logs.write', level, ...args),
  },

  // Remote control methods
  remote: {
    getConfig: (): Promise<RemoteConfig> => ipcRenderer.invoke('remote.getConfig'),
    getStatus: (): Promise<{
      running: boolean;
      port?: number;
      publicUrl?: string;
      channels: Array<{ type: string; connected: boolean; error?: string }>;
      activeSessions: number;
      pendingPairings: number;
    }> => ipcRenderer.invoke('remote.getStatus'),
    setEnabled: (enabled: boolean): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('remote.setEnabled', enabled),
    updateGatewayConfig: (
      config: Partial<GatewayConfig>
    ): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('remote.updateGatewayConfig', config),
    updateFeishuConfig: (
      config: FeishuChannelConfig
    ): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('remote.updateFeishuConfig', config),
    getPairedUsers: (): Promise<PairedUser[]> => ipcRenderer.invoke('remote.getPairedUsers'),
    getPendingPairings: (): Promise<PairingRequest[]> =>
      ipcRenderer.invoke('remote.getPendingPairings'),
    approvePairing: (
      channelType: string,
      userId: string
    ): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('remote.approvePairing', channelType, userId),
    revokePairing: (
      channelType: string,
      userId: string
    ): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('remote.revokePairing', channelType, userId),
    rejectPairing: (
      channelType: string,
      userId: string
    ): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('remote.rejectPairing', channelType, userId),
    getRemoteSessions: (): Promise<RemoteSessionMapping[]> =>
      ipcRenderer.invoke('remote.getRemoteSessions'),
    clearRemoteSession: (sessionId: string): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('remote.clearRemoteSession', sessionId),
    getTunnelStatus: (): Promise<{
      connected: boolean;
      url: string | null;
      provider: string;
      error?: string;
    }> => ipcRenderer.invoke('remote.getTunnelStatus'),
    getWebhookUrl: (): Promise<string | null> => ipcRenderer.invoke('remote.getWebhookUrl'),
    restart: (): Promise<{ success: boolean; error?: string }> =>
      ipcRenderer.invoke('remote.restart'),
  },

  schedule: {
    list: (): Promise<ScheduleTask[]> => ipcRenderer.invoke('schedule.list'),
    create: (payload: ScheduleCreateInput): Promise<ScheduleTask> =>
      ipcRenderer.invoke('schedule.create', payload),
    update: (id: string, updates: ScheduleUpdateInput): Promise<ScheduleTask | null> =>
      ipcRenderer.invoke('schedule.update', id, updates),
    delete: (id: string): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('schedule.delete', id),
    toggle: (id: string, enabled: boolean): Promise<ScheduleTask | null> =>
      ipcRenderer.invoke('schedule.toggle', id, enabled),
    runNow: (id: string): Promise<ScheduleTask | null> => ipcRenderer.invoke('schedule.runNow', id),
  },

  runs: {
    resume: (runId: string): Promise<{ accepted: true; sessionId: string; parentRunId: string }> =>
      ipcRenderer.invoke('runs.resume', runId),
    getLatest: (sessionId: string): Promise<AgentRun | null> =>
      ipcRenderer.invoke('runs.getLatest', sessionId),
    getLatestSnapshot: (sessionId: string): Promise<AgentRunSnapshot | null> =>
      ipcRenderer.invoke('runs.getLatestSnapshot', sessionId),
  },

  goals: {
    getLatest: (sessionId: string): Promise<AgentGoal | null> =>
      ipcRenderer.invoke('goals.getLatest', sessionId),
    pause: (goalId: string): Promise<AgentGoal> => ipcRenderer.invoke('goals.pause', goalId),
    resume: (goalId: string): Promise<AgentGoal> => ipcRenderer.invoke('goals.resume', goalId),
    cancel: (goalId: string): Promise<AgentGoal> => ipcRenderer.invoke('goals.cancel', goalId),
  },

  memory: {
    getOverview: (cwd?: string): Promise<MemoryOverview> =>
      ipcRenderer.invoke('memory.getOverview', cwd),
    search: (payload: {
      query: string;
      cwd?: string;
      sourceWorkspace?: string | null;
      scope?: MemorySearchScope;
      limit?: number;
    }): Promise<MemorySearchResult[]> => ipcRenderer.invoke('memory.search', payload),
    read: (id: string): Promise<MemoryReadResult | null> => ipcRenderer.invoke('memory.read', id),
    rebuildWorkspace: (cwd: string): Promise<{ success: boolean; workspaceKey: string }> =>
      ipcRenderer.invoke('memory.rebuildWorkspace', cwd),
    clearWorkspace: (cwd: string): Promise<{ success: boolean; workspaceKey: string }> =>
      ipcRenderer.invoke('memory.clearWorkspace', cwd),
    clearCoreMemory: (): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('memory.clearCoreMemory'),
    rebuildAll: (): Promise<{ success: boolean; workspaceCount: number; sessionCount: number }> =>
      ipcRenderer.invoke('memory.rebuildAll'),
    listFiles: (): Promise<MemoryDebugFileInfo[]> => ipcRenderer.invoke('memory.listFiles'),
    readFile: (filePath: string): Promise<MemoryDebugFileContent> =>
      ipcRenderer.invoke('memory.readFile', filePath),
    inspectSession: (
      sessionId: string,
      workspaceKey?: string
    ): Promise<MemoryInspectSessionResult | null> =>
      ipcRenderer.invoke('memory.inspectSession', sessionId, workspaceKey),
    setEnabled: (enabled: boolean): Promise<{ success: boolean; enabled: boolean }> =>
      ipcRenderer.invoke('memory.setEnabled', enabled),
    getAssetOverview: (): Promise<MemoryAssetOverview> =>
      ipcRenderer.invoke('memory.assets.overview'),
    listAssets: (query?: MemoryAssetQuery): Promise<MemoryAsset[]> =>
      ipcRenderer.invoke('memory.assets.list', query),
    getAsset: (id: string): Promise<MemoryAsset | null> =>
      ipcRenderer.invoke('memory.assets.get', id),
    createAsset: (input: MemoryAssetCreateInput): Promise<MemoryAsset> =>
      ipcRenderer.invoke('memory.assets.create', input),
    updateAsset: (id: string, input: MemoryAssetUpdateInput): Promise<MemoryAsset> =>
      ipcRenderer.invoke('memory.assets.update', id, input),
    setAssetLocked: (id: string, locked: boolean): Promise<MemoryAsset> =>
      ipcRenderer.invoke('memory.assets.setLocked', id, locked),
    forgetAsset: (id: string, reason?: string): Promise<MemoryAsset> =>
      ipcRenderer.invoke('memory.assets.forget', id, reason),
    restoreAsset: (id: string): Promise<MemoryAsset> =>
      ipcRenderer.invoke('memory.assets.restore', id),
    purgeAsset: (id: string, confirmation: string, reason?: string): Promise<MemoryPurgeResult> =>
      ipcRenderer.invoke('memory.assets.purge', id, confirmation, reason),
    listAssetVersions: (id: string): Promise<MemoryAssetVersion[]> =>
      ipcRenderer.invoke('memory.assets.versions', id),
    rollbackAsset: (id: string, version: number): Promise<MemoryAsset> =>
      ipcRenderer.invoke('memory.assets.rollback', id, version),
    listAssetAudit: (id?: string, limit?: number): Promise<MemoryAuditEvent[]> =>
      ipcRenderer.invoke('memory.assets.audit', id, limit),
    runDream: (input: MemoryDreamRunInput): Promise<MemoryDreamRun> =>
      ipcRenderer.invoke('memory.dream.run', input),
    listDreamRuns: (limit?: number): Promise<MemoryDreamRun[]> =>
      ipcRenderer.invoke('memory.dream.runs', limit),
    listDreamCandidates: (query?: MemoryDreamCandidateQuery): Promise<MemoryDreamCandidate[]> =>
      ipcRenderer.invoke('memory.dream.candidates', query),
    reviewDreamCandidate: (
      id: string,
      input: Omit<MemoryDreamReviewInput, 'actor'>
    ): Promise<MemoryDreamCandidate> => ipcRenderer.invoke('memory.dream.review', id, input),
    listAssetGrants: (id: string): Promise<MemoryGrant[]> =>
      ipcRenderer.invoke('memory.assets.grants.list', id),
    setAssetGrant: (
      id: string,
      input: {
        subjectType: MemoryGrantSubjectType;
        subjectId: string;
        permissions: MemoryGrantPermission[];
      }
    ): Promise<MemoryGrant> => ipcRenderer.invoke('memory.assets.grants.set', id, input),
    deleteAssetGrant: (id: string, grantId: string): Promise<boolean> =>
      ipcRenderer.invoke('memory.assets.grants.delete', id, grantId),
    syncMemory: (): Promise<MemorySyncRun> => ipcRenderer.invoke('memory.sync.run'),
    exportMemoryBundle: (): Promise<MemoryPortableBundle> =>
      ipcRenderer.invoke('memory.sync.export'),
    importMemoryBundle: (bundle: unknown): Promise<MemoryPortableImportResult> =>
      ipcRenderer.invoke('memory.sync.import', bundle),
    listMemorySyncRuns: (limit?: number): Promise<MemorySyncRun[]> =>
      ipcRenderer.invoke('memory.sync.runs', limit),
    listMemorySyncConflicts: (
      status?: MemorySyncConflict['status']
    ): Promise<MemorySyncConflict[]> => ipcRenderer.invoke('memory.sync.conflicts', status),
    resolveMemorySyncConflict: (
      id: string,
      decision: 'local' | 'remote'
    ): Promise<{ asset: MemoryAsset; conflict: MemorySyncConflict }> =>
      ipcRenderer.invoke('memory.sync.conflicts.resolve', id, decision),
    getMemoryGraphHealth: (): Promise<{
      available: boolean;
      provider: string;
      reason?: string;
      latencyMs?: number;
    }> => ipcRenderer.invoke('memory.graph.health'),
    queryMemoryGraph: (input: {
      query: string;
      limit?: number;
      datasetIds?: string[];
    }): Promise<
      Array<{
        provider: string;
        assetId?: string | null;
        text: string;
        score: number;
        metadata: Record<string, unknown>;
      }>
    > => ipcRenderer.invoke('memory.graph.query', input),
    listAgentProfiles: (includeArchived?: boolean): Promise<AgentProfile[]> =>
      ipcRenderer.invoke('memory.agents.list', includeArchived),
    getAgentProfile: (id: string): Promise<AgentProfile | null> =>
      ipcRenderer.invoke('memory.agents.get', id),
    createAgentProfile: (input: AgentProfileCreateInput): Promise<AgentProfile> =>
      ipcRenderer.invoke('memory.agents.create', input),
    updateAgentProtectedLayer: (
      id: string,
      input: AgentProtectedLayerUpdateInput
    ): Promise<AgentProfile> => ipcRenderer.invoke('memory.agents.protected', id, input),
    updateAgentProfileMetadata: (
      id: string,
      input: {
        name?: string;
        description?: string;
        scope?: AgentProfile['scope'];
        workspaceKey?: string | null;
        isDefault?: boolean;
        status?: AgentProfile['status'];
        reason?: string;
      }
    ): Promise<AgentProfile> => ipcRenderer.invoke('memory.agents.metadata', id, input),
    createAgentAdaptiveDraft: (
      id: string,
      input: AgentAdaptiveDraftCreateInput
    ): Promise<AgentAdaptiveDraft> => ipcRenderer.invoke('memory.agents.drafts.create', id, input),
    listAgentAdaptiveDrafts: (
      id?: string,
      status?: AgentAdaptiveDraft['status']
    ): Promise<AgentAdaptiveDraft[]> => ipcRenderer.invoke('memory.agents.drafts.list', id, status),
    publishAgentAdaptiveDraft: (id: string): Promise<AgentProfile> =>
      ipcRenderer.invoke('memory.agents.drafts.publish', id),
    rejectAgentAdaptiveDraft: (id: string): Promise<AgentAdaptiveDraft> =>
      ipcRenderer.invoke('memory.agents.drafts.reject', id),
    setAgentBindings: (id: string, bindings: AgentBindingInput[]): Promise<AgentProfile> =>
      ipcRenderer.invoke('memory.agents.bindings', id, bindings),
    listAgentProfileVersions: (id: string): Promise<AgentProfileVersion[]> =>
      ipcRenderer.invoke('memory.agents.versions', id),
    rollbackAgentProfile: (id: string, version: number): Promise<AgentProfile> =>
      ipcRenderer.invoke('memory.agents.rollback', id, version),
    previewAgentMd: (input: AgentRuntimeResolutionInput): Promise<string> =>
      ipcRenderer.invoke('memory.agents.preview', input),
    recordSkillObservation: (input: SkillObservationCreateInput): Promise<SkillObservation> =>
      ipcRenderer.invoke('memory.skills.observations.record', input),
    listSkillObservations: (skillId?: string, limit?: number): Promise<SkillObservation[]> =>
      ipcRenderer.invoke('memory.skills.observations.list', skillId, limit),
    createSkillCandidate: (input: SkillCandidateCreateInput): Promise<SkillCandidate> =>
      ipcRenderer.invoke('memory.skills.candidates.create', input),
    getSkillCandidate: (id: string): Promise<SkillCandidate | null> =>
      ipcRenderer.invoke('memory.skills.candidates.get', id),
    listSkillCandidates: (
      statuses?: SkillCandidateStatus[],
      limit?: number
    ): Promise<SkillCandidate[]> =>
      ipcRenderer.invoke('memory.skills.candidates.list', statuses, limit),
    evaluateSkillCandidate: (
      id: string,
      fixtures: SkillFixtureDefinition[]
    ): Promise<SkillEvaluation> =>
      ipcRenderer.invoke('memory.skills.candidates.evaluate', id, fixtures),
    listSkillEvaluations: (id: string): Promise<SkillEvaluation[]> =>
      ipcRenderer.invoke('memory.skills.evaluations.list', id),
    startSkillCanary: (id: string, percent: number): Promise<SkillCandidate> =>
      ipcRenderer.invoke('memory.skills.canary.start', id, percent),
    assignSkillCanary: (id: string, sessionId: string): Promise<SkillCanaryCohort> =>
      ipcRenderer.invoke('memory.skills.canary.assign', id, sessionId),
    recordSkillCanaryOutcome: (
      id: string,
      input: SkillCanaryOutcomeInput
    ): Promise<SkillCanaryOutcome> => ipcRenderer.invoke('memory.skills.canary.outcome', id, input),
    getSkillCanaryMetrics: (id: string): Promise<SkillCanaryMetrics> =>
      ipcRenderer.invoke('memory.skills.canary.metrics', id),
    completeSkillCanary: (
      id: string,
      options: { minCandidateSamples?: number; minimumSuccessRate?: number }
    ): Promise<SkillCandidate> => ipcRenderer.invoke('memory.skills.canary.complete', id, options),
    promoteSkillCandidate: (id: string): Promise<SkillCandidate> =>
      ipcRenderer.invoke('memory.skills.candidates.promote', id),
    listSkillVersions: (skillId: string): Promise<SkillVersion[]> =>
      ipcRenderer.invoke('memory.skills.versions.list', skillId),
    rollbackSkillVersion: (skillId: string, version: number): Promise<SkillVersion> =>
      ipcRenderer.invoke('memory.skills.versions.rollback', skillId, version),
  },

  knowledge: {
    getOverview: (): Promise<KnowledgeOverview> => ipcRenderer.invoke('knowledge.getOverview'),
    listBases: (): Promise<KnowledgeBase[]> => ipcRenderer.invoke('knowledge.listBases'),
    createBase: (input: {
      name: string;
      description?: string;
      tags?: string[];
    }): Promise<KnowledgeBase> => ipcRenderer.invoke('knowledge.createBase', input),
    listDocuments: (
      knowledgeBaseId?: string,
      role?: KnowledgePermission
    ): Promise<KnowledgeDocument[]> =>
      ipcRenderer.invoke('knowledge.listDocuments', knowledgeBaseId, role),
    importDocument: (input: KnowledgeImportInput): Promise<KnowledgeDocument> =>
      ipcRenderer.invoke('knowledge.importDocument', input),
    deleteDocument: (documentId: string): Promise<{ success: boolean }> =>
      ipcRenderer.invoke('knowledge.deleteDocument', documentId),
    updateDocument: (
      documentId: string,
      updates: {
        name?: string;
        version?: string;
        source?: string;
        permissions?: KnowledgePermission[];
        tags?: string[];
      }
    ): Promise<KnowledgeDocument> =>
      ipcRenderer.invoke('knowledge.updateDocument', documentId, updates),
    search: (input: {
      query: string;
      knowledgeBaseIds?: string[];
      role?: KnowledgePermission;
      limit?: number;
    }): Promise<KnowledgeSearchResult[]> => ipcRenderer.invoke('knowledge.search', input),
    auditIndex: (): Promise<KnowledgeIndexAudit> => ipcRenderer.invoke('knowledge.auditIndex'),
    repairIndex: (): Promise<KnowledgeIndexRepairResult> =>
      ipcRenderer.invoke('knowledge.repairIndex'),
    seedDemo: (): Promise<{ knowledgeBase: KnowledgeBase; documents: KnowledgeDocument[] }> =>
      ipcRenderer.invoke('knowledge.seedDemo'),
  },

  reportTemplates: {
    getOverview: (): Promise<ReportTemplateOverview> =>
      ipcRenderer.invoke('reportTemplates.getOverview'),
    list: (): Promise<ReportTemplate[]> => ipcRenderer.invoke('reportTemplates.list'),
    seedBuiltins: (): Promise<ReportTemplate[]> =>
      ipcRenderer.invoke('reportTemplates.seedBuiltins'),
    importTemplate: (input: ReportTemplateImportInput): Promise<ReportTemplate> =>
      ipcRenderer.invoke('reportTemplates.import', input),
    generate: (input: ReportGenerationInput): Promise<ReportGenerationResult> =>
      ipcRenderer.invoke('reportTemplates.generate', input),
  },

  alerts: {
    listEvents: (): Promise<AlertEvent[]> => ipcRenderer.invoke('alerts.listEvents'),
    listRules: (): Promise<AlertRule[]> => ipcRenderer.invoke('alerts.listRules'),
    saveRule: (
      input: Omit<AlertRule, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
    ): Promise<AlertRule> => ipcRenderer.invoke('alerts.saveRule', input),
    ingest: (input: AlertIngestInput): Promise<AlertEvent> =>
      ipcRenderer.invoke('alerts.ingest', input),
    seedDemo: (): Promise<{ rules: AlertRule[]; events: AlertEvent[] }> =>
      ipcRenderer.invoke('alerts.seedDemo'),
  },
});

// Type declaration for the renderer process
declare global {
  interface Window {
    electronAPI: {
      send: (event: ClientEvent) => void;
      on: (callback: (event: ServerEvent) => void) => () => void;
      invoke: <T>(event: ClientEvent) => Promise<T>;
      platform: NodeJS.Platform;
      getSystemTheme: () => Promise<{ shouldUseDarkColors: boolean }>;
      getVersion: () => Promise<string>;
      license: {
        getStatus: () => Promise<LicenseStatus>;
        activate: (licenseKey: string) => Promise<LicenseActivationResult>;
        deactivate: () => Promise<LicenseStatus>;
      };
      openExternal: (url: string) => Promise<boolean>;
      showItemInFolder: (filePath: string, cwd?: string) => Promise<boolean>;
      selectFiles: () => Promise<string[]>;
      artifacts: {
        listRecentFiles: (
          cwd: string,
          sinceMs: number,
          limit?: number
        ) => Promise<Array<{ path: string; modifiedAt: number; size: number }>>;
      };
      config: {
        get: () => Promise<AppConfig>;
        getPresets: () => Promise<ProviderPresets>;
        save: (config: Partial<AppConfig>) => Promise<{ success: boolean; config: AppConfig }>;
        createSet: (payload: CreateSetPayload) => Promise<{ success: boolean; config: AppConfig }>;
        renameSet: (payload: {
          id: string;
          name: string;
        }) => Promise<{ success: boolean; config: AppConfig }>;
        deleteSet: (payload: { id: string }) => Promise<{ success: boolean; config: AppConfig }>;
        switchSet: (payload: { id: string }) => Promise<{ success: boolean; config: AppConfig }>;
        isConfigured: () => Promise<boolean>;
        test: (config: ApiTestInput) => Promise<ApiTestResult>;
        listModels: (payload: {
          provider: AppConfig['provider'];
          apiKey: string;
          baseUrl?: string;
        }) => Promise<ProviderModelInfo[]>;
        diagnose: (input: DiagnosticInput) => Promise<DiagnosticResult>;
        discoverLocal: (payload?: { baseUrl?: string }) => Promise<LocalOllamaDiscoveryResult>;
      };
      harness: {
        getStatus: () => Promise<HarnessRuntimeStatus>;
        provision: (input: HarnessProvisionInput) => Promise<HarnessProvisionResult>;
        getWebStatus: () => Promise<HarnessWebStatus>;
        startWeb: () => Promise<HarnessWebStatus>;
        stopWeb: () => Promise<HarnessWebStatus>;
        openWeb: () => Promise<boolean>;
      };
      window: {
        minimize: () => void;
        maximize: () => void;
        close: () => void;
      };
      mcp: {
        getServers: () => Promise<McpServerConfig[]>;
        getServer: (serverId: string) => Promise<McpServerConfig | undefined>;
        saveServer: (config: McpServerConfig) => Promise<{ success: boolean; error?: string }>;
        deleteServer: (serverId: string) => Promise<{ success: boolean }>;
        getTools: () => Promise<McpTool[]>;
        getServerStatus: () => Promise<McpServerStatus[]>;
        getPresets: () => Promise<McpPresetsMap>;
      };
      skills: {
        getAll: () => Promise<Skill[]>;
        install: (skillPath: string) => Promise<{ success: boolean; skill: Skill }>;
        installFromUrl: (input: SkillInstallFromUrlInput) => Promise<SkillInstallOperationResult>;
        createFromText: (input: SkillCreateFromTextInput) => Promise<SkillInstallOperationResult>;
        delete: (skillId: string) => Promise<{ success: boolean }>;
        setEnabled: (skillId: string, enabled: boolean) => Promise<{ success: boolean }>;
        validate: (skillPath: string) => Promise<{ valid: boolean; errors: string[] }>;
        readPrompt: (skillId: string) => Promise<SkillPromptDocument>;
        readResource: (skillId: string, relativePath: string) => Promise<SkillResourceDocument>;
        updatePrompt: (skillId: string, content: string) => Promise<SkillPromptDocument>;
        getStoragePath: () => Promise<string>;
        setStoragePath: (
          targetPath: string,
          migrate?: boolean
        ) => Promise<{
          success: boolean;
          path: string;
          migratedCount: number;
          skippedCount: number;
          error?: string;
        }>;
        openStoragePath: () => Promise<{ success: boolean; path: string; error?: string }>;
      };
      plugins: {
        listCatalog: (options?: { installableOnly?: boolean }) => Promise<PluginCatalogItemV2[]>;
        listInstalled: () => Promise<InstalledPlugin[]>;
        install: (pluginName: string) => Promise<PluginInstallResultV2>;
        setEnabled: (pluginId: string, enabled: boolean) => Promise<PluginToggleResult>;
        setComponentEnabled: (
          pluginId: string,
          component: PluginComponentKind,
          enabled: boolean
        ) => Promise<PluginToggleResult>;
        uninstall: (pluginId: string) => Promise<{ success: boolean }>;
      };
      sandbox: {
        getStatus: () => Promise<{
          platform: string;
          mode: string;
          initialized: boolean;
          wsl?: {
            available: boolean;
            distro?: string;
            nodeAvailable?: boolean;
            version?: string;
            pythonAvailable?: boolean;
            pythonVersion?: string;
            pipAvailable?: boolean;
            claudeCodeAvailable?: boolean;
          };
          lima?: {
            available: boolean;
            instanceExists?: boolean;
            instanceRunning?: boolean;
            instanceName?: string;
            nodeAvailable?: boolean;
            version?: string;
            pythonAvailable?: boolean;
            pythonVersion?: string;
            pipAvailable?: boolean;
            claudeCodeAvailable?: boolean;
          };
          error?: string;
        }>;
        checkWSL: () => Promise<{
          available: boolean;
          distro?: string;
          nodeAvailable?: boolean;
          version?: string;
          pythonAvailable?: boolean;
          pythonVersion?: string;
          pipAvailable?: boolean;
          claudeCodeAvailable?: boolean;
        }>;
        checkLima: () => Promise<{
          available: boolean;
          instanceExists?: boolean;
          instanceRunning?: boolean;
          instanceName?: string;
          nodeAvailable?: boolean;
          version?: string;
          pythonAvailable?: boolean;
          pythonVersion?: string;
          pipAvailable?: boolean;
          claudeCodeAvailable?: boolean;
        }>;
        installNodeInWSL: (distro: string) => Promise<boolean>;
        installPythonInWSL: (distro: string) => Promise<boolean>;
        installNodeInLima: () => Promise<boolean>;
        installPythonInLima: () => Promise<boolean>;
        startLimaInstance: () => Promise<boolean>;
        stopLimaInstance: () => Promise<boolean>;
        retrySetup: () => Promise<{ success: boolean; error?: string; result?: unknown }>;
        retryLimaSetup: () => Promise<{ success: boolean; error?: string; result?: unknown }>;
      };
      logs: {
        getPath: () => Promise<string | null>;
        getDirectory: () => Promise<string>;
        getAll: () => Promise<Array<{ name: string; path: string; size: number; mtime: Date }>>;
        export: () => Promise<{ success: boolean; path?: string; size?: number; error?: string }>;
        open: () => Promise<{ success: boolean; error?: string }>;
        clear: () => Promise<{ success: boolean; deletedCount?: number; error?: string }>;
        setEnabled: (
          enabled: boolean
        ) => Promise<{ success: boolean; enabled?: boolean; error?: string }>;
        isEnabled: () => Promise<{ success: boolean; enabled?: boolean; error?: string }>;
        write: (
          level: 'info' | 'warn' | 'error',
          ...args: unknown[]
        ) => Promise<{ success: boolean; error?: string }>;
      };
      remote: {
        getConfig: () => Promise<RemoteConfig>;
        getStatus: () => Promise<{
          running: boolean;
          port?: number;
          publicUrl?: string;
          channels: Array<{ type: string; connected: boolean; error?: string }>;
          activeSessions: number;
          pendingPairings: number;
        }>;
        setEnabled: (enabled: boolean) => Promise<{ success: boolean; error?: string }>;
        updateGatewayConfig: (
          config: Partial<GatewayConfig>
        ) => Promise<{ success: boolean; error?: string }>;
        updateFeishuConfig: (
          config: FeishuChannelConfig
        ) => Promise<{ success: boolean; error?: string }>;
        getPairedUsers: () => Promise<PairedUser[]>;
        getPendingPairings: () => Promise<PairingRequest[]>;
        approvePairing: (
          channelType: string,
          userId: string
        ) => Promise<{ success: boolean; error?: string }>;
        revokePairing: (
          channelType: string,
          userId: string
        ) => Promise<{ success: boolean; error?: string }>;
        rejectPairing: (
          channelType: string,
          userId: string
        ) => Promise<{ success: boolean; error?: string }>;
        getRemoteSessions: () => Promise<RemoteSessionMapping[]>;
        clearRemoteSession: (sessionId: string) => Promise<{ success: boolean; error?: string }>;
        getTunnelStatus: () => Promise<{
          connected: boolean;
          url: string | null;
          provider: string;
          error?: string;
        }>;
        getWebhookUrl: () => Promise<string | null>;
        restart: () => Promise<{ success: boolean; error?: string }>;
      };
      schedule: {
        list: () => Promise<ScheduleTask[]>;
        create: (payload: ScheduleCreateInput) => Promise<ScheduleTask>;
        update: (id: string, updates: ScheduleUpdateInput) => Promise<ScheduleTask | null>;
        delete: (id: string) => Promise<{ success: boolean }>;
        toggle: (id: string, enabled: boolean) => Promise<ScheduleTask | null>;
        runNow: (id: string) => Promise<ScheduleTask | null>;
      };
      runs: {
        resume: (
          runId: string
        ) => Promise<{ accepted: true; sessionId: string; parentRunId: string }>;
        getLatest: (sessionId: string) => Promise<AgentRun | null>;
        getLatestSnapshot: (sessionId: string) => Promise<AgentRunSnapshot | null>;
      };
      goals: {
        getLatest: (sessionId: string) => Promise<AgentGoal | null>;
        pause: (goalId: string) => Promise<AgentGoal>;
        resume: (goalId: string) => Promise<AgentGoal>;
        cancel: (goalId: string) => Promise<AgentGoal>;
      };
      memory: {
        getOverview: (cwd?: string) => Promise<MemoryOverview>;
        search: (payload: {
          query: string;
          cwd?: string;
          sourceWorkspace?: string | null;
          scope?: MemorySearchScope;
          limit?: number;
        }) => Promise<MemorySearchResult[]>;
        read: (id: string) => Promise<MemoryReadResult | null>;
        rebuildWorkspace: (cwd: string) => Promise<{ success: boolean; workspaceKey: string }>;
        clearWorkspace: (cwd: string) => Promise<{ success: boolean; workspaceKey: string }>;
        clearCoreMemory: () => Promise<{ success: boolean }>;
        rebuildAll: () => Promise<{
          success: boolean;
          workspaceCount: number;
          sessionCount: number;
        }>;
        listFiles: () => Promise<MemoryDebugFileInfo[]>;
        readFile: (filePath: string) => Promise<MemoryDebugFileContent>;
        inspectSession: (
          sessionId: string,
          workspaceKey?: string
        ) => Promise<MemoryInspectSessionResult | null>;
        setEnabled: (enabled: boolean) => Promise<{ success: boolean; enabled: boolean }>;
        getAssetOverview: () => Promise<MemoryAssetOverview>;
        listAssets: (query?: MemoryAssetQuery) => Promise<MemoryAsset[]>;
        getAsset: (id: string) => Promise<MemoryAsset | null>;
        createAsset: (input: MemoryAssetCreateInput) => Promise<MemoryAsset>;
        updateAsset: (id: string, input: MemoryAssetUpdateInput) => Promise<MemoryAsset>;
        setAssetLocked: (id: string, locked: boolean) => Promise<MemoryAsset>;
        forgetAsset: (id: string, reason?: string) => Promise<MemoryAsset>;
        restoreAsset: (id: string) => Promise<MemoryAsset>;
        purgeAsset: (
          id: string,
          confirmation: string,
          reason?: string
        ) => Promise<MemoryPurgeResult>;
        listAssetVersions: (id: string) => Promise<MemoryAssetVersion[]>;
        rollbackAsset: (id: string, version: number) => Promise<MemoryAsset>;
        listAssetAudit: (id?: string, limit?: number) => Promise<MemoryAuditEvent[]>;
        runDream: (input: MemoryDreamRunInput) => Promise<MemoryDreamRun>;
        listDreamRuns: (limit?: number) => Promise<MemoryDreamRun[]>;
        listDreamCandidates: (query?: MemoryDreamCandidateQuery) => Promise<MemoryDreamCandidate[]>;
        reviewDreamCandidate: (
          id: string,
          input: Omit<MemoryDreamReviewInput, 'actor'>
        ) => Promise<MemoryDreamCandidate>;
        listAssetGrants: (id: string) => Promise<MemoryGrant[]>;
        setAssetGrant: (
          id: string,
          input: {
            subjectType: MemoryGrantSubjectType;
            subjectId: string;
            permissions: MemoryGrantPermission[];
          }
        ) => Promise<MemoryGrant>;
        deleteAssetGrant: (id: string, grantId: string) => Promise<boolean>;
        syncMemory: () => Promise<MemorySyncRun>;
        exportMemoryBundle: () => Promise<MemoryPortableBundle>;
        importMemoryBundle: (bundle: unknown) => Promise<MemoryPortableImportResult>;
        listMemorySyncRuns: (limit?: number) => Promise<MemorySyncRun[]>;
        listMemorySyncConflicts: (
          status?: MemorySyncConflict['status']
        ) => Promise<MemorySyncConflict[]>;
        resolveMemorySyncConflict: (
          id: string,
          decision: 'local' | 'remote'
        ) => Promise<{ asset: MemoryAsset; conflict: MemorySyncConflict }>;
        getMemoryGraphHealth: () => Promise<{
          available: boolean;
          provider: string;
          reason?: string;
          latencyMs?: number;
        }>;
        queryMemoryGraph: (input: {
          query: string;
          limit?: number;
          datasetIds?: string[];
        }) => Promise<
          Array<{
            provider: string;
            assetId?: string | null;
            text: string;
            score: number;
            metadata: Record<string, unknown>;
          }>
        >;
        listAgentProfiles: (includeArchived?: boolean) => Promise<AgentProfile[]>;
        getAgentProfile: (id: string) => Promise<AgentProfile | null>;
        createAgentProfile: (input: AgentProfileCreateInput) => Promise<AgentProfile>;
        updateAgentProtectedLayer: (
          id: string,
          input: AgentProtectedLayerUpdateInput
        ) => Promise<AgentProfile>;
        updateAgentProfileMetadata: (
          id: string,
          input: {
            name?: string;
            description?: string;
            scope?: AgentProfile['scope'];
            workspaceKey?: string | null;
            isDefault?: boolean;
            status?: AgentProfile['status'];
            reason?: string;
          }
        ) => Promise<AgentProfile>;
        createAgentAdaptiveDraft: (
          id: string,
          input: AgentAdaptiveDraftCreateInput
        ) => Promise<AgentAdaptiveDraft>;
        listAgentAdaptiveDrafts: (
          id?: string,
          status?: AgentAdaptiveDraft['status']
        ) => Promise<AgentAdaptiveDraft[]>;
        publishAgentAdaptiveDraft: (id: string) => Promise<AgentProfile>;
        rejectAgentAdaptiveDraft: (id: string) => Promise<AgentAdaptiveDraft>;
        setAgentBindings: (id: string, bindings: AgentBindingInput[]) => Promise<AgentProfile>;
        listAgentProfileVersions: (id: string) => Promise<AgentProfileVersion[]>;
        rollbackAgentProfile: (id: string, version: number) => Promise<AgentProfile>;
        previewAgentMd: (input: AgentRuntimeResolutionInput) => Promise<string>;
        recordSkillObservation: (input: SkillObservationCreateInput) => Promise<SkillObservation>;
        listSkillObservations: (skillId?: string, limit?: number) => Promise<SkillObservation[]>;
        createSkillCandidate: (input: SkillCandidateCreateInput) => Promise<SkillCandidate>;
        getSkillCandidate: (id: string) => Promise<SkillCandidate | null>;
        listSkillCandidates: (
          statuses?: SkillCandidateStatus[],
          limit?: number
        ) => Promise<SkillCandidate[]>;
        evaluateSkillCandidate: (
          id: string,
          fixtures: SkillFixtureDefinition[]
        ) => Promise<SkillEvaluation>;
        listSkillEvaluations: (id: string) => Promise<SkillEvaluation[]>;
        startSkillCanary: (id: string, percent: number) => Promise<SkillCandidate>;
        assignSkillCanary: (id: string, sessionId: string) => Promise<SkillCanaryCohort>;
        recordSkillCanaryOutcome: (
          id: string,
          input: SkillCanaryOutcomeInput
        ) => Promise<SkillCanaryOutcome>;
        getSkillCanaryMetrics: (id: string) => Promise<SkillCanaryMetrics>;
        completeSkillCanary: (
          id: string,
          options: { minCandidateSamples?: number; minimumSuccessRate?: number }
        ) => Promise<SkillCandidate>;
        promoteSkillCandidate: (id: string) => Promise<SkillCandidate>;
        listSkillVersions: (skillId: string) => Promise<SkillVersion[]>;
        rollbackSkillVersion: (skillId: string, version: number) => Promise<SkillVersion>;
      };
      knowledge: {
        getOverview: () => Promise<KnowledgeOverview>;
        listBases: () => Promise<KnowledgeBase[]>;
        createBase: (input: {
          name: string;
          description?: string;
          tags?: string[];
        }) => Promise<KnowledgeBase>;
        listDocuments: (
          knowledgeBaseId?: string,
          role?: KnowledgePermission
        ) => Promise<KnowledgeDocument[]>;
        importDocument: (input: KnowledgeImportInput) => Promise<KnowledgeDocument>;
        deleteDocument: (documentId: string) => Promise<{ success: boolean }>;
        updateDocument: (
          documentId: string,
          updates: {
            name?: string;
            version?: string;
            source?: string;
            permissions?: KnowledgePermission[];
            tags?: string[];
          }
        ) => Promise<KnowledgeDocument>;
        search: (input: {
          query: string;
          knowledgeBaseIds?: string[];
          role?: KnowledgePermission;
          limit?: number;
        }) => Promise<KnowledgeSearchResult[]>;
        auditIndex: () => Promise<KnowledgeIndexAudit>;
        repairIndex: () => Promise<KnowledgeIndexRepairResult>;
        seedDemo: () => Promise<{ knowledgeBase: KnowledgeBase; documents: KnowledgeDocument[] }>;
      };
      reportTemplates: {
        getOverview: () => Promise<ReportTemplateOverview>;
        list: () => Promise<ReportTemplate[]>;
        seedBuiltins: () => Promise<ReportTemplate[]>;
        importTemplate: (input: ReportTemplateImportInput) => Promise<ReportTemplate>;
        generate: (input: ReportGenerationInput) => Promise<ReportGenerationResult>;
      };
      alerts: {
        listEvents: () => Promise<AlertEvent[]>;
        listRules: () => Promise<AlertRule[]>;
        saveRule: (
          input: Omit<AlertRule, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
        ) => Promise<AlertRule>;
        ingest: (input: AlertIngestInput) => Promise<AlertEvent>;
        seedDemo: () => Promise<{ rules: AlertRule[]; events: AlertEvent[] }>;
      };
    };
  }
}
