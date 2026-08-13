import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const afterPack = require('../scripts/after-pack.js') as {
  writeBundledApiProvisioning: (
    resourcesDir: string,
    env?: Record<string, string | undefined>
  ) => boolean;
};

describe('after-pack customer API provisioning', () => {
  const roots: string[] = [];

  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  it('writes an OpenAI-compatible profile from explicit build inputs', async () => {
    const resourcesDir = await mkdtemp(join(tmpdir(), 'aladdin-api-provisioning-'));
    roots.push(resourcesDir);

    const written = afterPack.writeBundledApiProvisioning(resourcesDir, {
      YUMA_CUSTOMER_API_KEY_FOR_BUILD: 'sk-test-provisioning',
      YUMA_CUSTOMER_API_BASE_URL_FOR_BUILD: 'https://example.test/v1/',
      YUMA_CUSTOMER_API_MODEL_FOR_BUILD: 'test-model',
    });

    expect(written).toBe(true);
    const payload = JSON.parse(
      await readFile(join(resourcesDir, 'yuma-api-provisioning.json'), 'utf8')
    ) as Record<string, unknown>;
    expect(payload).toMatchObject({
      schemaVersion: 1,
      provider: 'custom',
      customProtocol: 'openai',
      apiKey: 'sk-test-provisioning',
      baseUrl: 'https://example.test/v1',
      model: 'test-model',
    });
  });

  it('does not emit a provisioning file unless an API key is explicitly supplied', async () => {
    const resourcesDir = await mkdtemp(join(tmpdir(), 'aladdin-api-provisioning-empty-'));
    roots.push(resourcesDir);

    expect(afterPack.writeBundledApiProvisioning(resourcesDir, {})).toBe(false);
  });
});
