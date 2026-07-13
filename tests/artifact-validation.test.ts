import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  loadSkillArtifactContract,
  validateArtifacts,
} from '../src/main/workflow/artifact-validation';
import type { SkillArtifactContract } from '../src/renderer/types';

describe('structured artifact validation', () => {
  const roots: string[] = [];

  afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
  });

  it('validates the Aisheng sample through its four-schema reference graph', async () => {
    const workspacePath = fs.mkdtempSync(path.join(os.tmpdir(), 'artifact-aisheng-'));
    roots.push(workspacePath);
    const skillRoot = path.resolve('.claude/skills/aisheng-operational-plan-json');
    fs.copyFileSync(
      path.join(skillRoot, 'examples', 'sample-output.json'),
      path.join(workspacePath, 'aisheng-output.json')
    );
    const contract: SkillArtifactContract = {
      version: 1,
      maxRepairAttempts: 2,
      outputs: [
        {
          pattern: 'aisheng-output.json',
          schema: 'schemas/aisheng-operational-output.schema.json',
          required: true,
        },
      ],
    };

    const report = await validateArtifacts({ workspacePath, skillRoot, contract });

    expect(report.passed).toBe(true);
    expect(report.matchedFiles).toHaveLength(1);
    expect(report.schemaResults[0]).toMatchObject({ valid: true });
  });

  it('reports concise nested schema errors', async () => {
    const workspacePath = fs.mkdtempSync(path.join(os.tmpdir(), 'artifact-invalid-'));
    roots.push(workspacePath);
    const skillRoot = path.join(workspacePath, 'skill');
    fs.mkdirSync(path.join(skillRoot, 'schemas'), { recursive: true });
    fs.writeFileSync(
      path.join(skillRoot, 'schemas', 'output.schema.json'),
      JSON.stringify({
        $id: 'output.schema.json',
        type: 'object',
        required: ['plan'],
        properties: {
          plan: {
            type: 'object',
            required: ['name'],
            properties: { name: { type: 'string', minLength: 3 } },
            additionalProperties: false,
          },
        },
        additionalProperties: false,
      })
    );
    fs.writeFileSync(path.join(workspacePath, 'result.json'), '{"plan":{"name":"x"}}');

    const report = await validateArtifacts({
      workspacePath,
      skillRoot,
      contract: {
        version: 1,
        outputs: [{ pattern: 'result.json', schema: 'schemas/output.schema.json', required: true }],
      },
    });

    expect(report.passed).toBe(false);
    expect(report.errors.join(' ')).toContain('/plan/name');
    expect(report.errors.join(' ')).toContain('3');
  });

  it('rejects artifact and schema paths that escape their roots', async () => {
    const workspacePath = fs.mkdtempSync(path.join(os.tmpdir(), 'artifact-escape-'));
    roots.push(workspacePath);
    const skillRoot = path.join(workspacePath, 'skill');
    fs.mkdirSync(skillRoot, { recursive: true });
    const contracts: SkillArtifactContract[] = [
      {
        version: 1,
        outputs: [{ pattern: '../outside.json', schema: 'schema.json', required: true }],
      },
      {
        version: 1,
        outputs: [{ pattern: 'result.json', schema: '../outside.schema.json', required: true }],
      },
    ];

    for (const contract of contracts) {
      await expect(validateArtifacts({ workspacePath, skillRoot, contract })).rejects.toThrow(
        /outside|escape|路径/
      );
    }
  });

  it('reports missing required artifacts and loads contracts from skill.json', async () => {
    const workspacePath = fs.mkdtempSync(path.join(os.tmpdir(), 'artifact-missing-'));
    roots.push(workspacePath);
    const skillRoot = path.join(workspacePath, 'skill');
    fs.mkdirSync(skillRoot, { recursive: true });
    fs.writeFileSync(
      path.join(skillRoot, 'schema.json'),
      JSON.stringify({ type: 'object' }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(skillRoot, 'skill.json'),
      JSON.stringify({
        artifacts: {
          version: 1,
          outputs: [{ pattern: 'deliverables/*.json', schema: 'schema.json', required: true }],
        },
      })
    );

    const contract = loadSkillArtifactContract(skillRoot);
    expect(contract?.outputs[0].pattern).toBe('deliverables/*.json');
    const report = await validateArtifacts({ workspacePath, skillRoot, contract: contract! });
    expect(report.passed).toBe(false);
    expect(report.errors.join(' ')).toContain('deliverables/*.json');
  });
});
