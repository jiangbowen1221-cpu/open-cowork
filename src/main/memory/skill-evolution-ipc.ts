import type {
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
} from '../../shared/memory-contracts';

export interface SkillEvolutionServiceApi {
  recordObservation(input: SkillObservationCreateInput): SkillObservation;
  listObservations(skillId?: string, limit?: number): SkillObservation[];
  createCandidate(input: SkillCandidateCreateInput): Promise<SkillCandidate>;
  getCandidate(id: string): SkillCandidate | null;
  listCandidates(statuses?: SkillCandidateStatus[], limit?: number): SkillCandidate[];
  evaluateCandidate(
    id: string,
    fixtures: SkillFixtureDefinition[],
    actor: string
  ): Promise<SkillEvaluation>;
  listEvaluations(candidateId: string): SkillEvaluation[];
  startCanary(id: string, percent: number, actor: string): SkillCandidate;
  assignCanary(id: string, sessionId: string): SkillCanaryCohort;
  recordCanaryOutcome(id: string, input: SkillCanaryOutcomeInput): SkillCanaryOutcome;
  getCanaryMetrics(id: string): SkillCanaryMetrics;
  completeCanary(
    id: string,
    options: { minCandidateSamples?: number; minimumSuccessRate?: number },
    actor: string
  ): SkillCandidate;
  promoteCandidate(id: string, actor: string): Promise<SkillCandidate>;
  listVersions(skillId: string): SkillVersion[];
  rollbackSkill(skillId: string, version: number, actor: string): Promise<SkillVersion>;
}

type GetService = () => SkillEvolutionServiceApi | null;
type IpcEvent = unknown;

function requireService(getService: GetService): SkillEvolutionServiceApi {
  const service = getService();
  if (!service) throw new Error('Skill evolution service not initialized');
  return service;
}

export function createSkillEvolutionIpcHandlers(getService: GetService) {
  return {
    recordObservation: (_event: IpcEvent, input: SkillObservationCreateInput) =>
      requireService(getService).recordObservation(input),
    listObservations: (_event: IpcEvent, skillId?: string, limit?: number) =>
      requireService(getService).listObservations(skillId, limit),
    createCandidate: (_event: IpcEvent, input: SkillCandidateCreateInput) =>
      requireService(getService).createCandidate({ ...input, actor: 'user' }),
    getCandidate: (_event: IpcEvent, id: string) => requireService(getService).getCandidate(id),
    listCandidates: (_event: IpcEvent, statuses?: SkillCandidateStatus[], limit?: number) =>
      requireService(getService).listCandidates(statuses, limit),
    evaluate: (_event: IpcEvent, id: string, fixtures: SkillFixtureDefinition[]) =>
      requireService(getService).evaluateCandidate(id, fixtures, 'user'),
    listEvaluations: (_event: IpcEvent, id: string) =>
      requireService(getService).listEvaluations(id),
    startCanary: (_event: IpcEvent, id: string, percent: number) =>
      requireService(getService).startCanary(id, percent, 'user'),
    assignCanary: (_event: IpcEvent, id: string, sessionId: string) =>
      requireService(getService).assignCanary(id, sessionId),
    recordOutcome: (_event: IpcEvent, id: string, input: SkillCanaryOutcomeInput) =>
      requireService(getService).recordCanaryOutcome(id, input),
    metrics: (_event: IpcEvent, id: string) => requireService(getService).getCanaryMetrics(id),
    completeCanary: (
      _event: IpcEvent,
      id: string,
      options: { minCandidateSamples?: number; minimumSuccessRate?: number }
    ) => requireService(getService).completeCanary(id, options, 'user'),
    promote: (_event: IpcEvent, id: string) =>
      requireService(getService).promoteCandidate(id, 'user'),
    listVersions: (_event: IpcEvent, skillId: string) =>
      requireService(getService).listVersions(skillId),
    rollback: (_event: IpcEvent, skillId: string, version: number) =>
      requireService(getService).rollbackSkill(skillId, version, 'user'),
  };
}

interface IpcMainLike {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  handle(channel: string, handler: (...args: any[]) => unknown): void;
}

export function registerSkillEvolutionIpc(ipcMain: IpcMainLike, getService: GetService): void {
  const handlers = createSkillEvolutionIpcHandlers(getService);
  ipcMain.handle('memory.skills.observations.record', handlers.recordObservation);
  ipcMain.handle('memory.skills.observations.list', handlers.listObservations);
  ipcMain.handle('memory.skills.candidates.create', handlers.createCandidate);
  ipcMain.handle('memory.skills.candidates.get', handlers.getCandidate);
  ipcMain.handle('memory.skills.candidates.list', handlers.listCandidates);
  ipcMain.handle('memory.skills.candidates.evaluate', handlers.evaluate);
  ipcMain.handle('memory.skills.evaluations.list', handlers.listEvaluations);
  ipcMain.handle('memory.skills.canary.start', handlers.startCanary);
  ipcMain.handle('memory.skills.canary.assign', handlers.assignCanary);
  ipcMain.handle('memory.skills.canary.outcome', handlers.recordOutcome);
  ipcMain.handle('memory.skills.canary.metrics', handlers.metrics);
  ipcMain.handle('memory.skills.canary.complete', handlers.completeCanary);
  ipcMain.handle('memory.skills.candidates.promote', handlers.promote);
  ipcMain.handle('memory.skills.versions.list', handlers.listVersions);
  ipcMain.handle('memory.skills.versions.rollback', handlers.rollback);
}
