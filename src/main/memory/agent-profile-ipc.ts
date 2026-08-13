import type {
  AgentAdaptiveDraft,
  AgentAdaptiveDraftCreateInput,
  AgentBindingInput,
  AgentProfile,
  AgentProfileCreateInput,
  AgentProfileVersion,
  AgentProtectedLayerUpdateInput,
  AgentRuntimeResolutionInput,
} from '../../shared/memory-contracts';

export interface AgentProfileServiceApi {
  createAgentProfile(input: AgentProfileCreateInput): AgentProfile;
  getAgentProfile(id: string): AgentProfile | null;
  listAgentProfiles(includeArchived?: boolean): AgentProfile[];
  updateAgentProtectedLayer(
    id: string,
    input: AgentProtectedLayerUpdateInput,
    actor: string
  ): AgentProfile;
  updateAgentProfileMetadata(
    id: string,
    input: {
      name?: string;
      description?: string;
      scope?: AgentProfile['scope'];
      workspaceKey?: string | null;
      isDefault?: boolean;
      status?: AgentProfile['status'];
      reason?: string;
    },
    actor: string
  ): AgentProfile;
  createAgentAdaptiveDraft(id: string, input: AgentAdaptiveDraftCreateInput): AgentAdaptiveDraft;
  listAgentAdaptiveDrafts(id?: string, status?: AgentAdaptiveDraft['status']): AgentAdaptiveDraft[];
  publishAgentAdaptiveDraft(id: string, actor: string): AgentProfile;
  rejectAgentAdaptiveDraft(id: string, actor: string): AgentAdaptiveDraft;
  setAgentBindings(id: string, bindings: AgentBindingInput[], actor: string): AgentProfile;
  listAgentProfileVersions(id: string): AgentProfileVersion[];
  rollbackAgentProfile(id: string, version: number, actor: string): AgentProfile;
  buildRuntimeAgentMd(input: AgentRuntimeResolutionInput): string;
}

type GetMemoryService = () => AgentProfileServiceApi | null;
type IpcEvent = unknown;

function requireService(getService: GetMemoryService): AgentProfileServiceApi {
  const service = getService();
  if (!service) throw new Error('Memory service not initialized');
  return service;
}

export function createAgentProfileIpcHandlers(getService: GetMemoryService) {
  return {
    list: (_event: IpcEvent, includeArchived?: boolean) =>
      requireService(getService).listAgentProfiles(includeArchived),
    get: (_event: IpcEvent, id: string) => requireService(getService).getAgentProfile(id),
    create: (_event: IpcEvent, input: AgentProfileCreateInput) =>
      requireService(getService).createAgentProfile({ ...input, actor: 'user' }),
    updateProtected: (_event: IpcEvent, id: string, input: AgentProtectedLayerUpdateInput) =>
      requireService(getService).updateAgentProtectedLayer(id, input, 'user'),
    updateMetadata: (
      _event: IpcEvent,
      id: string,
      input: Parameters<AgentProfileServiceApi['updateAgentProfileMetadata']>[1]
    ) => requireService(getService).updateAgentProfileMetadata(id, input, 'user'),
    createDraft: (_event: IpcEvent, id: string, input: AgentAdaptiveDraftCreateInput) =>
      requireService(getService).createAgentAdaptiveDraft(id, { ...input, actor: 'user' }),
    listDrafts: (_event: IpcEvent, id?: string, status?: AgentAdaptiveDraft['status']) =>
      requireService(getService).listAgentAdaptiveDrafts(id, status),
    publishDraft: (_event: IpcEvent, id: string) =>
      requireService(getService).publishAgentAdaptiveDraft(id, 'user'),
    rejectDraft: (_event: IpcEvent, id: string) =>
      requireService(getService).rejectAgentAdaptiveDraft(id, 'user'),
    setBindings: (_event: IpcEvent, id: string, bindings: AgentBindingInput[]) =>
      requireService(getService).setAgentBindings(id, bindings, 'user'),
    versions: (_event: IpcEvent, id: string) =>
      requireService(getService).listAgentProfileVersions(id),
    rollback: (_event: IpcEvent, id: string, version: number) =>
      requireService(getService).rollbackAgentProfile(id, version, 'user'),
    preview: (_event: IpcEvent, input: AgentRuntimeResolutionInput) =>
      requireService(getService).buildRuntimeAgentMd(input),
  };
}

interface IpcMainLike {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  handle(channel: string, handler: (...args: any[]) => unknown): void;
}

export function registerAgentProfileIpc(ipcMain: IpcMainLike, getService: GetMemoryService): void {
  const handlers = createAgentProfileIpcHandlers(getService);
  ipcMain.handle('memory.agents.list', handlers.list);
  ipcMain.handle('memory.agents.get', handlers.get);
  ipcMain.handle('memory.agents.create', handlers.create);
  ipcMain.handle('memory.agents.protected', handlers.updateProtected);
  ipcMain.handle('memory.agents.metadata', handlers.updateMetadata);
  ipcMain.handle('memory.agents.drafts.create', handlers.createDraft);
  ipcMain.handle('memory.agents.drafts.list', handlers.listDrafts);
  ipcMain.handle('memory.agents.drafts.publish', handlers.publishDraft);
  ipcMain.handle('memory.agents.drafts.reject', handlers.rejectDraft);
  ipcMain.handle('memory.agents.bindings', handlers.setBindings);
  ipcMain.handle('memory.agents.versions', handlers.versions);
  ipcMain.handle('memory.agents.rollback', handlers.rollback);
  ipcMain.handle('memory.agents.preview', handlers.preview);
}
