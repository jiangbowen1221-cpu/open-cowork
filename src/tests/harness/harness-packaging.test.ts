import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const prepare = require('../../../scripts/prepare-deepseek-harness-runtime.js') as {
  validateRuntime: (root: string) => string;
  PINNED_VERSION: string;
};
const afterPack = require('../../../scripts/after-pack.js') as {
  copyBundledHarnessRuntime: (projectRoot: string, resourcesDir: string) => void;
};
const temporaryRoots: string[] = [];

function makeRuntime(root: string): void {
  const packageRoot = path.join(root, 'node_modules', '@deepseek-ai', 'dsh');
  fs.mkdirSync(path.join(packageRoot, 'lib'), { recursive: true });
  fs.writeFileSync(
    path.join(packageRoot, 'package.json'),
    JSON.stringify({ name: '@deepseek-ai/dsh', version: prepare.PINNED_VERSION })
  );
  fs.writeFileSync(path.join(packageRoot, 'lib', 'bin.js'), '// fixture');
}

function temporaryRoot(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-packaging-'));
  temporaryRoots.push(root);
  return root;
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

describe('DeepSeek-Harness customer runtime packaging', () => {
  it('accepts the pinned complete runtime and rejects user credentials', () => {
    const root = temporaryRoot();
    makeRuntime(root);
    expect(prepare.validateRuntime(root)).toBe(prepare.PINNED_VERSION);
    fs.writeFileSync(path.join(root, '.credentials.yaml'), 'API_KEY=must-not-ship');
    expect(() => prepare.validateRuntime(root)).toThrow(/must not contain user configuration/i);
  });

  it('copies the staged runtime to packaged resources without credentials', () => {
    const projectRoot = temporaryRoot();
    const staged = path.join(projectRoot, '.bundle-resources', 'deepseek-harness-runtime');
    const resources = path.join(projectRoot, 'packaged-resources');
    makeRuntime(staged);

    afterPack.copyBundledHarnessRuntime(projectRoot, resources);

    expect(
      fs.existsSync(
        path.join(
          resources,
          'deepseek-harness',
          'node_modules',
          '@deepseek-ai',
          'dsh',
          'lib',
          'bin.js'
        )
      )
    ).toBe(true);
    expect(fs.existsSync(path.join(resources, 'deepseek-harness', '.credentials.yaml'))).toBe(
      false
    );
  });
});
