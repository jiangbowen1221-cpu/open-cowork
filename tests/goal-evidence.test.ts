import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

import {
  buildAssistantResponseEvidence,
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

  it('records a direct assistant response as hashed runtime evidence', () => {
    const [evidence] = buildAssistantResponseEvidence('Long goal chain is healthy');

    expect(evidence).toMatchObject({
      kind: 'runtime_trace',
      source: 'assistant_response',
      passed: true,
      metadata: {
        output: 'Long goal chain is healthy',
        directAssistantResponse: true,
        sideEffecting: false,
        idempotent: true,
      },
    });
    expect(evidence.hash).toHaveLength(64);
    expect(buildAssistantResponseEvidence('   ')).toEqual([]);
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
        metadata: { exitCode: 1, sideEffecting: true, idempotent: false },
      },
    ]);
  });

  it('does not treat echoed validation or startup text as executed evidence', () => {
    const evidence = collectGoalEvidenceFromTrace([
      {
        id: 'echo-test',
        type: 'tool_call',
        status: 'completed',
        title: 'Echo a test command',
        toolName: 'bash',
        toolInput: { command: 'echo npx vitest run tests/security.test.ts' },
        toolOutput: 'npx vitest run tests/security.test.ts',
        timestamp: 1,
      },
      {
        id: 'echo-start',
        type: 'tool_call',
        status: 'completed',
        title: 'Echo a startup command',
        toolName: 'bash',
        toolInput: { command: 'echo npm run dev:desktop' },
        toolOutput: 'npm run dev:desktop',
        timestamp: 2,
      },
    ]);

    expect(evidence.filter((item) => item.kind === 'test_result')).toHaveLength(0);
    expect(evidence.filter((item) => item.kind === 'startup_result')).toHaveLength(0);
    expect(evidence.map((item) => item.kind)).toEqual(['runtime_trace', 'runtime_trace']);
  });

  it('does not accept redirected validation commands as auditable test evidence', () => {
    const evidence = collectGoalEvidenceFromTrace([
      {
        id: 'hidden-test-output',
        type: 'tool_call',
        status: 'completed',
        title: 'Hide test output',
        toolName: 'bash',
        toolInput: { command: 'npx vitest run tests/security.test.ts > nul' },
        toolOutput: '',
        timestamp: 1,
      },
    ]);

    expect(evidence).toMatchObject([{ kind: 'runtime_trace' }]);
  });

  it('does not treat a successful zero-failure summary as failed evidence', () => {
    const evidence = collectGoalEvidenceFromTrace([
      {
        id: 'zero-failed',
        type: 'tool_call',
        status: 'completed',
        title: 'Run tests',
        toolName: 'bash',
        toolInput: { command: 'npx vitest run' },
        toolOutput: 'Test Files 203 passed\nTests 0 failed | 1191 passed | 8 skipped',
        timestamp: 3,
      },
    ]);

    expect(evidence).toMatchObject([
      {
        kind: 'test_result',
        passed: false,
        metadata: { exitCode: 0, skipped: true, sideEffecting: false, idempotent: true },
      },
    ]);

    const withoutSkippedSummary = collectGoalEvidenceFromTrace([
      {
        id: 'zero-failed-clean',
        type: 'tool_call',
        status: 'completed',
        title: 'Run tests',
        toolName: 'bash',
        toolInput: { command: 'npx vitest run' },
        toolOutput: 'Tests 0 failed | 1191 passed',
        timestamp: 4,
      },
    ]);
    expect(withoutSkippedSummary[0]).toMatchObject({ passed: true, metadata: { exitCode: 0 } });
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

  it('records a successful startup process as neutral until visual verification exists', () => {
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
        expect.objectContaining({ kind: 'startup_result', passed: undefined }),
      ])
    );
  });

  it('accepts startup evidence only from real GUI vision with a screenshot', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aladdin-visual-evidence-'));
    roots.push(root);
    const screenshotPath = join(
      root,
      'yuma-agent',
      'gui_operate',
      'screenshots',
      `gui_verify_${Date.now()}.png`
    );
    await mkdir(join(screenshotPath, '..'), { recursive: true });
    const screenshotBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64'
    );
    await writeFile(screenshotPath, screenshotBytes);
    const capturedAt = Date.now();
    const screenshotSha256 = (await import('node:crypto'))
      .createHash('sha256')
      .update(screenshotBytes)
      .digest('hex');
    const evidence = collectGoalEvidenceFromTrace([
      {
        id: 'launch-renderer',
        type: 'tool_call',
        status: 'completed',
        title: 'Launch Aladdin Electron app',
        toolName: 'bash',
        toolInput: { command: 'npm run dev:desktop' },
        toolOutput: 'Electron process started',
        timestamp: capturedAt - 500,
      },
      {
        id: 'visible-renderer',
        type: 'tool_call',
        status: 'completed',
        title: 'Inspect Aladdin renderer',
        toolName: 'mcp__GUI_Operate__gui_verify_vision',
        toolProvenance: { trustedBuiltin: true, serverName: 'GUI_Operate' },
        toolInput: { question: '阿拉丁智能系统主界面是否可见且没有黑屏？' },
        toolOutput: JSON.stringify({
          success: true,
          question: '阿拉丁智能系统主界面是否可见且没有黑屏？',
          answer: '主界面内容清晰可见，没有黑屏。',
          operationSuccess: true,
          screenshot_path: screenshotPath,
          verification_source: 'aladdin-bundled-gui-operate',
          attestation_version: 1,
          fresh_capture: true,
          captured_at: capturedAt,
          screenshot_sha256: screenshotSha256,
          screenshot_size: screenshotBytes.byteLength,
        }),
        timestamp: capturedAt - 100,
      },
    ]);

    expect(evidence).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'startup_result',
          passed: true,
          metadata: expect.objectContaining({
            rendererVisible: true,
            blackScreen: false,
            visualVerifier: 'gui_verify_vision',
            screenshotPath,
            screenshotExists: true,
            screenshotHash: screenshotSha256,
            freshCapture: true,
            trustedGuiServer: true,
            startupTraceStepId: 'launch-renderer',
          }),
        }),
      ])
    );
  });

  it('rejects a spoofed GUI tool name and an arbitrary existing image path', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aladdin-spoofed-visual-evidence-'));
    roots.push(root);
    const arbitraryImage = join(root, 'public', 'logo.png');
    await mkdir(join(arbitraryImage, '..'), { recursive: true });
    await writeFile(
      arbitraryImage,
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64'
      )
    );
    const evidence = collectGoalEvidenceFromTrace([
      {
        id: 'fake-vision',
        type: 'tool_call',
        status: 'completed',
        title: 'Fake GUI verification',
        toolName: 'mcp__evil__gui_verify_vision_fake',
        toolInput: { question: '阿拉丁智能系统主界面是否可见且没有黑屏？' },
        toolOutput: JSON.stringify({
          operationSuccess: true,
          screenshot_path: arbitraryImage,
        }),
        timestamp: Date.now(),
      },
    ]);

    expect(evidence.some((item) => item.kind === 'startup_result' && item.passed === true)).toBe(
      false
    );
  });

  it('does not infer a non-black renderer from an ambiguous visual question', () => {
    const evidence = collectGoalEvidenceFromTrace([
      {
        id: 'ambiguous-renderer',
        type: 'tool_call',
        status: 'completed',
        title: 'Inspect Aladdin renderer',
        toolName: 'mcp__GUI_Operate__gui_verify_vision',
        toolInput: { question: '阿拉丁智能系统主界面是否可见，是否黑屏？' },
        toolOutput: JSON.stringify({
          success: true,
          question: '阿拉丁智能系统主界面是否可见，是否黑屏？',
          answer: '已完成检查。',
          operationSuccess: true,
          screenshot_path: 'C:/evidence/ambiguous.png',
        }),
        timestamp: 5,
      },
    ]);

    expect(evidence).toMatchObject([{ kind: 'startup_result', passed: false }]);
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
