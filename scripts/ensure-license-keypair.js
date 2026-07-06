#!/usr/bin/env node

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const PROJECT_ROOT = path.join(__dirname, '..');
const KEY_DIR = path.resolve(
  process.env.YUMA_LICENSE_KEY_DIR || path.join(PROJECT_ROOT, 'release', 'license-admin-keys-current')
);
const PRIVATE_KEY_PATH = path.join(KEY_DIR, 'yuma-license-private-key-DO-NOT-SHARE.pem');
const PUBLIC_KEY_PATH = path.join(KEY_DIR, 'yuma-license-public-key.pem');
const LICENSE_SERVICE_PATH = path.join(PROJECT_ROOT, 'src', 'main', 'license', 'license-service.ts');

function ensureKeypair() {
  fs.mkdirSync(KEY_DIR, { recursive: true });

  if (fs.existsSync(PRIVATE_KEY_PATH) && fs.existsSync(PUBLIC_KEY_PATH)) {
    return;
  }

  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(
    PRIVATE_KEY_PATH,
    privateKey.export({ type: 'pkcs8', format: 'pem' }),
    { encoding: 'utf8', mode: 0o600 }
  );
  fs.writeFileSync(
    PUBLIC_KEY_PATH,
    publicKey.export({ type: 'spki', format: 'pem' }),
    'utf8'
  );
  console.log('[license:keypair] Generated new keypair:', KEY_DIR);
}

function syncDesktopPublicKey() {
  const publicKey = fs.readFileSync(PUBLIC_KEY_PATH, 'utf8').trim();
  const source = fs.readFileSync(LICENSE_SERVICE_PATH, 'utf8');
  const next = source.replace(
    /const LICENSE_PUBLIC_KEY = `[\s\S]*?`;/,
    `const LICENSE_PUBLIC_KEY = \`${publicKey}\`;`
  );

  if (next === source) {
    if (!source.includes(publicKey)) {
      throw new Error('Could not find LICENSE_PUBLIC_KEY in license-service.ts');
    }
    return;
  }

  fs.writeFileSync(LICENSE_SERVICE_PATH, next, 'utf8');
  console.log('[license:keypair] Synced desktop public key:', LICENSE_SERVICE_PATH);
}

ensureKeypair();
syncDesktopPublicKey();
console.log('[license:keypair] Private key for admin server:', PRIVATE_KEY_PATH);
