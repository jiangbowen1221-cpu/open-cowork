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

vi.mock('../src/main/utils/logger', () => ({
  log: vi.fn(),
  logWarn: vi.fn(),
  logError: vi.fn(),
}));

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

function writeSkill(parent: string, folder: string, runtimeName: string): string {
  const root = path.join(parent, folder);
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(
    path.join(root, 'SKILL.md'),
    `---\nname: ${runtimeName}\ndescription: ${runtimeName} description\n---\n`,
    'utf8'
  );
  return root;
}

describe('SkillsManager runtime registry parity', () => {
  beforeEach(() => {
    testRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuma-skills-runtime-registry-'));
    fs.mkdirSync(path.join(testRoot, 'userData'), { recursive: true });
    fs.mkdirSync(path.join(testRoot, 'home'), { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(testRoot, { recursive: true, force: true });
  });

  it('lists malformed skills for diagnosis but exposes only ready roots to Pi', async () => {
    const globalRoot = path.join(testRoot, 'userData', 'claude', 'skills');
    const readyRoot = writeSkill(globalRoot, 'ready-skill', 'ready-skill');
    writeSkill(globalRoot, 'broken-skill', '中文错误调用名');
    const manager = new SkillsManager(createDbMock());

    const listed = await manager.listSkills();
    const ready = listed.find((skill) => skill.name === 'ready-skill');
    const broken = listed.find((skill) => skill.displayName === '中文错误调用名');

    expect(ready).toMatchObject({ runtimeStatus: 'ready', rootPath: readyRoot });
    expect(broken).toMatchObject({ runtimeStatus: 'invalid' });
    expect(broken?.validation?.errors).toContain(
      'name must use lowercase letters, numbers, and hyphens'
    );
    expect(manager.getSkillPaths()).toContain(readyRoot);
    expect(manager.getSkillPaths()).not.toContain(broken?.rootPath);
  });

  it('creates a Chinese-named SOP with a safe runtime id and preserves the display name', async () => {
    const manager = new SkillsManager(createDbMock());

    const result = await manager.createSkillFromText({
      name: '每日数据完备性检查',
      category: '运维管理',
      sourceText: '每天检查监控数据、告警数据和工单数据是否齐全，并输出缺失项和责任人。',
    });
    const skill = result.installedSkills[0];

    expect(skill.name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(skill.displayName).toBe('每日数据完备性检查');
    expect(skill.runtimeStatus).toBe('ready');
    expect(path.basename(skill.rootPath || '')).toBe(skill.name);
    expect(
      (await manager.listSkills()).some((item) => item.displayName === '每日数据完备性检查')
    ).toBe(true);
  });

  it('normalizes a downloaded legacy skill without modifying its source folder', async () => {
    const sourceParent = path.join(testRoot, 'downloaded');
    const sourceRoot = writeSkill(sourceParent, 'legacy-report', 'management-report-generator');
    fs.writeFileSync(
      path.join(sourceRoot, 'SKILL.md'),
      '---\nname: Management Report Generator\ndescription: Generate management reports.\n---\n',
      'utf8'
    );
    fs.writeFileSync(path.join(sourceRoot, 'rules.txt'), 'Keep evidence and citations.', 'utf8');
    const original = fs.readFileSync(path.join(sourceRoot, 'SKILL.md'), 'utf8');
    const manager = new SkillsManager(createDbMock());

    const installed = await manager.installSkill(sourceRoot);

    expect(installed.name).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(installed.displayName).toBe('Management Report Generator');
    expect(installed.runtimeStatus).toBe('ready');
    expect(fs.existsSync(path.join(installed.rootPath || '', 'rules.txt'))).toBe(true);
    expect(fs.readFileSync(path.join(sourceRoot, 'SKILL.md'), 'utf8')).toBe(original);
  });
});
