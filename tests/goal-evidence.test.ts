import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import JSZip from 'jszip';

import {
  buildAssistantResponseEvidence,
  buildWorkspaceCheckpoint,
  buildWorkspaceGitEvidence,
  captureWorkspaceGitState,
  collectWorkspaceArtifactEvidence,
  collectGoalEvidenceFromTrace,
  compareWorkspaceCheckpoint,
} from '../src/main/goal/goal-evidence';

async function writeDocx(filePath: string, text: string): Promise<void> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
  );
  zip
    .folder('word')
    ?.file(
      'document.xml',
      `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`
    );
  await writeFile(filePath, await zip.generateAsync({ type: 'nodebuffer' }));
}

async function writeXlsx(filePath: string): Promise<void> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'
  );
  zip
    .folder('xl')
    ?.file(
      'workbook.xml',
      '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="发票" sheetId="1"/></sheets></workbook>'
    );
  zip
    .folder('xl')
    ?.folder('worksheets')
    ?.file(
      'sheet1.xml',
      '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>金额</t></is></c><c r="B1"><v>100</v></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>合计</t></is></c><c r="B2"><f>SUM(B1:B1)</f><v>100</v></c></row></sheetData></worksheet>'
    );
  await writeFile(filePath, await zip.generateAsync({ type: 'nodebuffer' }));
}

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

  it('accepts real unittest and self-running unittest commands without weakening evidence', () => {
    const evidence = collectGoalEvidenceFromTrace([
      {
        id: 'python-unittest',
        type: 'tool_call',
        status: 'completed',
        title: 'Run unittest suite',
        toolName: 'bash',
        toolInput: { command: 'python -m unittest' },
        toolOutput: 'Ran 14 tests in 0.087s\n\nOK',
        timestamp: 1,
      },
      {
        id: 'python-self-test',
        type: 'tool_call',
        status: 'completed',
        title: 'Run self-contained tests',
        toolName: 'bash',
        toolInput: { command: 'python flight_mission_sim.py' },
        toolOutput: 'simulation complete\nRan 14 tests in 0.086s\n\nOK',
        timestamp: 2,
      },
    ]);

    expect(evidence).toMatchObject([
      { kind: 'test_result', passed: true, source: 'python -m unittest' },
      { kind: 'test_result', passed: true, source: 'python flight_mission_sim.py' },
    ]);
  });

  it('requires a clean successful unittest signature for direct Python scripts', () => {
    const evidence = collectGoalEvidenceFromTrace([
      {
        id: 'python-no-tests',
        type: 'tool_call',
        status: 'completed',
        title: 'Run application script',
        toolName: 'bash',
        toolInput: { command: 'python flight_mission_sim.py' },
        toolOutput: 'simulation complete',
        timestamp: 1,
      },
      {
        id: 'python-failed',
        type: 'tool_call',
        status: 'error',
        isError: true,
        title: 'Run failing self-tests',
        toolName: 'bash',
        toolInput: { command: 'python flight_mission_sim.py' },
        toolOutput: 'Ran 14 tests in 0.086s\n\nOK',
        timestamp: 2,
      },
      {
        id: 'python-skipped',
        type: 'tool_call',
        status: 'completed',
        title: 'Run skipped self-tests',
        toolName: 'bash',
        toolInput: { command: 'python flight_mission_sim.py' },
        toolOutput: 'Ran 14 tests in 0.086s\n\nOK (skipped=1)',
        timestamp: 3,
      },
      {
        id: 'python-piped',
        type: 'tool_call',
        status: 'completed',
        title: 'Hide self-test output',
        toolName: 'bash',
        toolInput: { command: 'python flight_mission_sim.py | tail -2' },
        toolOutput: 'Ran 14 tests in 0.086s\nOK',
        timestamp: 4,
      },
      {
        id: 'python-echoed',
        type: 'tool_call',
        status: 'completed',
        title: 'Echo self-test command',
        toolName: 'bash',
        toolInput: { command: 'echo python flight_mission_sim.py' },
        toolOutput: 'Ran 14 tests in 0.086s\nOK',
        timestamp: 5,
      },
    ]);

    expect(evidence.map((item) => item.kind)).toEqual([
      'runtime_trace',
      'runtime_trace',
      'test_result',
      'runtime_trace',
      'runtime_trace',
    ]);
    expect(evidence[2]).toMatchObject({ passed: false, metadata: { skipped: true } });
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

  it('scans real docx artifacts and records character-count evidence for document goals', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aladdin-docx-artifact-'));
    roots.push(root);
    const text = '这是一段用于长期目标验收的作文内容。'.repeat(8);
    await writeDocx(join(root, '作文.docx'), text);

    const evidence = await collectWorkspaceArtifactEvidence(
      root,
      '搞一个word文档，里面就写一篇100字的作文。'
    );

    expect(evidence).toEqual([
      expect.objectContaining({
        kind: 'artifact',
        source: '作文.docx',
        passed: true,
        metadata: expect.objectContaining({
          exists: true,
          characterCount: text.length,
          minimumCharacters: 100,
          scannedBy: 'workspace_docx_artifact_scan',
        }),
      }),
    ]);
  });

  it('parses real xlsx artifacts and records content and formula evidence', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aladdin-xlsx-artifact-'));
    roots.push(root);
    await writeXlsx(join(root, '发票汇总.xlsx'));

    const evidence = await collectWorkspaceArtifactEvidence(
      root,
      '整理真实发票数据并生成 Excel 表格'
    );

    expect(evidence).toEqual([
      expect.objectContaining({
        kind: 'artifact',
        source: '发票汇总.xlsx',
        passed: true,
        metadata: expect.objectContaining({
          exists: true,
          extractionHealth: 'ready',
          formulaCount: 1,
          scannedBy: 'workspace_xlsx_artifact_scan',
          textPreview: expect.stringContaining('SUM(B1:B1)'),
        }),
      }),
    ]);
  });

  it('does not accept an unrelated stale spreadsheet as a fresh precision deliverable', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aladdin-stale-xlsx-artifact-'));
    roots.push(root);
    const filePath = join(root, '旧发票.xlsx');
    await writeXlsx(filePath);
    await utimes(filePath, new Date(1_700_000_000_000), new Date(1_700_000_000_000));

    const [evidence] = await collectWorkspaceArtifactEvidence(root, '整理发票 Excel 表格', {
      modifiedAfterMs: Date.now(),
    });

    expect(evidence).toMatchObject({
      kind: 'artifact',
      source: '旧发票.xlsx',
      passed: false,
      metadata: { exists: true, freshForRun: false },
    });
  });

  it('uses a selected Skill artifact pattern as a deterministic evidence contract', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aladdin-skill-artifact-'));
    roots.push(root);
    await mkdir(join(root, 'reports'), { recursive: true });
    await writeFile(join(root, 'reports', 'result.json'), '{"status":"verified"}', 'utf8');

    const evidence = await collectWorkspaceArtifactEvidence(root, '执行专项能力', {
      expectedPatterns: ['reports/*.json'],
    });

    expect(evidence).toEqual([
      expect.objectContaining({
        source: 'reports/result.json',
        passed: true,
        metadata: expect.objectContaining({
          extractionHealth: 'ready',
          scannedBy: 'workspace_skill_contract_artifact_scan',
        }),
      }),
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
