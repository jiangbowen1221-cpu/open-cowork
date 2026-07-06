#!/usr/bin/env node

const { spawn, spawnSync } = require('node:child_process');
const path = require('node:path');

const PROJECT_ROOT = path.join(__dirname, '..');
const variant = (process.argv[2] || '').trim().toLowerCase();
const forwardedArgs = process.argv.slice(3);

if (!['internal', 'customer'].includes(variant)) {
  console.error('Usage: node scripts/build-windows-variant.js <internal|customer> [electron-builder args]');
  process.exit(1);
}

const env = { ...process.env };
if (variant === 'internal') {
  env.YUMA_AGENT_INTERNAL_BUILD = '1';
  delete env.YUMA_LICENSE_SERVER_URL_FOR_BUILD;
} else {
  delete env.YUMA_AGENT_INTERNAL_BUILD;
}

console.log(`[build:win:${variant}] Starting Windows ${variant} build...`);
if (variant === 'customer') {
  console.log(
    `[build:win:${variant}] License server URL: ${
      env.YUMA_LICENSE_SERVER_URL_FOR_BUILD || env.YUMA_LICENSE_SERVER_URL || '(offline-code mode)'
    }`
  );
}

const child = spawn(
  process.execPath,
  [path.join(PROJECT_ROOT, 'scripts', 'build-windows.js'), ...forwardedArgs],
  {
    cwd: PROJECT_ROOT,
    env,
    stdio: 'inherit',
  }
);

child.on('exit', (code, signal) => {
  if (signal) {
    console.error(`[build:win:${variant}] Build terminated by signal: ${signal}`);
    process.exit(1);
  }
  if (code !== 0) {
    process.exit(code ?? 1);
  }

  const packageResult = spawnSync(
    process.execPath,
    [path.join(PROJECT_ROOT, 'scripts', 'package-windows-delivery.js'), 'app', variant],
    {
      cwd: PROJECT_ROOT,
      env: { ...process.env, variant },
      stdio: 'inherit',
    }
  );
  process.exit(packageResult.status ?? 1);
});

child.on('error', (error) => {
  console.error(`[build:win:${variant}] Failed to start build:`, error.message);
  process.exit(1);
});
