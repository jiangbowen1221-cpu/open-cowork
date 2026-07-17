import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';

import type { TraceStep } from '../../renderer/types';
import type { AddGoalEvidenceInput } from '../run/run-store';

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

const VALIDATION_COMMAND =
  /(?:^|\s)(?:npm|npx|pnpm|yarn|bun|cargo|pytest|python\s+-m\s+pytest)\b.*(?:test|vitest|lint|typecheck|build|check|audit|preflight)/i;

function commandFromTrace(step: TraceStep): string | undefined {
  const input = step.toolInput;
  if (!input || typeof input !== 'object') return undefined;
  for (const key of ['command', 'cmd', 'script']) {
    const value = input[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

export function collectGoalEvidenceFromTrace(
  traceSteps: readonly TraceStep[]
): AddGoalEvidenceInput[] {
  return traceSteps
    .filter((step) => step.type === 'tool_call' && ['completed', 'error'].includes(step.status))
    .map((step) => {
      const command = commandFromTrace(step);
      const output = (step.toolOutput || '').slice(0, 12_000);
      const passed = step.status === 'completed' && !step.isError;
      const kind = command && VALIDATION_COMMAND.test(command) ? 'test_result' : 'runtime_trace';
      const source = command || step.toolName || step.title;
      return {
        kind,
        summary: `${step.title}: ${passed ? '成功' : '失败'}`,
        source,
        passed,
        hash: createHash('sha256').update(`${source}\n${output}`).digest('hex'),
        metadata: {
          traceStepId: step.id,
          output,
          timestamp: step.timestamp,
        },
      } satisfies AddGoalEvidenceInput;
    });
}
