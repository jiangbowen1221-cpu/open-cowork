import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import type { Dirent } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { globSync } from 'glob';

import type { TraceStep } from '../../renderer/types';
import type { AddGoalEvidenceInput } from '../run/run-store';
import { extractKnowledgeText } from '../enterprise/knowledge-extraction';
import {
  BUNDLED_GUI_VERIFY_TOOL_NAME,
  verifyGuiVisionAttestation,
} from '../mcp/gui-vision-attestation';

export interface WorkspaceCheckpointFile {
  path: string;
  exists: boolean;
  size: number;
  sha256?: string;
}

export interface WorkspaceCheckpoint {
  root: string;
  createdAt: string;
  files: WorkspaceCheckpointFile[];
}

export interface WorkspaceCheckpointComparison {
  changed: string[];
  created: string[];
  deleted: string[];
  unchanged: string[];
}

export interface WorkspaceGitState {
  root: string;
  capturedAt: string;
  isGit: boolean;
  status: string;
  changedFiles: string[];
  fileHashes: Record<string, string | undefined>;
  diff: string;
  diffTruncated: boolean;
  hash: string;
  error?: string;
}

const MAX_GIT_DIFF_CHARS = 120_000;
const MAX_ASSISTANT_RESPONSE_EVIDENCE_CHARS = 12_000;
const MAX_ARTIFACT_SCAN_FILES = 400;
const IGNORED_ARTIFACT_SCAN_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'dist-electron',
  'release',
  '.bundle-resources',
]);

export function buildAssistantResponseEvidence(output: string): AddGoalEvidenceInput[] {
  const normalizedOutput = output.trim();
  if (!normalizedOutput) return [];

  const hash = createHash('sha256').update(normalizedOutput).digest('hex');
  return [
    {
      kind: 'runtime_trace',
      summary: `Assistant response recorded: ${normalizedOutput.slice(0, 240)}`,
      source: 'assistant_response',
      hash,
      passed: true,
      metadata: {
        output: normalizedOutput.slice(0, MAX_ASSISTANT_RESPONSE_EVIDENCE_CHARS),
        directAssistantResponse: true,
        sideEffecting: false,
        idempotent: true,
      },
    },
  ];
}

function runGit(root: string, args: string[]): Promise<string> {
  return new Promise((resolveOutput, rejectOutput) => {
    execFile(
      'git',
      ['-C', resolve(root), ...args],
      { encoding: 'utf8', maxBuffer: 6 * 1024 * 1024, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) {
          rejectOutput(
            new Error((stderr || error.message || 'Git command failed').toString().trim())
          );
          return;
        }
        resolveOutput(stdout.toString());
      }
    );
  });
}

function parsePorcelainPaths(status: string): string[] {
  const entries = status.split('\0').filter(Boolean);
  const paths: string[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    const code = entry.slice(0, 2);
    const path = entry.slice(3).replace(/\\/g, '/');
    if (path) paths.push(path);
    if (/[RC]/.test(code) && entries[index + 1]) {
      paths.push(entries[index + 1].replace(/\\/g, '/'));
      index += 1;
    }
  }
  return [...new Set(paths)].sort((a, b) => a.localeCompare(b));
}

export async function captureWorkspaceGitState(root: string): Promise<WorkspaceGitState> {
  const absoluteRoot = resolve(root);
  const capturedAt = new Date().toISOString();
  try {
    const inside = (await runGit(absoluteRoot, ['rev-parse', '--is-inside-work-tree'])).trim();
    if (inside !== 'true') throw new Error('Path is not inside a Git worktree.');
    const status = await runGit(absoluteRoot, ['status', '--porcelain=v1', '-z']);
    const changedFiles = parsePorcelainPaths(status);
    const fileSnapshots = await Promise.all(
      changedFiles.map(async (path) => [path, await inspectFile(absoluteRoot, path)] as const)
    );
    const fileHashes = Object.fromEntries(
      fileSnapshots.map(([path, snapshot]) => [path, snapshot.sha256])
    );
    let fullDiff = '';
    try {
      fullDiff = await runGit(absoluteRoot, [
        'diff',
        '--no-ext-diff',
        '--binary',
        'HEAD',
        '--',
        '.',
      ]);
    } catch {
      fullDiff = await runGit(absoluteRoot, ['diff', '--no-ext-diff', '--binary', '--', '.']);
    }
    const hash = createHash('sha256')
      .update(status)
      .update('\n')
      .update(fullDiff)
      .update('\n')
      .update(JSON.stringify(fileHashes))
      .digest('hex');
    return {
      root: absoluteRoot,
      capturedAt,
      isGit: true,
      status: status.replace(/\0/g, '\n').trim(),
      changedFiles,
      fileHashes,
      diff: fullDiff.slice(0, MAX_GIT_DIFF_CHARS),
      diffTruncated: fullDiff.length > MAX_GIT_DIFF_CHARS,
      hash,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      root: absoluteRoot,
      capturedAt,
      isGit: false,
      status: '',
      changedFiles: [],
      fileHashes: {},
      diff: '',
      diffTruncated: false,
      hash: createHash('sha256').update(`${absoluteRoot}\n${message}`).digest('hex'),
      error: message,
    };
  }
}

export function buildWorkspaceGitEvidence(
  before: WorkspaceGitState,
  after: WorkspaceGitState
): AddGoalEvidenceInput[] {
  if (resolve(before.root).toLocaleLowerCase() !== resolve(after.root).toLocaleLowerCase()) {
    throw new Error('Git snapshots belong to different workspaces.');
  }
  const preExistingChangedFiles = before.changedFiles;
  const allPaths = new Set([...before.changedFiles, ...after.changedFiles]);
  const changedDuringRun = [...allPaths]
    .filter((path) => before.fileHashes[path] !== after.fileHashes[path])
    .sort((a, b) => a.localeCompare(b));
  const baseMetadata = {
    root: after.root,
    isGit: after.isGit,
    preExistingChangedFiles,
    changedDuringRun,
  };
  const evidence: AddGoalEvidenceInput[] = [
    {
      kind: 'checkpoint',
      summary: before.isGit
        ? `工作轮次开始前已保存 Git 状态指纹（${preExistingChangedFiles.length} 个既有改动）`
        : '工作目录不是 Git 工作区，已保存路径和错误指纹',
      source: before.root,
      hash: before.hash,
      metadata: {
        ...baseMetadata,
        capturedAt: before.capturedAt,
        status: before.status,
        fileHashes: before.fileHashes,
        error: before.error,
      },
    },
  ];
  if (after.isGit) {
    evidence.push({
      kind: 'git_diff',
      summary: `已读取真实 Git 差异；本轮检测到 ${changedDuringRun.length} 个文件状态变化`,
      source: after.root,
      hash: after.hash,
      metadata: {
        ...baseMetadata,
        capturedAt: after.capturedAt,
        status: after.status,
        diff: after.diff,
        diffTruncated: after.diffTruncated,
      },
    });
    evidence.push(
      ...changedDuringRun.map(
        (path): AddGoalEvidenceInput => ({
          kind: 'changed_file',
          summary: `本轮文件状态发生变化：${path}`,
          source: path,
          hash: after.fileHashes[path],
          metadata: { root: after.root, preExisting: preExistingChangedFiles.includes(path) },
        })
      )
    );
  }
  return evidence;
}

export function formatWorkspaceGitStateForVerifier(state: WorkspaceGitState): string {
  if (!state.isGit) return `无法读取 Git 差异：${state.error || '不是 Git 工作区'}`;
  return `git status --porcelain:\n${state.status || '(clean)'}\n\ngit diff:\n${
    state.diff || '(no tracked diff)'
  }${state.diffTruncated ? '\n[diff truncated]' : ''}`;
}

function safeWorkspacePath(
  root: string,
  requestedPath: string
): { absolute: string; relative: string } {
  const absoluteRoot = resolve(root);
  const absolute = resolve(absoluteRoot, requestedPath);
  const relativePath = relative(absoluteRoot, absolute).replace(/\\/g, '/');
  if (
    isAbsolute(relativePath) ||
    relativePath === '..' ||
    relativePath.startsWith('../') ||
    relativePath.includes('/../')
  ) {
    throw new Error(`Checkpoint path is outside the workspace: ${requestedPath}`);
  }
  return { absolute, relative: relativePath || '.' };
}

async function inspectFile(root: string, requestedPath: string): Promise<WorkspaceCheckpointFile> {
  const target = safeWorkspacePath(root, requestedPath);
  try {
    const info = await stat(target.absolute);
    if (!info.isFile()) {
      return { path: target.relative, exists: false, size: 0 };
    }
    const content = await readFile(target.absolute);
    return {
      path: target.relative,
      exists: true,
      size: info.size,
      sha256: createHash('sha256').update(content).digest('hex'),
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { path: target.relative, exists: false, size: 0 };
    }
    throw error;
  }
}

export async function buildWorkspaceCheckpoint(
  root: string,
  goalOwnedPaths: readonly string[]
): Promise<WorkspaceCheckpoint> {
  const uniquePaths = [...new Set(goalOwnedPaths.map((entry) => entry.trim()).filter(Boolean))];
  const files = await Promise.all(uniquePaths.map((entry) => inspectFile(root, entry)));
  return {
    root: resolve(root),
    createdAt: new Date().toISOString(),
    files: files.sort((a, b) => a.path.localeCompare(b.path)),
  };
}

export async function compareWorkspaceCheckpoint(
  root: string,
  checkpoint: WorkspaceCheckpoint
): Promise<WorkspaceCheckpointComparison> {
  if (resolve(root).toLocaleLowerCase() !== resolve(checkpoint.root).toLocaleLowerCase()) {
    throw new Error('Checkpoint belongs to a different workspace.');
  }
  const result: WorkspaceCheckpointComparison = {
    changed: [],
    created: [],
    deleted: [],
    unchanged: [],
  };
  for (const before of checkpoint.files) {
    const after = await inspectFile(root, before.path);
    if (!before.exists && after.exists) result.created.push(before.path);
    else if (before.exists && !after.exists) result.deleted.push(before.path);
    else if (before.sha256 !== after.sha256 || before.size !== after.size)
      result.changed.push(before.path);
    else result.unchanged.push(before.path);
  }
  return result;
}

interface ArtifactGoalSpec {
  extensions: string[];
  label: string;
  scanId: string;
  patterns?: string[];
}

function artifactGoalSpecs(
  text: string,
  expectedPatterns: readonly string[] = []
): ArtifactGoalSpec[] {
  const specs: ArtifactGoalSpec[] = [];
  if (
    /(?:excel|xlsx|\.xlsx|电子表格|生成.{0,6}表格|导出.{0,6}表格|台账文件|清单文件)/i.test(text)
  ) {
    specs.push({ extensions: ['.xlsx', '.xlsm'], label: 'Excel', scanId: 'xlsx' });
  }
  if (/(?:powerpoint|pptx|\.pptx|幻灯片|演示文稿)/i.test(text)) {
    specs.push({ extensions: ['.pptx'], label: 'PowerPoint', scanId: 'pptx' });
  }
  if (/(?:pdf|\.pdf)/i.test(text)) {
    specs.push({ extensions: ['.pdf'], label: 'PDF', scanId: 'pdf' });
  }
  if (
    /(?:word|docx|\.docx|作文|论文文档|报告文档|文档文件|(?:生成|创建|制作|导出|保存).{0,6}文档)/i.test(
      text
    )
  ) {
    specs.push({ extensions: ['.docx'], label: 'Word', scanId: 'docx' });
  }
  const safePatterns = expectedPatterns.filter(
    (pattern) =>
      Boolean(pattern.trim()) &&
      !isAbsolute(pattern) &&
      !pattern.split(/[\\/]+/).some((segment) => segment === '..')
  );
  if (safePatterns.length > 0) {
    const extensions = [
      ...new Set(
        safePatterns
          .map((pattern) => pattern.match(/\.[a-z0-9]+(?=$|[^a-z0-9])/i)?.[0]?.toLowerCase())
          .filter((extension): extension is string => Boolean(extension))
      ),
    ];
    specs.push({
      extensions,
      label: 'Skill 契约',
      scanId: 'skill_contract',
      patterns: safePatterns,
    });
  }
  return specs;
}

function minimumRequestedCharacters(text: string): number | undefined {
  const matches = [...text.matchAll(/(\d{2,6})\s*(?:字|字符|characters?|chars?)/gi)]
    .map((match) => Number(match[1]))
    .filter((value) => Number.isFinite(value) && value > 0);
  return matches.length > 0 ? Math.min(...matches) : undefined;
}

async function scanArtifactFiles(
  root: string,
  extensions: readonly string[],
  patterns?: readonly string[]
): Promise<string[]> {
  const absoluteRoot = resolve(root);
  if (patterns?.length) {
    return [
      ...new Set(
        patterns.flatMap((pattern) =>
          globSync(pattern, { cwd: absoluteRoot, nodir: true, dot: false }).map((entry) =>
            entry.replace(/\\/g, '/')
          )
        )
      ),
    ]
      .slice(0, MAX_ARTIFACT_SCAN_FILES)
      .sort((a, b) => a.localeCompare(b));
  }
  const found: string[] = [];
  const allowed = new Set(extensions.map((extension) => extension.toLocaleLowerCase()));
  async function visit(dir: string): Promise<void> {
    if (found.length >= MAX_ARTIFACT_SCAN_FILES) return;
    let entries: Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (found.length >= MAX_ARTIFACT_SCAN_FILES) return;
      if (entry.name.startsWith('~$')) continue;
      const absolute = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORED_ARTIFACT_SCAN_DIRS.has(entry.name)) await visit(absolute);
        continue;
      }
      if (entry.isFile() && allowed.has(extname(entry.name).toLocaleLowerCase())) {
        found.push(relative(absoluteRoot, absolute).replace(/\\/g, '/'));
      }
    }
  }
  await visit(absoluteRoot);
  return found.sort((a, b) => a.localeCompare(b));
}

export async function collectWorkspaceArtifactEvidence(
  root: string,
  objective: string,
  options: { modifiedAfterMs?: number; expectedPatterns?: readonly string[] } = {}
): Promise<AddGoalEvidenceInput[]> {
  const specs = artifactGoalSpecs(objective, options.expectedPatterns);
  if (specs.length === 0) return [];

  const absoluteRoot = resolve(root);
  const minimumCharacters = minimumRequestedCharacters(objective);
  const evidence: AddGoalEvidenceInput[] = [];

  for (const spec of specs) {
    const artifactFiles = await scanArtifactFiles(absoluteRoot, spec.extensions, spec.patterns);
    for (const relativePath of artifactFiles) {
      const absolutePath = resolve(absoluteRoot, relativePath);
      let info: Awaited<ReturnType<typeof stat>>;
      try {
        info = await stat(absolutePath);
      } catch {
        continue;
      }
      let text = '';
      let health = 'rejected';
      let warnings: string[] = [];
      let textError: string | undefined;
      try {
        const extraction = await extractKnowledgeText(absolutePath);
        text = extraction.text.trim();
        health = extraction.health;
        warnings = extraction.warnings;
      } catch (error) {
        textError = error instanceof Error ? error.message : String(error);
      }
      const characterCount = Array.from(text).length;
      const formulaCount =
        spec.scanId === 'xlsx' ? (text.match(/(?:^|\s)=[^\s|]+/gm) || []).length : 0;
      const freshForRun =
        options.modifiedAfterMs === undefined || info.mtimeMs >= options.modifiedAfterMs - 1_000;
      const meetsMinimum =
        health === 'ready' &&
        info.size > 0 &&
        freshForRun &&
        (minimumCharacters === undefined ||
          spec.scanId !== 'docx' ||
          characterCount >= minimumCharacters);
      const hash = createHash('sha256')
        .update(relativePath)
        .update('\n')
        .update(String(info.size))
        .update('\n')
        .update(text)
        .digest('hex');
      evidence.push({
        kind: 'artifact',
        summary: `已解析 ${spec.label} 产物 ${basename(relativePath)}，字符数 ${characterCount}，大小 ${info.size} 字节`,
        source: relativePath,
        passed: meetsMinimum,
        hash,
        metadata: {
          root: absoluteRoot,
          path: relativePath,
          exists: true,
          size: info.size,
          characterCount,
          formulaCount,
          freshForRun,
          modifiedAt: info.mtimeMs,
          modifiedAfterMs: options.modifiedAfterMs,
          minimumCharacters: spec.scanId === 'docx' ? minimumCharacters : undefined,
          extractionHealth: health,
          extractionWarnings: warnings,
          textPreview: text.slice(0, 1_000),
          textExtractionError: textError,
          scannedBy: `workspace_${spec.scanId}_artifact_scan`,
          sideEffecting: false,
          idempotent: true,
        },
      });
    }

    if (artifactFiles.length === 0) {
      evidence.push({
        kind: 'artifact',
        summary: `未在当前工作目录扫描到 ${spec.label} 产物（${spec.extensions.join(' / ')}）`,
        source: spec.extensions[0],
        passed: false,
        hash: createHash('sha256').update(`${absoluteRoot}\nmissing-${spec.scanId}`).digest('hex'),
        metadata: {
          root: absoluteRoot,
          exists: false,
          expectedExtensions: spec.extensions,
          minimumCharacters: spec.scanId === 'docx' ? minimumCharacters : undefined,
          scannedBy: `workspace_${spec.scanId}_artifact_scan`,
          sideEffecting: false,
          idempotent: true,
        },
      });
    }
  }

  return evidence;
}

const VALIDATION_COMMAND =
  /^(?:(?:npm|npx|pnpm|yarn|bun|cargo)\b.*(?:test|vitest|lint|typecheck|build|check|audit|preflight)|pytest(?:\.exe)?(?:\s|$)|python(?:\.exe)?\s+-m\s+(?:pytest|unittest)(?:\s|$))/i;
const DIRECT_PYTHON_SCRIPT =
  /^python(?:\.exe)?\s+(?!-m\b)(?:"[^"]+\.py"|'[^']+\.py'|\S+\.py)(?:\s+.*)?$/i;
const UNITTEST_SUCCESS_OUTPUT = /\bRan\s+[1-9]\d*\s+tests?\b[\s\S]*?(?:^|\r?\n)OK(?:\s|$)/im;
const BUILD_COMMAND = /^(?:npm|npx|pnpm|yarn|bun|cargo)\b[^\n]*(?:\brun\s+)?\bbuild(?::[\w-]+)?\b/i;
const STARTUP_COMMAND =
  /^(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:dev(?::[\w-]+)?|start(?::[\w-]+)?)\b|(?:electron(?:\.exe)?)\b)/i;
const ARTIFACT_CHECK_COMMAND =
  /^(?:(?:Test-Path|Get-Item|Get-FileHash)\b|(?:tar\s+-tf|unzip\s+-l|7z\s+l)\b)/i;
const WRITE_TOOL =
  /(?:^|[_-])(?:write|edit|patch|delete|remove|move|rename|upload|publish|deploy)(?:[_-]|$)/i;
const READ_ONLY_TOOL = /(?:^|[_-])(?:read|list|search|find|stat|inspect)(?:[_-]|$)/i;
const SIDE_EFFECT_COMMAND =
  /(?:^|\s)(?:rm|del|erase|mv|move|git\s+(?:commit|push|reset|checkout)|npm\s+publish)\b|\b(?:curl|Invoke-WebRequest)\b[^\n]*(?:-X|Method)\s*(?:POST|PUT|PATCH|DELETE)\b/i;

function auditableCommandSegments(command: string): string[] {
  // Redirects and pipes can hide or replace the output that is being attested.
  // Treat the entire trace as a generic runtime event rather than strong evidence.
  if (/[|<>]/.test(command)) return [];
  return command
    .split(/&&|[;\r\n]|(?<![<>])&(?![<>])/)
    .map((segment) => segment.trim())
    .map((segment) => {
      const powershellCommand = segment.match(
        /^(?:powershell|pwsh)(?:\.exe)?\b.*?\s-Command\s+["'](.+)["']$/i
      );
      if (powershellCommand) return powershellCommand[1].trim();
      const cmdCommand = segment.match(/^cmd(?:\.exe)?\s+\/c\s+["']?(.+?)["']?$/i);
      return (cmdCommand?.[1] || segment).trim();
    })
    .filter(Boolean);
}

function hasAuditableCommand(command: string, pattern: RegExp): boolean {
  return auditableCommandSegments(command).some((segment) => pattern.test(segment));
}

function hasAuditableDirectPythonTest(
  command: string,
  output: string,
  commandPassed: boolean
): boolean {
  return (
    commandPassed &&
    UNITTEST_SUCCESS_OUTPUT.test(output) &&
    auditableCommandSegments(command).some((segment) => DIRECT_PYTHON_SCRIPT.test(segment))
  );
}

function commandFromTrace(step: TraceStep): string | undefined {
  const input = step.toolInput;
  if (!input || typeof input !== 'object') return undefined;
  for (const key of ['command', 'cmd', 'script']) {
    const value = input[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

function parseGuiStartupVerification(
  step: TraceStep,
  output: string,
  startupStep?: TraceStep
): {
  eligible: boolean;
  operationSuccess: boolean;
  screenshotPath?: string;
  screenshotHash?: string;
  trustedGuiServer: boolean;
  freshCapture: boolean;
  capturedAt?: number;
  attestationReason?: string;
  startupTraceStepId?: string;
  question: string;
} | null {
  if (step.toolName !== BUNDLED_GUI_VERIFY_TOOL_NAME) return null;
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(output) as Record<string, unknown>;
  } catch {
    // A malformed visual result remains explicit failed evidence below.
  }
  const inputQuestion =
    step.toolInput && typeof step.toolInput.question === 'string' ? step.toolInput.question : '';
  const question = typeof parsed.question === 'string' ? parsed.question : inputQuestion;
  const screenshotPath =
    typeof parsed.screenshot_path === 'string' && parsed.screenshot_path.trim()
      ? parsed.screenshot_path.trim()
      : undefined;
  const attestation = verifyGuiVisionAttestation({
    toolName: step.toolName,
    trustedBuiltinTool: step.toolProvenance?.trustedBuiltin === true,
    output: parsed,
    traceTimestamp: step.timestamp,
    startupTimestamp: startupStep?.timestamp,
  });
  return {
    eligible:
      /(?:阿拉丁|aladdin)/i.test(question) &&
      /(?:可见|visible|显示)/i.test(question) &&
      /(?:(?:没有|不是|无|非).{0,4}黑屏|not\s+(?:a\s+)?(?:black|blank)\s*screen|without\s+(?:a\s+)?(?:black|blank)\s*screen|non[- ]black\s*screen)/i.test(
        question
      ),
    operationSuccess: parsed.operationSuccess === true,
    screenshotPath,
    screenshotHash: attestation.screenshotHash,
    trustedGuiServer: attestation.trusted,
    freshCapture: attestation.freshCapture === true,
    capturedAt: attestation.capturedAt,
    attestationReason: attestation.reason,
    startupTraceStepId: startupStep?.id,
    question,
  };
}

export function collectGoalEvidenceFromTrace(
  traceSteps: readonly TraceStep[]
): AddGoalEvidenceInput[] {
  const completedTraceSteps = traceSteps.filter(
    (step) => step.type === 'tool_call' && ['completed', 'error'].includes(step.status)
  );
  return completedTraceSteps.flatMap((step, stepIndex) => {
    const command = commandFromTrace(step);
    const output = (step.toolOutput || '').slice(0, 12_000);
    const commandPassed = step.status === 'completed' && !step.isError;
    const startupStep = completedTraceSteps
      .slice(0, stepIndex)
      .reverse()
      .find((candidate) => {
        const candidateCommand = commandFromTrace(candidate);
        return (
          candidate.status === 'completed' &&
          !candidate.isError &&
          Boolean(candidateCommand && hasAuditableCommand(candidateCommand, STARTUP_COMMAND))
        );
      });
    const guiStartupVerification = parseGuiStartupVerification(step, output, startupStep);
    const screenshotHash = guiStartupVerification?.screenshotHash;
    const kinds = new Set<AddGoalEvidenceInput['kind']>();
    if (
      command &&
      (hasAuditableCommand(command, VALIDATION_COMMAND) ||
        hasAuditableDirectPythonTest(command, output, commandPassed))
    ) {
      kinds.add('test_result');
    }
    if (command && hasAuditableCommand(command, STARTUP_COMMAND)) kinds.add('startup_result');
    if (guiStartupVerification) kinds.add('startup_result');
    if (command && hasAuditableCommand(command, ARTIFACT_CHECK_COMMAND)) kinds.add('artifact');
    if (kinds.size === 0) kinds.add('runtime_trace');
    const source = guiStartupVerification
      ? `${step.toolName || 'gui_verify_vision'}:${
          guiStartupVerification.screenshotPath || 'missing-screenshot'
        }`
      : command || step.toolName || step.title;
    const explicitlySideEffecting =
      WRITE_TOOL.test(step.toolName || '') ||
      Boolean(
        command &&
        (SIDE_EFFECT_COMMAND.test(command) ||
          /[<>]/.test(command) ||
          hasAuditableCommand(command, BUILD_COMMAND))
      );
    const explicitlyReadOnly =
      READ_ONLY_TOOL.test(step.toolName || '') ||
      Boolean(guiStartupVerification) ||
      Boolean(
        command &&
        !hasAuditableCommand(command, BUILD_COMMAND) &&
        (hasAuditableCommand(command, VALIDATION_COMMAND) ||
          hasAuditableCommand(command, ARTIFACT_CHECK_COMMAND))
      );
    const sideEffecting = explicitlySideEffecting || !explicitlyReadOnly;
    const idempotent = explicitlyReadOnly && !explicitlySideEffecting;
    return [...kinds].map((kind) => {
      const skipped = /(?:\bskipped?\b|跳过)/i.test(output);
      const failureComparableOutput = output.replace(/\b0+\s+fail(?:ed|ures?)\b/gi, '');
      const failedOutput = /(?:\b[1-9]\d*\s+failed\b|\bfail(?:ed|ure)?\b|失败)/i.test(
        failureComparableOutput
      );
      const artifactMissing =
        kind === 'artifact' && /(?:^|\s)(?:false|不存在|not found|missing)(?:\s|$)/i.test(output);
      const basePassed = commandPassed && !failedOutput && !skipped && !artifactMissing;
      const passed =
        kind !== 'startup_result'
          ? basePassed
          : guiStartupVerification
            ? basePassed &&
              guiStartupVerification.eligible &&
              guiStartupVerification.operationSuccess &&
              guiStartupVerification.trustedGuiServer &&
              guiStartupVerification.freshCapture &&
              Boolean(screenshotHash)
            : undefined;
      return {
        kind,
        summary: `${step.title}: ${passed === undefined ? '等待真实视觉验收' : passed ? '成功' : '失败'}`,
        source,
        passed,
        hash:
          kind === 'startup_result' && guiStartupVerification && screenshotHash
            ? screenshotHash
            : createHash('sha256').update(`${kind}\n${source}\n${output}`).digest('hex'),
        metadata: {
          traceStepId: step.id,
          output,
          timestamp: step.timestamp,
          exitCode: commandPassed ? 0 : 1,
          skipped,
          sideEffecting,
          idempotent,
          ...(kind === 'startup_result' && guiStartupVerification
            ? {
                rendererVisible:
                  guiStartupVerification.eligible && guiStartupVerification.operationSuccess,
                blackScreen:
                  guiStartupVerification.eligible && guiStartupVerification.operationSuccess
                    ? false
                    : undefined,
                visualVerifier: 'gui_verify_vision',
                screenshotPath: guiStartupVerification.screenshotPath,
                screenshotExists:
                  guiStartupVerification.trustedGuiServer && Boolean(screenshotHash),
                screenshotHash,
                trustedGuiServer: guiStartupVerification.trustedGuiServer,
                freshCapture: guiStartupVerification.freshCapture,
                capturedAt: guiStartupVerification.capturedAt,
                attestationReason: guiStartupVerification.attestationReason,
                startupTraceStepId: guiStartupVerification.startupTraceStepId,
                visualQuestion: guiStartupVerification.question,
              }
            : {}),
          ...(kind === 'artifact' ? { exists: !artifactMissing } : {}),
        },
      } satisfies AddGoalEvidenceInput;
    });
  });
}
