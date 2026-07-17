import { createRequire } from 'node:module';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const afterPack = require('../scripts/after-pack.js') as {
  copyBundledNpmRuntime: (
    projectRoot: string,
    resourcesDir: string,
    platform: string,
    arch: string
  ) => void;
};

describe('after-pack bundled npm runtime', () => {
  const roots: string[] = [];

  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  it('copies nested npm dependencies that electron-builder otherwise omits', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aladdin-after-pack-npm-'));
    roots.push(root);
    const source = join(
      root,
      'resources',
      'node',
      'win32-x64',
      'node_modules',
      'npm',
      'node_modules',
      '@npmcli',
      'config'
    );
    await mkdir(source, { recursive: true });
    await writeFile(join(source, 'index.js'), 'module.exports = true;\n', 'utf8');
    const packedResources = join(root, 'packed', 'resources');

    afterPack.copyBundledNpmRuntime(root, packedResources, 'win32', 'x64');

    await expect(
      readFile(
        join(
          packedResources,
          'node',
          'node_modules',
          'npm',
          'node_modules',
          '@npmcli',
          'config',
          'index.js'
        ),
        'utf8'
      )
    ).resolves.toContain('module.exports = true');
  });
});
