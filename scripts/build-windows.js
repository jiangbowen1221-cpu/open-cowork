#!/usr/bin/env node

const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { writeLegacyCleanupArtifacts } = require('./build-windows-artifacts');

const PROJECT_ROOT = path.join(__dirname, '..');
const CACHE_ROOT = path.resolve(
  process.env.YUMA_AGENT_BUILD_ROOT || path.join(PROJECT_ROOT, '.build-cache')
);

const DIRS = {
  root: CACHE_ROOT,
  temp: path.join(CACHE_ROOT, 'temp'),
  appDataRoaming: path.join(CACHE_ROOT, 'appdata', 'Roaming'),
  appDataLocal: path.join(CACHE_ROOT, 'appdata', 'Local'),
  electronCache: path.join(CACHE_ROOT, 'electron'),
  electronBuilderCache: path.join(CACHE_ROOT, 'electron-builder'),
  npmCache: path.join(CACHE_ROOT, 'npm-cache'),
};
const LOCAL_ELECTRON_DIST = path.join(PROJECT_ROOT, 'node_modules', 'electron', 'dist');
const RELEASE_DIR = path.resolve(
  process.env.YUMA_RELEASE_DIR || path.join(PROJECT_ROOT, 'release')
);

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function resolveNpmCommand() {
  if (process.platform === 'win32') {
    return 'npm.cmd';
  }
  return 'npm';
}

function shellQuoteConfigValue(value) {
  const normalized = String(value);
  return /\s/.test(normalized) ? `"${normalized.replace(/"/g, '\\"')}"` : normalized;
}

function toPowerShellLiteral(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function isValidZipArchive(zipPath, requiredEntry) {
  const inspectScript = [
    '$ErrorActionPreference = "Stop"',
    'Add-Type -AssemblyName System.IO.Compression.FileSystem',
    `$zip = ${toPowerShellLiteral(zipPath)}`,
    `$requiredEntry = ${toPowerShellLiteral(requiredEntry)}`,
    '$archive = [System.IO.Compression.ZipFile]::OpenRead($zip)',
    'try {',
    '  if ($archive.Entries.Count -le 0) { exit 2 }',
    '  $match = $archive.Entries | Where-Object { $_.FullName -eq $requiredEntry } | Select-Object -First 1',
    '  if (-not $match) { exit 3 }',
    '} finally {',
    '  $archive.Dispose()',
    '}',
  ].join('; ');

  const result = spawnSync('powershell.exe', ['-NoProfile', '-Command', inspectScript], {
    stdio: 'pipe',
    encoding: 'utf8',
  });

  return result.status === 0;
}

function cleanInvalidElectronCache(electronCacheDir) {
  if (process.platform !== 'win32' || !fs.existsSync(electronCacheDir)) {
    return;
  }

  const zipFiles = fs
    .readdirSync(electronCacheDir)
    .filter((name) => /^electron-v.+-win32-.+\.zip$/i.test(name))
    .map((name) => path.join(electronCacheDir, name));

  for (const zipPath of zipFiles) {
    if (isValidZipArchive(zipPath, 'electron.exe')) {
      console.log('[build:win] Electron cache OK:', zipPath);
      continue;
    }

    console.warn('[build:win] Removing invalid Electron cache:', zipPath);
    fs.rmSync(zipPath, { force: true });
  }
}

function runChecked(command, args, options, label) {
  console.log(`[build:win] ${label}...`);
  const result = spawnSync(command, args, {
    ...options,
    encoding: 'utf8',
    stdio: 'inherit',
  });

  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`${label} failed with exit code ${result.status}`);
  }
}

function ensureElectronNativeModules(env) {
  runChecked(
    resolveNpmCommand(),
    ['run', 'rebuild'],
    {
      cwd: PROJECT_ROOT,
      env,
      shell: process.platform === 'win32',
    },
    'Rebuilding native modules for Electron runtime'
  );
}

function restoreNodeNativeModules(env) {
  const nodeEnv = { ...env };
  delete nodeEnv.npm_config_runtime;
  delete nodeEnv.npm_config_target;
  delete nodeEnv.npm_config_disturl;
  delete nodeEnv.NPM_CONFIG_RUNTIME;
  delete nodeEnv.NPM_CONFIG_TARGET;
  delete nodeEnv.NPM_CONFIG_DISTURL;

  runChecked(
    resolveNpmCommand(),
    ['rebuild', 'better-sqlite3'],
    {
      cwd: PROJECT_ROOT,
      env: nodeEnv,
      shell: process.platform === 'win32',
    },
    'Restoring native modules for the Node test runtime'
  );
}

function ensureLicenseKeypair(env) {
  runChecked(
    resolveNpmCommand(),
    ['run', 'license:ensure-keys'],
    {
      cwd: PROJECT_ROOT,
      env,
      shell: process.platform === 'win32',
    },
    'Ensuring license keypair and desktop public key are in sync'
  );
}

function findPackagedWindowsExe(appOutDir) {
  if (!fs.existsSync(appOutDir)) {
    return null;
  }

  const entries = fs.readdirSync(appOutDir, { withFileTypes: true });
  const exe = entries.find((entry) => {
    return (
      entry.isFile() &&
      entry.name.toLowerCase().endsWith('.exe') &&
      !entry.name.toLowerCase().startsWith('uninstall ')
    );
  });

  return exe ? path.join(appOutDir, exe.name) : null;
}

function verifyPackagedSmokeTest(env) {
  const appOutDir = path.join(RELEASE_DIR, 'win-unpacked');
  const exePath = findPackagedWindowsExe(appOutDir);
  if (!exePath) {
    throw new Error(`Cannot run packaged smoke test: no app exe found in ${appOutDir}`);
  }

  console.log('[build:win] Running packaged smoke test:', exePath);
  const smokeTestUserDataDir = path.join(
    DIRS.temp,
    `packaged-smoke-user-data-${process.pid}-${Date.now()}`
  );
  const result = spawnSync(exePath, ['--smoke-test'], {
    cwd: appOutDir,
    env: {
      ...env,
      YUMA_AGENT_SMOKE_TEST_USER_DATA_DIR: smokeTestUserDataDir,
    },
    encoding: 'utf8',
    timeout: 60_000,
    stdio: 'pipe',
  });

  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(
      `Packaged smoke test failed with exit code ${result.status}. Check better-sqlite3 native module ABI and logs.`
    );
  }
}

function main() {
  if (process.platform !== 'win32') {
    console.warn('[build:win] This helper is intended for Windows hosts. Skipping build.');
    process.exit(0);
  }

  Object.values(DIRS).forEach(ensureDir);

  const forwardedArgs = process.argv.slice(2);
  const builderArgs = forwardedArgs.length > 0 ? [...forwardedArgs] : ['--win', 'nsis'];
  const env = {
    ...process.env,
    APPDATA: DIRS.appDataRoaming,
    LOCALAPPDATA: DIRS.appDataLocal,
    TEMP: DIRS.temp,
    TMP: DIRS.temp,
    ELECTRON_CACHE: DIRS.electronCache,
    ELECTRON_BUILDER_CACHE: DIRS.electronBuilderCache,
    NPM_CONFIG_CACHE: DIRS.npmCache,
    npm_config_cache: DIRS.npmCache,
  };

  delete env.ELECTRON_RUN_AS_NODE;
  cleanInvalidElectronCache(DIRS.electronCache);

  const hasElectronDistOverride = builderArgs.some((arg) => arg.includes('electronDist'));
  if (!hasElectronDistOverride && fs.existsSync(LOCAL_ELECTRON_DIST)) {
    builderArgs.push(`--config.electronDist=${shellQuoteConfigValue(LOCAL_ELECTRON_DIST)}`);
  }
  const hasOutputOverride = builderArgs.some((arg) => arg.includes('directories.output'));
  if (!hasOutputOverride && process.env.YUMA_RELEASE_DIR) {
    builderArgs.push(`--config.directories.output=${RELEASE_DIR}`);
  }

  console.log('[build:win] Using cache root:', DIRS.root);
  console.log('[build:win] TEMP:', DIRS.temp);
  console.log('[build:win] APPDATA:', DIRS.appDataRoaming);
  console.log('[build:win] LOCALAPPDATA:', DIRS.appDataLocal);
  console.log('[build:win] ELECTRON_CACHE:', DIRS.electronCache);
  console.log('[build:win] ELECTRON_BUILDER_CACHE:', DIRS.electronBuilderCache);
  console.log('[build:win] NPM_CONFIG_CACHE:', DIRS.npmCache);
  if (builderArgs.some((arg) => arg.includes('electronDist'))) {
    console.log('[build:win] electronDist:', LOCAL_ELECTRON_DIST);
  }
  console.log('[build:win] Running build with args:', builderArgs.join(' '));

  try {
    ensureLicenseKeypair(env);
    ensureElectronNativeModules(env);
  } catch (error) {
    console.error('[build:win] Failed to prepare Windows build prerequisites:', error.message);
    process.exit(1);
  }

  const child = spawn(resolveNpmCommand(), ['run', 'build', '--', ...builderArgs], {
    cwd: PROJECT_ROOT,
    env,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });

  child.on('exit', (code, signal) => {
    let exitCode = code ?? 1;
    try {
      if (signal) {
        console.error(`[build:win] Build terminated by signal: ${signal}`);
        exitCode = 1;
      } else if (code === 0) {
        verifyPackagedSmokeTest(env);
        const copiedPaths = writeLegacyCleanupArtifacts({
          projectRoot: PROJECT_ROOT,
          outputDir: RELEASE_DIR,
        });
        copiedPaths.forEach((copiedPath) => {
          console.log('[build:win] Added legacy cleanup helper:', copiedPath);
        });
      }
    } catch (error) {
      console.error('[build:win] Failed to finalize Windows build:', error.message);
      exitCode = 1;
    } finally {
      try {
        restoreNodeNativeModules(env);
      } catch (error) {
        console.error('[build:win] Failed to restore Node native modules:', error.message);
        exitCode = 1;
      }
    }
    process.exit(exitCode);
  });

  child.on('error', (error) => {
    console.error('[build:win] Failed to start build:', error.message);
    process.exit(1);
  });
}

if (require.main === module) {
  main();
}

module.exports = { shellQuoteConfigValue };
