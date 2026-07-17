import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

import {
  buildWorkspaceCheckpoint,
  buildWorkspaceGitEvidence,
  captureWorkspaceGitState,
  collectGoalEvidenceFromTrace,
  compareWorkspaceCheckpoint,
} from '../src/main/goal/goal-evidence';

describe('goal evidence and safe checkpoints', () => {
  const execFileAsync = promisify(execFile);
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
      {
        kind: 'test_result',
        passed: true,
        source: 'npm test',
        metadata: { exitCode: 0, sideEffecting: false, idempotent: true },
      },
      {
        kind: 'test_result',
        passed: false,
        source: 'npm run build',
        metadata: { exitCode: 1, sideEffecting: false, idempotent: true },
      },
    ]);
  });

  it('marks unknown write operations as side-effecting and unsafe to replay automatically', () => {
    const evidence = collectGoalEvidenceFromTrace([
      {
        id: 'write-file',
        type: 'tool_call',
        status: 'completed',
        title: 'Write customer file',
        toolName: 'write_file',
        toolInput: { path: 'customer.txt', content: 'updated' },
        toolOutput: 'written',
        timestamp: 5,
      },
    ]);

    expect(evidence).toMatchObject([
      {
        kind: 'runtime_trace',
        metadata: {
          traceStepId: 'write-file',
          sideEffecting: true,
          idempotent: false,
        },
      },
    ]);
  });

  it('records every real evidence kind produced by one combined validation command', () => {
    const evidence = collectGoalEvidenceFromTrace([
      {
        id: 'combined-validation',
        type: 'tool_call',
        status: 'completed',
        title: 'Typecheck and launch Electron',
        toolName: 'bash',
        toolInput: { command: 'npm run typecheck && npm run dev:desktop' },
        toolOutput: 'typecheck passed\nElectron window ready',
        timestamp: 3,
      },
    ]);

    expect(evidence).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'test_result', passed: true }),
        expect.objectContaining({ kind: 'startup_result', passed: true }),
      ])
    );
  });

  it('turns a successful filesystem existence check into artifact evidence', () => {
    const evidence = collectGoalEvidenceFromTrace([
      {
        id: 'artifact-check',
        type: 'tool_call',
        status: 'completed',
        title: 'Check packaged installer',
        toolName: 'bash',
        toolInput: {
          command: 'powershell -NoProfile -Command "Test-Path release/app-installer.zip"',
        },
        toolOutput: 'True',
        timestamp: 4,
      },
    ]);

    expect(evidence).toMatchObject([
      {
        kind: 'artifact',
        passed: true,
        source: expect.stringContaining('Test-Path release/app-installer.zip'),
      },
    ]);
  });

  it('rejects checkpoint paths outside the workspace', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aladdin-goal-checkpoint-'));
    roots.push(root);
    await expect(buildWorkspaceCheckpoint(root, ['../secret.txt'])).rejects.toThrow(/workspace/i);
  });

  it('captures a real bounded Git diff and records pre-existing changes separately', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aladdin-goal-git-'));
    roots.push(root);
    await execFileAsync('git', ['init'], { cwd: root });
    await execFileAsync('git', ['config', 'user.email', 'test@example.com'], { cwd: root });
    await execFileAsync('git', ['config', 'user.name', 'Goal Test'], { cwd: root });
    await writeFile(join(root, 'tracked.txt'), 'baseline\n', 'utf8');
    await execFileAsync('git', ['add', 'tracked.txt'], { cwd: root });
    await execFileAsync('git', ['commit', '-m', 'baseline'], { cwd: root });

    await writeFile(join(root, 'user.txt'), 'pre-existing\n', 'utf8');
    const before = await captureWorkspaceGitState(root);
    await writeFile(join(root, 'tracked.txt'), 'changed by goal\n', 'utf8');
    await writeFile(join(root, 'goal.txt'), 'created by goal\n', 'utf8');
    const after = await captureWorkspaceGitState(root);
    const evidence = buildWorkspaceGitEvidence(before, after);

    expect(after.isGit).toBe(true);
    expect(after.diff).toContain('changed by goal');
    expect(after.changedFiles).toEqual(
      expect.arrayContaining(['goal.txt', 'tracked.txt', 'user.txt'])
    );
    expect(evidence).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'checkpoint', hash: before.hash }),
        expect.objectContaining({ kind: 'git_diff', hash: after.hash }),
        expect.objectContaining({ kind: 'changed_file', source: 'tracked.txt' }),
        expect.objectContaining({ kind: 'changed_file', source: 'goal.txt' }),
      ])
    );
    const diffEvidence = evidence.find((item) => item.kind === 'git_diff');
    const checkpointEvidence = evidence.find((item) => item.kind === 'checkpoint');
    expect(checkpointEvidence?.metadata?.fileHashes).toEqual(before.fileHashes);
    expect(diffEvidence?.metadata?.preExistingChangedFiles).toEqual(['user.txt']);
    expect(diffEvidence?.metadata?.changedDuringRun).toEqual(
      expect.arrayContaining(['goal.txt', 'tracked.txt'])
    );
  });
});
