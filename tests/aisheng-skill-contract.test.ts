import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { inspectSkillDirectory } from '../src/main/skills/skill-inspector';
import {
  loadSkillArtifactContract,
  validateArtifacts,
} from '../src/main/workflow/artifact-validation';

const skillRoot = path.resolve(process.cwd(), '.claude/skills/aisheng-operational-plan-json');

describe('Aisheng operational plan skill', () => {
  it('is runtime-ready with a customer-facing Chinese name and aliases', () => {
    const skill = inspectSkillDirectory(skillRoot, 'bundled');
    expect(skill.runtimeStatus).toBe('ready');
    expect(skill.runtimeName).toBe('aisheng-operational-plan-json');
    expect(skill.displayName).toBe('西安爱生作战计划 JSON 生成');
    expect(skill.aliases).toContain('智能决策');
    expect(skill.resources.some((resource) => resource.kind === 'schema')).toBe(true);
  });

  it('binds the required output file to the complete schema graph', async () => {
    const contract = loadSkillArtifactContract(skillRoot);
    expect(contract?.outputs[0]).toMatchObject({
      pattern: 'aisheng-operational-output.json',
      schema: 'schemas/aisheng-operational-output.schema.json',
      required: true,
    });

    const workspacePath = fs.mkdtempSync(path.join(os.tmpdir(), 'aisheng-contract-'));
    fs.copyFileSync(
      path.join(skillRoot, 'examples/sample-output.json'),
      path.join(workspacePath, 'aisheng-operational-output.json')
    );
    const report = await validateArtifacts({ workspacePath, skillRoot, contract: contract! });
    expect(report.passed).toBe(true);
    expect(report.matchedFiles).toEqual(['aisheng-operational-output.json']);
  });

  it('requires evidence retrieval and an exact saved artifact instead of chat-only JSON', () => {
    const instructions = fs.readFileSync(path.join(skillRoot, 'SKILL.md'), 'utf8');
    expect(instructions).toContain('enterprise_knowledge_search');
    expect(instructions).toContain('aisheng-operational-output.json');
    expect(instructions).toContain('不得把推断写成输入事实');
  });
});
