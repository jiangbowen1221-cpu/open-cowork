#!/usr/bin/env node

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const PROJECT_ROOT = path.join(__dirname, '..');
const DEFAULT_PRIVATE_KEY_PATH = path.join(
  PROJECT_ROOT,
  'release',
  'license-admin-keys-current',
  'yuma-license-private-key-DO-NOT-SHARE.pem'
);
const OUTPUT_PATH = path.join(PROJECT_ROOT, 'license-server', 'vercel-secrets.local.js');

function jsString(value) {
  return JSON.stringify(String(value));
}

function main() {
  const privateKeyPath = process.argv[2] || DEFAULT_PRIVATE_KEY_PATH;
  if (!fs.existsSync(privateKeyPath)) {
    throw new Error(`Private key not found: ${privateKeyPath}`);
  }

  const privateKey = fs.readFileSync(privateKeyPath, 'utf8').trim();
  const adminToken = `aladdin-admin-${crypto.randomBytes(24).toString('hex')}`;
  const body = [
    '// Generated local deployment secret. Do not commit or send to customers.',
    'module.exports = {',
    `  adminToken: ${jsString(adminToken)},`,
    `  privateKey: ${jsString(privateKey)},`,
    '};',
    '',
  ].join('\n');

  fs.writeFileSync(OUTPUT_PATH, body, 'utf8');
  console.log(`Wrote ${OUTPUT_PATH}`);
  console.log(`Admin token: ${adminToken}`);
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
