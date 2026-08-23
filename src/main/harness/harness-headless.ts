import { spawn, type ChildProcess } from 'node:child_process';
import type { AppConfig } from '../config/config-store';
import type { AgentRuntimeCustomTool } from '../extensions/agent-runtime-extension';
import {
  buildHarnessChildEnvironment,
  resolveHarnessPermissionMode,
  resolveHarnessRuntime,
  validateHarnessWorkingDirectory,
} from './harness-runtime';
import { redactHarnessDiagnostic } from './harness-diagnostics';
import { getActiveHarnessMcpBridge } from './harness-mcp-bridge';

const MAX_CAPTURE_CHARS = 1_000_000;

function appendBounded(current: string, chunk: Buffer | string): string {
  return (current + chunk.toString()).slice(-MAX_CAPTURE_CHARS);
}

export interface HarnessHeadlessTaskInput {
  config: AppConfig;
  cwd: string;
  prompt: string;
  permissionMode: 'workspace-write' | 'danger-full-access';
  timeoutMs: number;
  signal?: AbortSignal;
  customTools?: AgentRuntimeCustomTool[];
  bridge?: boolean;
  onChild?: (child: ChildProcess | null) => void;
  spawnProcess?: typeof spawn;
}

export interface HarnessOneShotOptions {
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
  cwd?: string;
}

export interface HarnessOneShotResult {
  text: string;
  hasThinking: false;
  durationMs: number;
}

export async function runHarnessHeadlessTask(input: HarnessHeadlessTaskInput): Promise<string> {
  const runtime = resolveHarnessRuntime(input.config.harnessRuntime);
  const cwd = validateHarnessWorkingDirectory(input.cwd);
  const bridge = input.bridge === false ? null : getActiveHarnessMcpBridge();
  const lease = bridge?.createLease(input.customTools || [], input.timeoutMs + 60_000);
  const args = [
    ...(runtime.loaderPath ? ['--import', runtime.loaderPath] : []),
    runtime.cliPath,
    '--profile',
    'headless',
    ...(lease ? ['--patch', lease.patchPath] : []),
    input.prompt,
  ];
  const spawnProcess = input.spawnProcess || spawn;

  try {
    return await new Promise<string>((resolveOutput, reject) => {
      if (input.signal?.aborted) {
        reject(new Error('DeepSeek-Harness request aborted'));
        return;
      }
      const child = spawnProcess(process.execPath, args, {
        cwd,
        env: buildHarnessChildEnvironment({
          homePath: runtime.homePath,
          tsconfigPath: runtime.tsconfigPath,
          permissionMode: input.permissionMode,
          electronProcess: Boolean(process.versions.electron),
          extra: lease?.env,
        }),
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      input.onChild?.(child);
      let stdout = '';
      let stderr = '';
      let timedOut = false;
      let aborted = false;
      let settled = false;
      child.stdout?.setEncoding('utf8');
      child.stderr?.setEncoding('utf8');
      child.stdout?.on('data', (chunk: string | Buffer) => {
        stdout = appendBounded(stdout, chunk);
      });
      child.stderr?.on('data', (chunk: string | Buffer) => {
        stderr = appendBounded(stderr, chunk);
      });
      const terminate = () => {
        if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
        const forceTimer = setTimeout(() => {
          if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
        }, 5_000);
        forceTimer.unref();
      };
      const abortListener = () => {
        aborted = true;
        terminate();
      };
      input.signal?.addEventListener('abort', abortListener, { once: true });
      const timer = setTimeout(() => {
        timedOut = true;
        terminate();
      }, input.timeoutMs);
      timer.unref();
      const cleanup = () => {
        clearTimeout(timer);
        input.signal?.removeEventListener('abort', abortListener);
        input.onChild?.(null);
      };
      child.once('error', (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      });
      child.once('close', (code, signal) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (aborted) {
          reject(new Error('DeepSeek-Harness request aborted'));
          return;
        }
        if (timedOut) {
          reject(new Error(`DeepSeek-Harness request timed out after ${input.timeoutMs}ms`));
          return;
        }
        if (code !== 0) {
          const detail = redactHarnessDiagnostic(stderr.trim() || stdout.trim()).slice(-4_000);
          reject(
            new Error(
              `DeepSeek-Harness 进程失败（退出码 ${code ?? 'null'}，信号 ${signal || 'none'}）：${detail || '无诊断输出'}`
            )
          );
          return;
        }
        resolveOutput(stdout);
      });
    });
  } finally {
    lease?.revoke();
  }
}

export async function runHarnessOneShot(
  prompt: string,
  systemPrompt: string,
  config: AppConfig,
  options: HarnessOneShotOptions = {}
): Promise<HarnessOneShotResult> {
  const startedAt = Date.now();
  const runtime = resolveHarnessRuntime(config.harnessRuntime);
  const contextualPrompt = [
    '<open_cowork_internal_role>',
    systemPrompt.trim(),
    '</open_cowork_internal_role>',
    '<open_cowork_internal_task>',
    prompt.trim(),
    '</open_cowork_internal_task>',
    'Follow the requested output format exactly. Return only the final answer for this internal task.',
  ].join('\n\n');
  const text = await runHarnessHeadlessTask({
    config,
    cwd: options.cwd || runtime.repoPath,
    prompt: contextualPrompt,
    permissionMode: resolveHarnessPermissionMode(config.harnessRuntime.permissionMode, 'guided'),
    timeoutMs: options.timeoutMs || config.harnessRuntime.timeoutMs,
    signal: options.signal,
    bridge: false,
  });
  return { text: text.trim(), hasThinking: false, durationMs: Date.now() - startedAt };
}
