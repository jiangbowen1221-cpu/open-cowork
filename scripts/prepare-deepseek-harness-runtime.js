#!/usr/bin/env node

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PROJECT_ROOT = path.join(__dirname, '..');
const STAGING_ROOT = path.join(PROJECT_ROOT, '.bundle-resources', 'deepseek-harness-runtime');
const PINNED_VERSION = '0.1.0-rc.7';

function packagePath(root) {
  return path.join(root, 'node_modules', '@deepseek-ai', 'dsh', 'package.json');
}

function cliPath(root) {
  return path.join(root, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js');
}

function validateRuntime(root) {
  if (!fs.existsSync(packagePath(root)) || !fs.existsSync(cliPath(root))) {
    throw new Error(`DeepSeek-Harness runtime is incomplete: ${root}`);
  }
  const manifest = JSON.parse(fs.readFileSync(packagePath(root), 'utf8'));
  if (manifest.version !== PINNED_VERSION) {
    throw new Error(
      `DeepSeek-Harness version mismatch: expected ${PINNED_VERSION}, got ${manifest.version}`
    );
  }
  for (const secretName of ['.credentials.yaml', '.env', 'settings.yaml']) {
    if (fs.existsSync(path.join(root, secretName))) {
      throw new Error(`Runtime staging must not contain user configuration: ${secretName}`);
    }
  }
  return manifest.version;
}

function installRuntime(target) {
  const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const result = spawnSync(
    npmCommand,
    [
      'install',
      '--prefix',
      target,
      `@deepseek-ai/dsh@${PINNED_VERSION}`,
      '--omit=dev',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
    ],
    { cwd: PROJECT_ROOT, stdio: 'inherit', shell: process.platform === 'win32' }
  );
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`npm install @deepseek-ai/dsh failed with exit code ${result.status}`);
  }
}

function copyRuntime(source, destination) {
  if (process.platform === 'win32') {
    const result = spawnSync(
      'robocopy.exe',
      [
        source,
        destination,
        '/E',
        '/COPY:DAT',
        '/DCOPY:DAT',
        '/R:2',
        '/W:1',
        '/NFL',
        '/NDL',
        '/NJH',
        '/NJS',
        '/NP',
      ],
      { encoding: 'utf8', windowsHide: true }
    );
    if (result.error || result.status === null || result.status >= 8) {
      throw (
        result.error ||
        new Error(
          `Robocopy failed with code ${result.status}: ${result.stderr || result.stdout || ''}`
        )
      );
    }
    return;
  }
  fs.cpSync(source, destination, { recursive: true, force: true });
}

function main() {
  const explicitSource = (process.env.YUMA_HARNESS_RUNTIME_SOURCE || '').trim();
  const siblingSource = path.resolve(PROJECT_ROOT, '..', 'runtime', 'dsh-npm');
  const source = explicitSource || (fs.existsSync(cliPath(siblingSource)) ? siblingSource : '');

  if (source) {
    const resolvedSource = path.resolve(source);
    validateRuntime(resolvedSource);
    const resolvedStage = path.resolve(STAGING_ROOT);
    const allowedStageParent = path.resolve(PROJECT_ROOT, '.bundle-resources') + path.sep;
    if (!resolvedStage.startsWith(allowedStageParent)) {
      throw new Error(`Refusing to replace unsafe staging path: ${resolvedStage}`);
    }
    if (resolvedSource !== resolvedStage) {
      fs.rmSync(resolvedStage, { recursive: true, force: true });
      fs.mkdirSync(path.dirname(resolvedStage), { recursive: true });
      copyRuntime(resolvedSource, resolvedStage);
    }
  } else if (!fs.existsSync(cliPath(STAGING_ROOT))) {
    fs.mkdirSync(STAGING_ROOT, { recursive: true });
    installRuntime(STAGING_ROOT);
  }

  const version = validateRuntime(STAGING_ROOT);
  const manifestPath = path.join(STAGING_ROOT, 'open-cowork-runtime.json');
  fs.writeFileSync(
    manifestPath,
    `${JSON.stringify(
      {
        schemaVersion: 1,
        package: '@deepseek-ai/dsh',
        version,
        credentialsIncluded: false,
      },
      null,
      2
    )}\n`,
    'utf8'
  );
  console.log(`[prepare:harness] Staged @deepseek-ai/dsh ${version} at ${STAGING_ROOT}`);
  console.log('[prepare:harness] Credentials included: false');
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(`[prepare:harness] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

module.exports = { validateRuntime, packagePath, cliPath, PINNED_VERSION };
