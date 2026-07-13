import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let testRoot = '';

vi.mock('electron', () => ({
  app: {
    getAppPath: () => testRoot,
    getVersion: () => '0.0.0-test',
    getPath: (name: string) => {
      if (name === 'userData') return path.join(testRoot, 'userData');
      if (name === 'home') return path.join(testRoot, 'home');
      return testRoot;
    },
  },
}));

vi.mock('../src/main/utils/logger', () => ({ log: vi.fn(), logWarn: vi.fn(), logError: vi.fn() }));

import { SkillsManager } from '../src/main/skills/skills-manager';
import type { DatabaseInstance } from '../src/main/db/database';

function createDbMock(): DatabaseInstance {
  const statement = { run: vi.fn() };
  return {
    raw: {} as never,
    sessions: {} as never,
    messages: {} as never,
    traceSteps: {} as never,
    scheduledTasks: {} as never,
    prepare: vi.fn(() => statement as never),
    exec: vi.fn(),
    pragma: vi.fn(),
    close: vi.fn(),
  };
}

describe('SkillsManager resource access', () => {
  beforeEach(() => {
    testRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuma-skill-resource-'));
    const skillRoot = path.join(testRoot, 'userData', 'claude', 'skills', 'resource-skill');
    fs.mkdirSync(path.join(skillRoot, 'schemas'), { recursive: true });
    fs.mkdirSync(path.join(skillRoot, 'examples'), { recursive: true });
    fs.writeFileSync(
      path.join(skillRoot, 'SKILL.md'),
      '---\nname: resource-skill\ndescription: Resource test skill.\n---\n',
      'utf8'
    );
    fs.writeFileSync(
      path.join(skillRoot, 'schemas', 'output.schema.json'),
      '{"type":"object"}',
      'utf8'
    );
    fs.writeFileSync(
      path.join(skillRoot, 'examples', 'preview.png'),
      Buffer.from([0x89, 0x50, 0x4e, 0x47])
    );
  });

  afterEach(() => fs.rmSync(testRoot, { recursive: true, force: true }));

  it('returns text content and binary metadata from the canonical skill root', async () => {
    const manager = new SkillsManager(createDbMock());
    await manager.listSkills();

    const schema = await manager.readSkillResource(
      'global-resource-skill',
      'schemas/output.schema.json'
    );
    const image = await manager.readSkillResource('global-resource-skill', 'examples/preview.png');

    expect(schema).toMatchObject({ kind: 'schema', editable: true, content: '{"type":"object"}' });
    expect(image).toMatchObject({ kind: 'binary', editable: false, size: 4 });
    expect(image.content).toBeUndefined();
  });

  it('rejects traversal and absolute paths', async () => {
    const manager = new SkillsManager(createDbMock());
    await manager.listSkills();

    await expect(
      manager.readSkillResource('global-resource-skill', '../secret.txt')
    ).rejects.toThrow('outside the skill directory');
    await expect(
      manager.readSkillResource('global-resource-skill', path.join(testRoot, 'secret.txt'))
    ).rejects.toThrow('outside the skill directory');
  });
});
