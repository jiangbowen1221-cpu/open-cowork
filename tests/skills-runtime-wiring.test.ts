import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const mainSource = fs.readFileSync(path.resolve('src/main/index.ts'), 'utf8');
const sessionSource = fs.readFileSync(path.resolve('src/main/session/session-manager.ts'), 'utf8');
const harnessSource = fs.readFileSync(
  path.resolve('src/main/harness/harness-agent-engine.ts'),
  'utf8'
);

describe('skills runtime wiring', () => {
  it('creates the skill registry before runtime extensions and registers skill tools', () => {
    expect(mainSource).toContain("from './skills/skills-runtime-extension'");
    expect(mainSource).toContain(
      'new SkillsRuntimeExtension(skillsManager, skillEvolutionService)'
    );
    expect(mainSource.indexOf('skillsManager = new SkillsManager')).toBeLessThan(
      mainSource.indexOf('const extensionManager = new AgentRuntimeExtensionManager')
    );
  });

  it('passes the same SkillsManager instance to Harness runtime extensions', () => {
    expect(sessionSource).toContain(
      "import type { SkillsManager } from '../skills/skills-manager'"
    );
    expect(sessionSource).toContain('private skillsManager?: SkillsManager');
    expect(sessionSource).toContain('this.skillsManager = skillsManager');
    expect(mainSource).toContain(
      'new SkillsRuntimeExtension(skillsManager, skillEvolutionService)'
    );
    expect(sessionSource).toContain('extensionManager: this.extensionManager');
    expect(harnessSource).toContain('customTools: extensionResult.customTools');
  });
});
