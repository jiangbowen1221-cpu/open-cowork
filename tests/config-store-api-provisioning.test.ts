import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron-store', () => {
  class MockStore<T extends Record<string, unknown>> {
    public store: Record<string, unknown>;
    public path = '/tmp/mock-config-store-api-provisioning.json';

    constructor(options: { defaults?: Record<string, unknown> }) {
      this.store = { ...(options?.defaults || {}) };
    }

    get<K extends keyof T>(key: K): T[K] {
      return this.store[key as string] as T[K];
    }

    set(key: string | Record<string, unknown>, value?: unknown): void {
      if (typeof key === 'string') {
        this.store[key] = value;
        return;
      }
      this.store = { ...this.store, ...key };
    }

    clear(): void {
      this.store = {};
    }
  }

  return { default: MockStore };
});

import { ConfigStore } from '../src/main/config/config-store';

describe('ConfigStore bundled customer API provisioning', () => {
  const roots: string[] = [];
  let originalResourcesPath: string | undefined;

  beforeEach(() => {
    originalResourcesPath = process.resourcesPath;
  });

  afterEach(async () => {
    Object.defineProperty(process, 'resourcesPath', {
      configurable: true,
      value: originalResourcesPath,
    });
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  it('imports the packaged profile into a fresh config store', async () => {
    const resourcesDir = await mkdtemp(join(tmpdir(), 'aladdin-config-provisioning-'));
    roots.push(resourcesDir);
    await writeFile(
      join(resourcesDir, 'yuma-api-provisioning.json'),
      JSON.stringify({
        schemaVersion: 1,
        provider: 'custom',
        customProtocol: 'openai',
        apiKey: 'sk-test-customer',
        baseUrl: 'https://example.test/v1',
        model: 'test-model',
      }),
      'utf8'
    );
    Object.defineProperty(process, 'resourcesPath', {
      configurable: true,
      value: resourcesDir,
    });

    const store = new ConfigStore();
    const config = store.getAll();

    expect(config.provider).toBe('custom');
    expect(config.customProtocol).toBe('openai');
    expect(config.activeProfileKey).toBe('custom:openai');
    expect(config.apiKey).toBe('sk-test-customer');
    expect(config.baseUrl).toBe('https://example.test/v1');
    expect(config.model).toBe('test-model');
    expect(store.isConfigured()).toBe(true);
  });
});
