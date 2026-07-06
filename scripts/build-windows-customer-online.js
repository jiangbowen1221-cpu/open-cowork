#!/usr/bin/env node

const { spawn } = require('node:child_process');
const path = require('node:path');

const PROJECT_ROOT = path.join(__dirname, '..');

function normalizeServerUrl(rawValue) {
  const value = String(rawValue || '').trim().replace(/\/+$/, '');
  if (!value) {
    throw new Error(
      'Missing online license server URL. Usage: npm run build:win:customer:online -- https://license.example.com'
    );
  }

  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`Invalid online license server URL: ${value}`);
  }

  const isLocalhost =
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '::1';
  if (parsed.protocol !== 'https:' && !isLocalhost) {
    throw new Error('Online customer packages must use an HTTPS license server URL.');
  }

  return parsed.toString().replace(/\/+$/, '');
}

function main() {
  const rawUrl =
    process.argv[2] ||
    process.env.YUMA_LICENSE_SERVER_URL_FOR_BUILD ||
    process.env.YUMA_LICENSE_SERVER_URL;
  const serverUrl = normalizeServerUrl(rawUrl);

  console.log('[build:win:customer:online] Building online-controlled customer package...');
  console.log(`[build:win:customer:online] License server URL: ${serverUrl}`);

  const child = spawn(
    process.execPath,
    [path.join(PROJECT_ROOT, 'scripts', 'build-windows-variant.js'), 'customer'],
    {
      cwd: PROJECT_ROOT,
      env: {
        ...process.env,
        YUMA_LICENSE_SERVER_URL_FOR_BUILD: serverUrl,
      },
      stdio: 'inherit',
    }
  );

  child.on('exit', (code, signal) => {
    if (signal) {
      console.error(`[build:win:customer:online] Build terminated by signal: ${signal}`);
      process.exit(1);
    }
    process.exit(code ?? 1);
  });

  child.on('error', (error) => {
    console.error(`[build:win:customer:online] Failed to start build: ${error.message}`);
    process.exit(1);
  });
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(`[build:win:customer:online] ${error.message}`);
    process.exit(1);
  }
}

module.exports = {
  normalizeServerUrl,
};
