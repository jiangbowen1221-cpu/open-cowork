import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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
    raw: {},
    sessions: {},
    messages: {},
    traceSteps: {},
    scheduledTasks: {},
    prepare: vi.fn(() => statement),
    exec: vi.fn(),
    pragma: vi.fn(),
    close: vi.fn(),
  } as unknown as DatabaseInstance;
}

describe('SkillsManager customer-facing skill install flow', () => {
  beforeEach(() => {
    testRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuma-agent-customer-skill-test-'));
    fs.mkdirSync(path.join(testRoot, 'userData'), { recursive: true });
    fs.mkdirSync(path.join(testRoot, 'home'), { recursive: true });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (testRoot && fs.existsSync(testRoot)) {
      fs.rmSync(testRoot, { recursive: true, force: true });
    }
  });

  it('creates a visible custom skill from SOP text', async () => {
    const manager = new SkillsManager(createDbMock());

    const result = await manager.createSkillFromText({
      name: 'ops-daily-check',
      description: 'Daily operations data completeness check',
      category: '运维巡检',
      sourceText:
        '1. Check every required data source. 2. Compare missing fields. 3. Summarize risks and next actions.',
    });

    expect(result.installedSkills.map((skill) => skill.name)).toEqual(['ops-daily-check']);
    expect(result.installedSkills[0].category).toBe('运维巡检');

    const skills = await manager.listSkills({ type: 'custom' });
    const installed = skills.find((skill) => skill.id === 'global-ops-daily-check');
    expect(installed).toBeTruthy();
    expect(installed?.category).toBe('运维巡检');
    expect(
      fs.readFileSync(
        path.join(testRoot, 'userData', 'claude', 'skills', 'ops-daily-check', 'SKILL.md'),
        'utf8'
      )
    ).toContain('Daily operations data completeness check');
    expect(
      fs.readFileSync(
        path.join(testRoot, 'userData', 'claude', 'skills', 'ops-daily-check', 'SKILL.md'),
        'utf8'
      )
    ).toContain('category: "运维巡检"');
  });

  it('creates a visible skill from a normal web page URL', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        text: async () =>
          '<html><head><title>Weekly Ops SOP</title></head><body><h1>Weekly report</h1><p>Collect alerts, incidents, risks, trends, and actions.</p></body></html>',
      }))
    );
    const manager = new SkillsManager(createDbMock());

    const result = await manager.installSkillFromUrl({
      url: 'https://example.com/weekly-sop',
      category: '报告类',
    });

    expect(result.sourceType).toBe('web');
    expect(result.installedSkills[0].name).toBe('weekly-ops-sop');
    expect(result.installedSkills[0].displayName).toBe('Weekly Ops SOP');
    expect(result.installedSkills[0].category).toBe('报告类');

    const skills = await manager.listSkills({ type: 'custom' });
    const installed = skills.find((skill) => skill.name === 'weekly-ops-sop');
    expect(installed).toBeTruthy();
    expect(installed?.category).toBe('报告类');
  });

  it('installs a raw SKILL.md URL into the managed skill list', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        text: async () =>
          '---\nname: incident-briefing\ndescription: Create incident briefing notes\n---\n\nUse incident evidence to write a briefing.',
      }))
    );
    const manager = new SkillsManager(createDbMock());

    const result = await manager.installSkillFromUrl({
      url: 'https://example.com/incident-briefing/SKILL.md',
      category: '应急处置',
    });

    expect(result.sourceType).toBe('raw');
    expect(result.installedSkills[0].name).toBe('incident-briefing');
    expect(result.installedSkills[0].category).toBe('应急处置');

    const skills = await manager.listSkills({ type: 'custom' });
    const installed = skills.find((skill) => skill.id === 'global-incident-briefing');
    expect(installed).toBeTruthy();
    expect(installed?.category).toBe('应急处置');
  });
});
