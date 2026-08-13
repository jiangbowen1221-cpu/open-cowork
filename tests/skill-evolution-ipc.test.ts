import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SkillEvolutionStore } from '../src/main/memory/skill-evolution-store';
import {
  DirectorySkillSnapshotAdapter,
  SkillEvolutionService,
} from '../src/main/memory/skill-evolution-service';
import {
  createSkillEvolutionIpcHandlers,
  registerSkillEvolutionIpc,
  type SkillEvolutionServiceApi,
} from '../src/main/memory/skill-evolution-ipc';

describe('Skill evolution IPC boundary', () => {
  let database: Database.Database;
  let root: string;
  let service: SkillEvolutionServiceApi;

  beforeEach(() => {
    database = new Database(':memory:');
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-ipc-'));
    fs.writeFileSync(
      path.join(root, 'SKILL.md'),
      '---\nname: delivery\ndescription: Safe delivery\n---\n\nVersion one.',
      'utf8'
    );
    const evolution = new SkillEvolutionService(
      new SkillEvolutionStore(database),
      new DirectorySkillSnapshotAdapter(() => root)
    );
    service = evolution;
  });

  afterEach(() => {
    database.close();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('forces the user actor and exposes candidate evaluation', async () => {
    const handlers = createSkillEvolutionIpcHandlers(() => service);
    const candidate = await handlers.createCandidate(null, {
      skillId: 'global-delivery',
      title: 'Delivery v2',
      proposedSkillMd: '---\nname: delivery\ndescription: Safe delivery\n---\n\nVersion two.',
      actor: 'auto-dream',
    });
    expect(candidate.createdBy).toBe('user');

    const evaluation = await handlers.evaluate(null, candidate.id, [
      { id: 'contains-v2', title: 'Contains version', expected: 'Version two' },
    ]);
    expect(evaluation.passed).toBe(true);
    expect(handlers.getCandidate(null, candidate.id)?.status).toBe('ready_for_canary');
  });

  it('registers the complete evolution channel set and fails closed', () => {
    const registered = new Map<string, (...args: unknown[]) => unknown>();
    registerSkillEvolutionIpc(
      { handle: (channel, handler) => registered.set(channel, handler) },
      () => null
    );

    expect([...registered.keys()].sort()).toEqual([
      'memory.skills.canary.assign',
      'memory.skills.canary.complete',
      'memory.skills.canary.metrics',
      'memory.skills.canary.outcome',
      'memory.skills.canary.start',
      'memory.skills.candidates.create',
      'memory.skills.candidates.evaluate',
      'memory.skills.candidates.get',
      'memory.skills.candidates.list',
      'memory.skills.candidates.promote',
      'memory.skills.evaluations.list',
      'memory.skills.observations.list',
      'memory.skills.observations.record',
      'memory.skills.versions.list',
      'memory.skills.versions.rollback',
    ]);
    expect(() => registered.get('memory.skills.candidates.list')?.(null)).toThrow(
      'Skill evolution service not initialized'
    );
  });
});
