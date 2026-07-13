import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runArtifactValidationWithRepair } from '../src/main/workflow/artifact-validation';
import type { SkillArtifactContract } from '../src/renderer/types';

const sessionManagerSource = fs.readFileSync(
  path.resolve('src/main/session/session-manager.ts'),
  'utf8'
);

describe('session artifact validation repair loop', () => {
  const roots: string[] = [];

  afterEach(() => {
    for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
  });

  it('returns exact validation errors to the agent and stops after a successful repair', async () => {
    const workspacePath = fs.mkdtempSync(path.join(os.tmpdir(), 'artifact-repair-success-'));
    roots.push(workspacePath);
    const skillRoot = path.join(workspacePath, 'skill');
    fs.mkdirSync(skillRoot, { recursive: true });
    fs.writeFileSync(
      path.join(skillRoot, 'schema.json'),
      JSON.stringify({
        type: 'object',
        required: ['status'],
        properties: { status: { const: 'ready' } },
        additionalProperties: false,
      })
    );
    const artifactPath = path.join(workspacePath, 'result.json');
    fs.writeFileSync(artifactPath, '{"status":"draft"}');
    const contract: SkillArtifactContract = {
      version: 1,
      maxRepairAttempts: 2,
      outputs: [{ pattern: 'result.json', schema: 'schema.json', required: true }],
    };
    const repair = vi.fn(async (prompt: string) => {
      expect(prompt).toContain('result.json');
      expect(prompt).toContain('/status');
      fs.writeFileSync(artifactPath, '{"status":"ready"}');
    });

    const result = await runArtifactValidationWithRepair({
      workspacePath,
      skillRoot,
      contract,
      repair,
    });

    expect(result.report.passed).toBe(true);
    expect(result.repairAttempts).toBe(1);
    expect(repair).toHaveBeenCalledTimes(1);
  });

  it('never exceeds two repair turns even if a manifest asks for more', async () => {
    const workspacePath = fs.mkdtempSync(path.join(os.tmpdir(), 'artifact-repair-limit-'));
    roots.push(workspacePath);
    const skillRoot = path.join(workspacePath, 'skill');
    fs.mkdirSync(skillRoot, { recursive: true });
    fs.writeFileSync(path.join(skillRoot, 'schema.json'), JSON.stringify({ type: 'object' }));
    const contract: SkillArtifactContract = {
      version: 1,
      maxRepairAttempts: 99,
      outputs: [{ pattern: 'missing.json', schema: 'schema.json', required: true }],
    };
    const repair = vi.fn().mockResolvedValue(undefined);

    const result = await runArtifactValidationWithRepair({
      workspacePath,
      skillRoot,
      contract,
      repair,
    });

    expect(result.report.passed).toBe(false);
    expect(result.repairAttempts).toBe(2);
    expect(repair).toHaveBeenCalledTimes(2);
  });

  it('is wired into SessionManager before a run can be marked complete', () => {
    const validationIndex = sessionManagerSource.indexOf('runArtifactValidationWithRepair');
    const completeIndex = sessionManagerSource.indexOf('this.runStore?.complete(run.id)');
    expect(validationIndex).toBeGreaterThan(0);
    expect(completeIndex).toBeGreaterThan(validationIndex);
    expect(sessionManagerSource).toContain('loadSkillArtifactContract');
    expect(sessionManagerSource).toContain('artifact_validation_failed');
  });
});
