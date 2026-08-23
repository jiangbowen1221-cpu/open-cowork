import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import type { ChildProcess, SpawnOptions, spawn } from 'node:child_process';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppConfig, HarnessRuntimeConfig } from '../../main/config/config-store';
import { HarnessWebService } from '../../main/harness/harness-web-service';
import { HarnessMcpBridge, setActiveHarnessMcpBridge } from '../../main/harness/harness-mcp-bridge';

const temporaryRoots: string[] = [];
const liveEnabled = process.env.RUN_HARNESS_LIVE === '1';

function temporaryRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'open-cowork-harness-web-'));
  temporaryRoots.push(root);
  return root;
}

function runtimeFixture(): { config: AppConfig; repoPath: string; homePath: string } {
  const root = temporaryRoot();
  const repoPath = join(root, 'repo');
  const homePath = join(root, 'home');
  mkdirSync(join(repoPath, 'apps', 'cli', 'src'), { recursive: true });
  mkdirSync(join(repoPath, 'node_modules', 'tsx'), { recursive: true });
  mkdirSync(homePath, { recursive: true });
  writeFileSync(join(repoPath, 'package.json'), '{"name":"fixture"}');
  writeFileSync(join(repoPath, 'apps', 'cli', 'src', 'bin.ts'), '');
  writeFileSync(
    join(repoPath, 'node_modules', 'tsx', 'package.json'),
    '{"name":"tsx","exports":{"./esm":"./esm.mjs"}}'
  );
  writeFileSync(join(repoPath, 'node_modules', 'tsx', 'esm.mjs'), '');
  writeFileSync(join(homePath, 'settings.yaml'), 'provider: fixture');
  writeFileSync(join(homePath, '.credentials.yaml'), 'API_KEY: fixture-secret');
  const harnessRuntime: HarnessRuntimeConfig = {
    repoPath,
    homePath,
    permissionMode: 'inherit',
    timeoutMs: 300_000,
  };
  return { config: { harnessRuntime } as AppConfig, repoPath, homePath };
}

class FakeChild extends EventEmitter {
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly pid = 43_210;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  killed = false;

  kill(signal: NodeJS.Signals = 'SIGTERM'): boolean {
    if (this.exitCode !== null || this.signalCode !== null) return false;
    this.killed = true;
    this.signalCode = signal;
    queueMicrotask(() => {
      this.emit('exit', null, signal);
      this.emit('close', null, signal);
    });
    return true;
  }
}

afterEach(() => {
  setActiveHarnessMcpBridge(null);
  vi.restoreAllMocks();
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('HarnessWebService', () => {
  it('starts the official Web profile on an OS-assigned loopback port and stops it', async () => {
    const fixture = runtimeFixture();
    const child = new FakeChild();
    let invocation: { command: string; args: readonly string[]; options: SpawnOptions } | undefined;
    const spawnProcess = vi.fn(
      (command: string, args: readonly string[], options: SpawnOptions) => {
        invocation = { command, args, options };
        return child as unknown as ChildProcess;
      }
    );
    const fetchPage = vi.fn(async () => new Response('<!doctype html><html></html>'));
    const service = new HarnessWebService({
      getConfig: () => fixture.config,
      getPermissionMode: () => 'guided',
      getWorkingDirectory: () => fixture.repoPath,
      spawnProcess: spawnProcess as unknown as typeof spawn,
      fetchPage,
      startTimeoutMs: 2_000,
    });

    queueMicrotask(() => child.stdout.write('dsh web: http://127.0.0.1:43123\n'));
    const status = await service.start();

    expect(status).toMatchObject({
      state: 'running',
      running: true,
      url: 'http://127.0.0.1:43123/',
      port: 43_123,
      pid: 43_210,
    });
    expect(spawnProcess).toHaveBeenCalledTimes(1);
    expect(invocation?.args).toEqual(
      expect.arrayContaining(['web', '--host', '127.0.0.1', '--port', '0'])
    );
    expect(invocation?.options).toMatchObject({
      cwd: fixture.repoPath,
      windowsHide: true,
      env: expect.objectContaining({
        DSH_HOME: fixture.homePath,
        DSH_PERMISSION_MODE: 'workspace-write',
      }),
    });
    expect(await service.start()).toEqual(status);
    expect(spawnProcess).toHaveBeenCalledTimes(1);
    expect(await service.stop()).toEqual({ state: 'stopped', running: false });
    expect(child.killed).toBe(true);
  });

  it('does not accept a non-loopback URL announced by the child process', async () => {
    const fixture = runtimeFixture();
    const child = new FakeChild();
    const service = new HarnessWebService({
      getConfig: () => fixture.config,
      getPermissionMode: () => 'full_access',
      getWorkingDirectory: () => fixture.repoPath,
      spawnProcess: (() => child as unknown as ChildProcess) as typeof spawn,
      fetchPage: vi.fn(async () => new Response('<!doctype html><html></html>')),
      startTimeoutMs: 50,
    });

    queueMicrotask(() => child.stdout.write('dsh web: http://192.0.2.10:43123\n'));
    await expect(service.start()).rejects.toThrow('健康检查');
    expect(service.getStatus()).toMatchObject({ state: 'error', running: false });
    expect(child.killed).toBe(true);
  });

  it('can be stopped while the Web profile is still starting', async () => {
    const fixture = runtimeFixture();
    const child = new FakeChild();
    const service = new HarnessWebService({
      getConfig: () => fixture.config,
      getPermissionMode: () => 'guided',
      getWorkingDirectory: () => fixture.repoPath,
      spawnProcess: (() => child as unknown as ChildProcess) as typeof spawn,
      fetchPage: vi.fn(async () => new Response('<!doctype html><html></html>')),
      startTimeoutMs: 2_000,
    });

    const starting = service.start();
    expect(service.getStatus().state).toBe('starting');
    await service.stop();
    expect(await starting).toEqual({ state: 'stopped', running: false });
    expect(service.getStatus()).toEqual({ state: 'stopped', running: false });
  });

  it.runIf(liveEnabled)(
    'starts and stops the real official Web profile without leaving the port open',
    async () => {
      const repoPath = process.env.DEEPSEEK_HARNESS_REPO || '';
      const homePath = process.env.DSH_HOME || '';
      const workingDirectory = process.env.HARNESS_LIVE_WORKDIR || repoPath;
      expect(repoPath).not.toBe('');
      expect(homePath).not.toBe('');
      const harnessRuntime: HarnessRuntimeConfig = {
        repoPath,
        homePath,
        permissionMode: 'workspace-write',
        timeoutMs: 300_000,
      };
      const bridge = new HarnessMcpBridge({
        mcpManager: { getTools: () => [], callTool: vi.fn() },
      });
      await bridge.start(homePath);
      setActiveHarnessMcpBridge(bridge);
      const service = new HarnessWebService({
        getConfig: () => ({ harnessRuntime }) as AppConfig,
        getPermissionMode: () => 'guided',
        getWorkingDirectory: () => workingDirectory,
      });

      try {
        const running = await service.start();
        expect(running).toMatchObject({ state: 'running', running: true });
        expect(running.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
        const response = await fetch(running.url!);
        expect(response.ok).toBe(true);
        expect(await response.text()).toMatch(/<!doctype html>/i);

        expect(await service.stop()).toEqual({ state: 'stopped', running: false });
        await expect(fetch(running.url!, { signal: AbortSignal.timeout(2_000) })).rejects.toThrow();
      } finally {
        await service.stop();
        setActiveHarnessMcpBridge(null);
        await bridge.stop();
      }
    },
    120_000
  );
});
