import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  buildWorkspaceCheckpoint,
  collectGoalEvidenceFromTrace,
  compareWorkspaceCheckpoint,
} from '../src/main/goal/goal-evidence';

describe('goal evidence and safe checkpoints', () => {
  const roots: string[] = [];
  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  it('records hashes without modifying or committing user files', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aladdin-goal-checkpoint-'));
    roots.push(root);
    const file = join(root, 'existing.txt');
    await writeFile(file, 'user content', 'utf8');

    const checkpoint = await buildWorkspaceCheckpoint(root, ['existing.txt']);

    expect(checkpoint.files[0]).toMatchObject({ path: 'existing.txt', exists: true, size: 12 });
    expect(checkpoint.files[0].sha256).toHaveLength(64);
    expect(await readFile(file, 'utf8')).toBe('user content');
    expect(checkpoint).not.toHaveProperty('commit');
  });

  it('detects changed, created, and deleted files owned by the goal', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aladdin-goal-checkpoint-'));
    roots.push(root);
    await writeFile(join(root, 'changed.txt'), 'before', 'utf8');
    await writeFile(join(root, 'deleted.txt'), 'before', 'utf8');
    const checkpoint = await buildWorkspaceCheckpoint(root, [
      'changed.txt',
      'deleted.txt',
      'created.txt',
    ]);

    await writeFile(join(root, 'changed.txt'), 'after', 'utf8');
    await rm(join(root, 'deleted.txt'));
    await writeFile(join(root, 'created.txt'), 'new', 'utf8');
    const comparison = await compareWorkspaceCheckpoint(root, checkpoint);

    expect(comparison).toMatchObject({
      changed: ['changed.txt'],
      deleted: ['deleted.txt'],
      created: ['created.txt'],
    });
  });

  it('converts actual tool traces into bounded test and runtime evidence', () => {
    const evidence = collectGoalEvidenceFromTrace([
      {
        id: 't1',
        type: 'tool_call',
        status: 'completed',
        title: 'Run tests',
        toolName: 'bash',
        toolInput: { command: 'npm test' },
        toolOutput: '120 tests passed',
        timestamp: 1,
      },
      {
        id: 't2',
        type: 'tool_call',
        status: 'error',
        title: 'Build',
        toolName: 'bash',
        toolInput: { command: 'npm run build' },
        toolOutput: 'exit code 1',
        timestamp: 2,
      },
    ]);

    expect(evidence).toMatchObject([
      { kind: 'test_result', passed: true, source: 'npm test' },
      { kind: 'test_result', passed: false, source: 'npm run build' },
    ]);
  });

  it('rejects checkpoint paths outside the workspace', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aladdin-goal-checkpoint-'));
    roots.push(root);
    await expect(buildWorkspaceCheckpoint(root, ['../secret.txt'])).rejects.toThrow(/workspace/i);
  });
});
