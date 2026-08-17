import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppConfig, HarnessRuntimeConfig } from '../../main/config/config-store';
import { normalizeHarnessRuntimeConfig } from '../../main/config/config-store';
import { HarnessRuntimeExtension } from '../../main/harness/harness-runtime-extension';
import {
  buildHarnessChildEnvironment,
  getHarnessRuntimeStatus,
  provisionHarnessHome,
  resolveHarnessPermissionMode,
} from '../../main/harness/harness-runtime';
import {
  buildHarnessContextPrompt,
  redactHarnessDiagnostic,
} from '../../main/harness/harness-agent-engine';
import { AgentRuntimeExtensionManager } from '../../main/extensions/agent-runtime-extension-manager';
import type { Message, Session } from '../../renderer/types';

const temporaryRoots: string[] = [];

function temporaryRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'open-cowork-harness-'));
  temporaryRoots.push(root);
  return root;
}

function runtimeConfig(overrides: Partial<HarnessRuntimeConfig> = {}): HarnessRuntimeConfig {
  return {
    enabled: true,
    routing: 'code',
    repoPath: '',
    homePath: '',
    permissionMode: 'inherit',
    timeoutMs: 300_000,
    ...overrides,
  };
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('DeepSeek-Harness runtime integration', () => {
  it('normalizes unsafe and malformed persisted values', () => {
    expect(
      normalizeHarnessRuntimeConfig({
        enabled: 'yes',
        routing: 'unexpected',
        repoPath: '  C:/repo  ',
        homePath: 123,
        permissionMode: 'root',
        timeoutMs: 1,
      })
    ).toEqual({
      enabled: false,
      routing: 'code',
      repoPath: 'C:/repo',
      homePath: '',
      permissionMode: 'inherit',
      timeoutMs: 30_000,
    });
    expect(normalizeHarnessRuntimeConfig({ timeoutMs: 9_999_999 }).timeoutMs).toBe(1_800_000);
  });

  it('verifies the complete repository and credential boundary without returning secrets', () => {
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
    writeFileSync(join(homePath, '.credentials.yaml'), 'API_KEY: super-secret-value');

    const status = getHarnessRuntimeStatus(runtimeConfig({ repoPath, homePath }));
    expect(status.ready).toBe(true);
    expect(status.checks).toEqual({
      repository: true,
      dependencies: true,
      settings: true,
      credentials: true,
    });
    expect(JSON.stringify(status)).not.toContain('super-secret-value');
  });

  it('maps permissions and removes parent-process secrets from the child environment', () => {
    expect(resolveHarnessPermissionMode('inherit', 'guided')).toBe('workspace-write');
    expect(resolveHarnessPermissionMode('inherit', 'full_access')).toBe('danger-full-access');
    expect(resolveHarnessPermissionMode('workspace-write', 'full_access')).toBe('workspace-write');
    const env = buildHarnessChildEnvironment({
      base: {
        PATH: 'safe-path',
        OPENAI_API_KEY: 'sk-parent-secret',
        PRIVATE_TOKEN: 'parent-token',
      },
      homePath: 'C:/dsh-home',
      permissionMode: 'workspace-write',
    });
    expect(env.PATH).toBe('safe-path');
    expect(env.OPENAI_API_KEY).toBeUndefined();
    expect(env.PRIVATE_TOKEN).toBeUndefined();
    expect(env.DSH_HOME).toBe('C:/dsh-home');
    expect(env.DSH_PERMISSION_MODE).toBe('workspace-write');
  });

  it('provisions an isolated DSH_HOME without returning or storing the API key in status', () => {
    const homePath = join(temporaryRoot(), 'dsh-home');
    const secret = 'unit-test-secret-value';
    const result = provisionHarnessHome({
      homePath,
      baseURL: 'https://dashscope.example.test/compatible-mode/v1/',
      model: 'kimi-k2.6',
      models: ['kimi-k2.6', 'deepseek-v4-pro', 'kimi-k2.6'],
      apiKey: secret,
    });
    expect(result.models).toEqual(['kimi-k2.6', 'deepseek-v4-pro']);
    expect(result.credentialsConfigured).toBe(true);
    expect(JSON.stringify(result)).not.toContain(secret);
    expect(readFileSync(result.settingsPath, 'utf8')).toContain(
      'baseURL: "https://dashscope.example.test/compatible-mode/v1"'
    );
    expect(readFileSync(result.settingsPath, 'utf8')).not.toContain(secret);
    expect(readFileSync(result.credentialsPath, 'utf8')).toContain(secret);
  });

  it('rejects insecure remote model endpoints during provisioning', () => {
    expect(() =>
      provisionHarnessHome({
        homePath: join(temporaryRoot(), 'dsh-home'),
        baseURL: 'http://remote.example.test/v1',
        model: 'kimi-k2.6',
        apiKey: 'test-only-key',
      })
    ).toThrow('必须使用 HTTPS');
  });

  it('routes dynamically and preserves pi fallback when disabled', () => {
    let current = runtimeConfig({ enabled: false });
    const extension = new HarnessRuntimeExtension(
      () => ({ harnessRuntime: current }) as AppConfig
    );
    expect(extension.engineHints).toEqual([]);
    current = runtimeConfig({ enabled: true, routing: 'code' });
    expect(extension.engineHints).toEqual([
      { taskKind: 'code', preferredEngine: 'harness', enabled: true },
    ]);
    current = runtimeConfig({ enabled: true, routing: 'all' });
    expect(extension.engineHints.map((hint) => hint.taskKind)).toEqual(['general', 'code', 'cad']);
  });

  it('injects only safe extension context, recent history, and memory citations into the prompt', async () => {
    const manager = new AgentRuntimeExtensionManager([
      {
        name: 'memory',
        async beforeSessionRun() {
          return { promptPrefix: '<core_memory>remember cobalt</core_memory>' };
        },
      },
      {
        name: 'enterprise-knowledge',
        async beforeSessionRun() {
          return { promptPrefix: 'MUST_NOT_BE_INJECTED' };
        },
      },
    ]);
    const session = { id: 'session-1', memoryEnabled: true } as Session;
    const messages = [
      {
        id: 'm1',
        sessionId: session.id,
        role: 'user',
        content: [{ type: 'text', text: 'previous question' }],
        timestamp: 1,
      },
      {
        id: 'm2',
        sessionId: session.id,
        role: 'assistant',
        content: [{ type: 'text', text: 'previous answer' }],
        timestamp: 2,
      },
      {
        id: 'm3',
        sessionId: session.id,
        role: 'user',
        content: [{ type: 'text', text: 'current duplicate' }],
        timestamp: 3,
      },
    ] as Message[];
    const result = await manager.beforeSessionRun(
      { session, prompt: 'current task', existingMessages: messages, isColdStart: true },
      { only: ['memory'] }
    );
    const prompt = buildHarnessContextPrompt({
      prompt: 'current task',
      existingMessages: messages,
      promptPrefix: result.promptPrefix,
    });
    expect(prompt).toContain('remember cobalt');
    expect(prompt).toContain('previous question');
    expect(prompt).toContain('previous answer');
    expect(prompt).not.toContain('current duplicate');
    expect(prompt).not.toContain('MUST_NOT_BE_INJECTED');
  });

  it('redacts common credential formats from process diagnostics', () => {
    const diagnostic = redactHarnessDiagnostic(
      'api_key=super-secret authorization: Bearer bearer-value sk-abcdefghijklmnop'
    );
    expect(diagnostic).not.toContain('super-secret');
    expect(diagnostic).not.toContain('bearer-value');
    expect(diagnostic).not.toContain('sk-abcdefghijklmnop');
  });
});
