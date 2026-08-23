import { spawn, type ChildProcess } from 'node:child_process';
import type { AppConfig } from '../config/config-store';
import {
  buildHarnessChildEnvironment,
  resolveHarnessPermissionMode,
  resolveHarnessRuntime,
  validateHarnessWorkingDirectory,
} from './harness-runtime';
import { redactHarnessDiagnostic } from './harness-agent-engine';
import { getActiveHarnessMcpBridge, type HarnessMcpLease } from './harness-mcp-bridge';

const LOOPBACK_HOST = '127.0.0.1';
const START_TIMEOUT_MS = 90_000;
const STOP_TIMEOUT_MS = 5_000;
const MAX_DIAGNOSTIC_CHARS = 100_000;

export type HarnessWebState = 'stopped' | 'starting' | 'running' | 'error';

export interface HarnessWebStatus {
  state: HarnessWebState;
  running: boolean;
  url?: string;
  port?: number;
  pid?: number;
  error?: string;
}

interface HarnessWebServiceDependencies {
  getConfig: () => AppConfig;
  getPermissionMode: () => 'guided' | 'full_access';
  getWorkingDirectory: () => string | undefined;
  spawnProcess?: typeof spawn;
  fetchPage?: typeof fetch;
  startTimeoutMs?: number;
}

function appendBounded(current: string, chunk: Buffer | string): string {
  return (current + chunk.toString()).slice(-MAX_DIAGNOSTIC_CHARS);
}

function safeLoopbackUrl(candidate: string): { url: string; port: number } | null {
  try {
    const parsed = new URL(candidate.trim());
    const port = Number.parseInt(parsed.port, 10);
    if (
      parsed.protocol !== 'http:' ||
      parsed.hostname !== LOOPBACK_HOST ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65_535
    ) {
      return null;
    }
    return { url: `http://${LOOPBACK_HOST}:${port}/`, port };
  } catch {
    return null;
  }
}

function processStopped(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

function waitForExit(child: ChildProcess, timeoutMs: number): Promise<boolean> {
  if (processStopped(child)) return Promise.resolve(true);
  return Promise.race([
    new Promise<boolean>((resolveExit) => child.once('exit', () => resolveExit(true))),
    new Promise<boolean>((resolveTimeout) =>
      setTimeout(() => resolveTimeout(false), timeoutMs).unref()
    ),
  ]);
}

export class HarnessWebService {
  private readonly spawnProcess: typeof spawn;
  private readonly fetchPage: typeof fetch;
  private readonly startTimeoutMs: number;
  private child?: ChildProcess;
  private bridgeLease?: HarnessMcpLease;
  private startPromise?: Promise<HarnessWebStatus>;
  private stopping = false;
  private readonly cancelledChildren = new WeakSet<ChildProcess>();
  private status: HarnessWebStatus = { state: 'stopped', running: false };

  constructor(private readonly deps: HarnessWebServiceDependencies) {
    this.spawnProcess = deps.spawnProcess ?? spawn;
    this.fetchPage = deps.fetchPage ?? fetch;
    this.startTimeoutMs = deps.startTimeoutMs ?? START_TIMEOUT_MS;
  }

  getStatus(): HarnessWebStatus {
    return { ...this.status };
  }

  start(): Promise<HarnessWebStatus> {
    if (this.status.state === 'running' && this.child && !processStopped(this.child)) {
      return Promise.resolve(this.getStatus());
    }
    if (this.startPromise) return this.startPromise;
    this.startPromise = this.startInternal().finally(() => {
      this.startPromise = undefined;
    });
    return this.startPromise;
  }

  async stop(): Promise<HarnessWebStatus> {
    const child = this.child;
    this.stopping = true;
    if (child) this.cancelledChildren.add(child);
    try {
      if (child && !processStopped(child)) {
        const gracefulExit = waitForExit(child, STOP_TIMEOUT_MS);
        child.kill('SIGTERM');
        if (!(await gracefulExit)) {
          const forcedExit = waitForExit(child, STOP_TIMEOUT_MS);
          child.kill('SIGKILL');
          await forcedExit;
        }
      }
    } finally {
      if (this.child === child) this.child = undefined;
      this.bridgeLease?.revoke();
      this.bridgeLease = undefined;
      this.status = { state: 'stopped', running: false };
      this.stopping = false;
    }
    return this.getStatus();
  }

  stopImmediately(): void {
    this.stopping = true;
    if (this.child) this.cancelledChildren.add(this.child);
    if (this.child && !processStopped(this.child)) this.child.kill('SIGKILL');
    this.bridgeLease?.revoke();
    this.bridgeLease = undefined;
    this.child = undefined;
    this.status = { state: 'stopped', running: false };
  }

  private async startInternal(): Promise<HarnessWebStatus> {
    const config = this.deps.getConfig();
    const runtime = resolveHarnessRuntime(config.harnessRuntime);
    const cwd = validateHarnessWorkingDirectory(
      this.deps.getWorkingDirectory() || runtime.repoPath
    );
    const permissionMode = resolveHarnessPermissionMode(
      config.harnessRuntime.permissionMode,
      this.deps.getPermissionMode()
    );
    const bridgeLease = getActiveHarnessMcpBridge()?.createLease();
    this.bridgeLease = bridgeLease;
    const child = this.spawnProcess(
      process.execPath,
      [
        ...(runtime.loaderPath ? ['--import', runtime.loaderPath] : []),
        runtime.cliPath,
        'web',
        ...(bridgeLease ? ['--patch', bridgeLease.patchPath] : []),
        '--host',
        LOOPBACK_HOST,
        '--port',
        '0',
      ],
      {
        cwd,
        env: buildHarnessChildEnvironment({
          homePath: runtime.homePath,
          tsconfigPath: runtime.tsconfigPath,
          permissionMode,
          electronProcess: Boolean(process.versions.electron),
          extra: bridgeLease?.env,
        }),
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      }
    );
    this.child = child;
    this.stopping = false;
    this.status = {
      state: 'starting',
      running: false,
      ...(child.pid ? { pid: child.pid } : {}),
    };

    let stdout = '';
    let stderr = '';
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string | Buffer) => {
      stdout = appendBounded(stdout, chunk);
    });
    child.stderr?.on('data', (chunk: string | Buffer) => {
      stderr = appendBounded(stderr, chunk);
    });
    child.once('close', (code, signal) => {
      if (this.child !== child) return;
      this.child = undefined;
      this.bridgeLease?.revoke();
      this.bridgeLease = undefined;
      if (this.stopping || this.cancelledChildren.has(child)) return;
      const detail = redactHarnessDiagnostic(stderr.trim() || stdout.trim()).slice(-4_000);
      this.status = {
        state: 'error',
        running: false,
        error: `DeepSeek-Harness Web 意外退出（退出码 ${code ?? 'null'}，信号 ${signal || 'none'}）：${detail || '无诊断输出'}`,
      };
    });

    try {
      const ready = await this.waitUntilReady(
        child,
        () => stdout,
        () => stderr
      );
      if (this.child !== child || processStopped(child)) {
        throw new Error('DeepSeek-Harness Web 在完成健康检查前退出。');
      }
      this.status = {
        state: 'running',
        running: true,
        url: ready.url,
        port: ready.port,
        ...(child.pid ? { pid: child.pid } : {}),
      };
      return this.getStatus();
    } catch (error) {
      if (this.cancelledChildren.has(child)) {
        return { state: 'stopped', running: false };
      }
      const message = redactHarnessDiagnostic(
        error instanceof Error ? error.message : String(error)
      );
      await this.stop();
      this.status = { state: 'error', running: false, error: message };
      throw new Error(message);
    }
  }

  private async waitUntilReady(
    child: ChildProcess,
    readStdout: () => string,
    readStderr: () => string
  ): Promise<{ url: string; port: number }> {
    const deadline = Date.now() + this.startTimeoutMs;
    while (Date.now() < deadline) {
      if (processStopped(child)) {
        const detail = redactHarnessDiagnostic(readStderr().trim() || readStdout().trim()).slice(
          -4_000
        );
        throw new Error(`DeepSeek-Harness Web 启动失败：${detail || '进程提前退出'}`);
      }
      const matches = readStdout().match(/dsh web:\s+(http:\/\/127\.0\.0\.1:\d+)/i);
      const candidate = matches?.[1] ? safeLoopbackUrl(matches[1]) : null;
      if (candidate) {
        try {
          const response = await this.fetchPage(candidate.url, {
            signal: AbortSignal.timeout(2_000),
          });
          if (response.ok) {
            const html = await response.text();
            if (/<!doctype html>/i.test(html)) return candidate;
          }
        } catch {
          // URL is known; the HTTP server is still settling.
        }
      }
      await new Promise<void>((resolveWait) => setTimeout(resolveWait, 250));
    }
    throw new Error(`DeepSeek-Harness Web 未在 ${this.startTimeoutMs}ms 内完成健康检查。`);
  }
}
