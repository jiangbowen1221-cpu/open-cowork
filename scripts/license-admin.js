#!/usr/bin/env node
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const APP_ID = 'com.yumaagent.app';

function usage() {
  console.log(`Yuma Agent license admin

Commands:
  issue   Issue a machine-bound license
  init    Generate a new Ed25519 keypair

Examples:
  node scripts/license-admin.js issue --machine YM-ABCD-... --customer "客户A" --days 365 --private-key release/license-admin-keys-20260629/yuma-license-private-key-DO-NOT-SHARE.pem
  node scripts/license-admin.js init --out release/license-admin-keys-new

Options for issue:
  --machine      Required. Machine code shown in the app activation page.
  --customer     Required. Customer or company name.
  --days         Optional. Valid days from now. Omit for perpetual.
  --license-id   Optional. Defaults to lic_<timestamp>.
  --private-key  Optional. Private key path. Can also use YUMA_LICENSE_PRIVATE_KEY env.
  --out          Optional. Write license key to a file.
`);
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i];
    if (!item.startsWith('--')) continue;
    const key = item.slice(2);
    const value = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
    args[key] = value;
  }
  return args;
}

function base64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function normalizeMachineCode(value) {
  return String(value || '')
    .trim()
    .replace(/^YM-/i, '')
    .replace(/[^a-f0-9]/gi, '')
    .toLowerCase();
}

function requireArg(args, name) {
  if (!args[name]) {
    throw new Error(`Missing required option --${name}`);
  }
  return args[name];
}

function resolvePrivateKey(args) {
  const privateKeyPath =
    args['private-key'] || process.env.YUMA_LICENSE_PRIVATE_KEY || 'license-private-key.pem';
  if (!fs.existsSync(privateKeyPath)) {
    throw new Error(`Private key not found: ${privateKeyPath}`);
  }
  return fs.readFileSync(privateKeyPath, 'utf8');
}

function issue(args) {
  const machineId = normalizeMachineCode(requireArg(args, 'machine'));
  if (!/^[a-f0-9]{64}$/.test(machineId)) {
    throw new Error('Machine code must contain a 64-character SHA-256 machine id');
  }

  const now = Date.now();
  const days = args.days ? Number(args.days) : null;
  if (days !== null && (!Number.isFinite(days) || days <= 0)) {
    throw new Error('--days must be a positive number');
  }

  const payload = {
    version: 1,
    appId: APP_ID,
    licenseId: args['license-id'] || `lic_${new Date(now).toISOString().replace(/[-:.TZ]/g, '')}`,
    customer: requireArg(args, 'customer'),
    machineId,
    issuedAt: now,
    ...(days ? { expiresAt: now + Math.round(days * 24 * 60 * 60 * 1000) } : {}),
    features: ['desktop'],
  };

  const payloadPart = base64Url(JSON.stringify(payload));
  const signature = crypto.sign(null, Buffer.from(payloadPart), resolvePrivateKey(args));
  const licenseKey = `YUMA-LIC-v1.${payloadPart}.${base64Url(signature)}`;

  if (args.out) {
    fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
    fs.writeFileSync(args.out, `${licenseKey}\n`, 'utf8');
  }

  console.log(licenseKey);
}

function init(args) {
  const outDir = args.out || 'license-admin-keys';
  fs.mkdirSync(outDir, { recursive: true });
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const privatePath = path.join(outDir, 'yuma-license-private-key-DO-NOT-SHARE.pem');
  const publicPath = path.join(outDir, 'yuma-license-public-key.pem');
  fs.writeFileSync(privatePath, privateKey.export({ type: 'pkcs8', format: 'pem' }));
  fs.writeFileSync(publicPath, publicKey.export({ type: 'spki', format: 'pem' }));
  console.log(`Private key: ${privatePath}`);
  console.log(`Public key:  ${publicPath}`);
  console.log('\nIf you use a new keypair, rebuild the app with the matching public key embedded.');
}

function main() {
  const [command, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);
  try {
    if (command === 'issue') {
      issue(args);
    } else if (command === 'init') {
      init(args);
    } else {
      usage();
      process.exit(command ? 1 : 0);
    }
  } catch (error) {
    console.error(`ERROR: ${error.message}`);
    process.exit(1);
  }
}

main();
