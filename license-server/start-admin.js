#!/usr/bin/env node

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(__dirname, 'data');
const RUNTIME_CONFIG = path.join(DATA_DIR, 'admin-runtime.json');
const PORT = Number(process.env.YUMA_LICENSE_PORT || 8787);
const HOST = process.env.YUMA_LICENSE_HOST || '127.0.0.1';
const KEY_DIR = path.join(PROJECT_ROOT, 'release', 'license-admin-keys-current');
const PRIVATE_KEY_FILE = path.join(KEY_DIR, 'yuma-license-private-key-DO-NOT-SHARE.pem');

function readRuntimeConfig() {
  try {
    return JSON.parse(fs.readFileSync(RUNTIME_CONFIG, 'utf8'));
  } catch {
    return {};
  }
}

function writeRuntimeConfig(config) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(RUNTIME_CONFIG, JSON.stringify(config, null, 2), 'utf8');
}

function ensureToken() {
  const config = readRuntimeConfig();
  if (typeof config.adminToken === 'string' && config.adminToken.length >= 24) {
    return config.adminToken;
  }

  const adminToken = `adm_${crypto.randomBytes(24).toString('base64url')}`;
  writeRuntimeConfig({ ...config, adminToken, createdAt: new Date().toISOString() });
  return adminToken;
}

function ensureKeys() {
  const ensureScript = path.join(PROJECT_ROOT, 'scripts', 'ensure-license-keypair.js');
  if (fs.existsSync(ensureScript)) {
    const result = spawnSync(process.execPath, [ensureScript], {
      cwd: PROJECT_ROOT,
      stdio: 'inherit',
    });
    if (result.status !== 0) {
      throw new Error(`授权密钥准备失败，退出码 ${result.status}`);
    }
  }
  if (!fs.existsSync(PRIVATE_KEY_FILE)) {
    throw new Error(`授权私钥不存在：${PRIVATE_KEY_FILE}`);
  }
}

function openBrowser(url) {
  if (process.platform === 'win32') {
    spawn('cmd', ['/c', 'start', '""', url], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    }).unref();
    return;
  }

  const command = process.platform === 'darwin' ? 'open' : 'xdg-open';
  spawn(command, [url], { detached: true, stdio: 'ignore' }).unref();
}

function main() {
  ensureKeys();
  const adminToken = ensureToken();
  const adminUrl = `http://127.0.0.1:${PORT}/admin?token=${encodeURIComponent(adminToken)}`;

  const env = {
    ...process.env,
    YUMA_LICENSE_ADMIN_TOKEN: adminToken,
    YUMA_LICENSE_PRIVATE_KEY_FILE: PRIVATE_KEY_FILE,
    YUMA_LICENSE_DB: process.env.YUMA_LICENSE_DB || path.join(DATA_DIR, 'yuma-license-server.json'),
    YUMA_LICENSE_HOST: HOST,
    YUMA_LICENSE_PORT: String(PORT),
  };

  console.log('阿拉丁智能系统授权管理后台正在启动...');
  console.log('管理页面:', adminUrl);
  console.log('数据文件:', env.YUMA_LICENSE_DB);
  console.log('私钥文件:', PRIVATE_KEY_FILE);
  console.log('请不要把私钥文件发给客户。');

  const child = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
    cwd: PROJECT_ROOT,
    env,
    stdio: 'inherit',
  });

  setTimeout(() => openBrowser(adminUrl), 1200);

  child.on('exit', (code, signal) => {
    if (signal) {
      process.exit(1);
    }
    process.exit(code ?? 0);
  });

  process.on('SIGINT', () => {
    child.kill('SIGINT');
  });
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
