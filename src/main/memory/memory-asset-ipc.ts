import type {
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
} from '../../shared/memory-contracts';
import type {
  MemoryGraphHealth,
  MemoryGraphHit,
  MemoryGraphQuery,
} from './providers/memory-graph-provider';

export interface MemoryAssetServiceApi {
  getAssetOverview(): MemoryAssetOverview;
  listAssets(query?: MemoryAssetQuery): MemoryAsset[];
  getAsset(id: string): MemoryAsset | null;
  createAsset(input: MemoryAssetCreateInput): MemoryAsset;
  updateAsset(id: string, input: MemoryAssetUpdateInput): MemoryAsset;
  setAssetLocked(id: string, locked: boolean, actor?: string): MemoryAsset;
  forgetAsset(id: string, actor?: string, reason?: string): MemoryAsset;
  restoreAsset(id: string, actor?: string): MemoryAsset;
  purgeAsset(id: string, confirmation: string, actor?: string, reason?: string): MemoryPurgeResult;
  listAssetVersions(id: string): MemoryAssetVersion[];
  rollbackAsset(id: string, version: number, actor?: string): MemoryAsset;
  listAssetAudit(id?: string, limit?: number): MemoryAuditEvent[];
  runDream(input: MemoryDreamRunInput): Promise<MemoryDreamRun>;
  listDreamRuns(limit?: number): MemoryDreamRun[];
  listDreamCandidates(query?: MemoryDreamCandidateQuery): MemoryDreamCandidate[];
  reviewDreamCandidate(
    id: string,
    input: MemoryDreamReviewInput
  ): Promise<MemoryDreamCandidate> | MemoryDreamCandidate;
  listAssetGrants(id: string): MemoryGrant[];
  setAssetGrant(
    id: string,
    input: {
      subjectType: MemoryGrantSubjectType;
      subjectId: string;
      permissions: MemoryGrantPermission[];
    }
  ): MemoryGrant;
  deleteAssetGrant(id: string, grantId: string): boolean;
  syncMemory(): Promise<MemorySyncRun>;
  exportMemoryBundle(): MemoryPortableBundle;
  importMemoryBundle(bundle: unknown): MemoryPortableImportResult;
  listMemorySyncRuns(limit?: number): MemorySyncRun[];
  listMemorySyncConflicts(status?: MemorySyncConflict['status']): MemorySyncConflict[];
  resolveMemorySyncConflict(
    id: string,
    decision: 'local' | 'remote'
  ): { asset: MemoryAsset; conflict: MemorySyncConflict };
  getMemoryGraphHealth(): Promise<MemoryGraphHealth>;
  queryMemoryGraph(input: MemoryGraphQuery): Promise<MemoryGraphHit[]>;
}

type GetMemoryService = () => MemoryAssetServiceApi | null;
type IpcEvent = unknown;

function requireService(getService: GetMemoryService): MemoryAssetServiceApi {
  const service = getService();
  if (!service) throw new Error('Memory service not initialized');
  return service;
}

export function createMemoryAssetIpcHandlers(getService: GetMemoryService) {
  return {
    overview: (_event: IpcEvent) => requireService(getService).getAssetOverview(),
    list: (_event: IpcEvent, query?: MemoryAssetQuery) =>
      requireService(getService).listAssets(query || {}),
    get: (_event: IpcEvent, id: string) => requireService(getService).getAsset(id),
    create: (_event: IpcEvent, input: MemoryAssetCreateInput) =>
      requireService(getService).createAsset({ ...input, actor: 'user' }),
    update: (_event: IpcEvent, id: string, input: MemoryAssetUpdateInput) =>
      requireService(getService).updateAsset(id, { ...input, actor: 'user' }),
    setLocked: (_event: IpcEvent, id: string, locked: boolean) =>
      requireService(getService).setAssetLocked(id, locked, 'user'),
    forget: (_event: IpcEvent, id: string, reason?: string) =>
      requireService(getService).forgetAsset(id, 'user', reason),
    restore: (_event: IpcEvent, id: string) => requireService(getService).restoreAsset(id, 'user'),
    purge: (_event: IpcEvent, id: string, confirmation: string, reason?: string) =>
      requireService(getService).purgeAsset(id, confirmation, 'user', reason),
    versions: (_event: IpcEvent, id: string) => requireService(getService).listAssetVersions(id),
    rollback: (_event: IpcEvent, id: string, version: number) =>
      requireService(getService).rollbackAsset(id, version, 'user'),
    audit: (_event: IpcEvent, id?: string, limit?: number) =>
      requireService(getService).listAssetAudit(id, limit),
    runDream: (_event: IpcEvent, input: MemoryDreamRunInput) =>
      requireService(getService).runDream(input),
    listDreamRuns: (_event: IpcEvent, limit?: number) =>
      requireService(getService).listDreamRuns(limit),
    listDreamCandidates: (_event: IpcEvent, query?: MemoryDreamCandidateQuery) =>
      requireService(getService).listDreamCandidates(query || {}),
    reviewDreamCandidate: (
      _event: IpcEvent,
      id: string,
      input: Omit<MemoryDreamReviewInput, 'actor'>
    ) => requireService(getService).reviewDreamCandidate(id, { ...input, actor: 'user' }),
    listGrants: (_event: IpcEvent, id: string) => requireService(getService).listAssetGrants(id),
    setGrant: (
      _event: IpcEvent,
      id: string,
      input: {
        subjectType: MemoryGrantSubjectType;
        subjectId: string;
        permissions: MemoryGrantPermission[];
      }
    ) => requireService(getService).setAssetGrant(id, input),
    deleteGrant: (_event: IpcEvent, id: string, grantId: string) =>
      requireService(getService).deleteAssetGrant(id, grantId),
    sync: (_event: IpcEvent) => requireService(getService).syncMemory(),
    exportBundle: (_event: IpcEvent) => requireService(getService).exportMemoryBundle(),
    importBundle: (_event: IpcEvent, bundle: unknown) =>
      requireService(getService).importMemoryBundle(bundle),
    syncRuns: (_event: IpcEvent, limit?: number) =>
      requireService(getService).listMemorySyncRuns(limit),
    syncConflicts: (_event: IpcEvent, status?: MemorySyncConflict['status']) =>
      requireService(getService).listMemorySyncConflicts(status),
    resolveSyncConflict: (_event: IpcEvent, id: string, decision: 'local' | 'remote') =>
      requireService(getService).resolveMemorySyncConflict(id, decision),
    graphHealth: (_event: IpcEvent) => requireService(getService).getMemoryGraphHealth(),
    graphQuery: (_event: IpcEvent, input: MemoryGraphQuery) =>
      requireService(getService).queryMemoryGraph(input),
  };
}

interface IpcMainLike {
  // Electron's public IpcMain.handle contract uses variadic any arguments.
  // Mirroring it here lets concrete, validated handlers retain their exact parameter types.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  handle(channel: string, handler: (...args: any[]) => unknown): void;
}

export function registerMemoryAssetIpc(ipcMain: IpcMainLike, getService: GetMemoryService): void {
  const handlers = createMemoryAssetIpcHandlers(getService);
  ipcMain.handle('memory.assets.overview', handlers.overview);
  ipcMain.handle('memory.assets.list', handlers.list);
  ipcMain.handle('memory.assets.get', handlers.get);
  ipcMain.handle('memory.assets.create', handlers.create);
  ipcMain.handle('memory.assets.update', handlers.update);
  ipcMain.handle('memory.assets.setLocked', handlers.setLocked);
  ipcMain.handle('memory.assets.forget', handlers.forget);
  ipcMain.handle('memory.assets.restore', handlers.restore);
  ipcMain.handle('memory.assets.purge', handlers.purge);
  ipcMain.handle('memory.assets.versions', handlers.versions);
  ipcMain.handle('memory.assets.rollback', handlers.rollback);
  ipcMain.handle('memory.assets.audit', handlers.audit);
  ipcMain.handle('memory.dream.run', handlers.runDream);
  ipcMain.handle('memory.dream.runs', handlers.listDreamRuns);
  ipcMain.handle('memory.dream.candidates', handlers.listDreamCandidates);
  ipcMain.handle('memory.dream.review', handlers.reviewDreamCandidate);
  ipcMain.handle('memory.assets.grants.list', handlers.listGrants);
  ipcMain.handle('memory.assets.grants.set', handlers.setGrant);
  ipcMain.handle('memory.assets.grants.delete', handlers.deleteGrant);
  ipcMain.handle('memory.sync.run', handlers.sync);
  ipcMain.handle('memory.sync.export', handlers.exportBundle);
  ipcMain.handle('memory.sync.import', handlers.importBundle);
  ipcMain.handle('memory.sync.runs', handlers.syncRuns);
  ipcMain.handle('memory.sync.conflicts', handlers.syncConflicts);
  ipcMain.handle('memory.sync.conflicts.resolve', handlers.resolveSyncConflict);
  ipcMain.handle('memory.graph.health', handlers.graphHealth);
  ipcMain.handle('memory.graph.query', handlers.graphQuery);
}
