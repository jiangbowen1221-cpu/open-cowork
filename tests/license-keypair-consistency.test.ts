import { describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function read(relativePath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relativePath), 'utf8');
}

function extractEmbeddedPublicKey(source: string): string {
  const match = source.match(/const LICENSE_PUBLIC_KEY = `([\s\S]*?)`;/);
  if (!match) {
    throw new Error('LICENSE_PUBLIC_KEY constant not found');
  }
  return `${match[1].trim()}\n`;
}

describe('license keypair consistency', () => {
  it('keeps the generated admin public key in sync with the desktop verifier', () => {
    const publicKeyPath = path.join(
      process.cwd(),
      'release',
      'license-admin-keys-current',
      'yuma-license-public-key.pem'
    );
    const privateKeyPath = path.join(
      process.cwd(),
      'release',
      'license-admin-keys-current',
      'yuma-license-private-key-DO-NOT-SHARE.pem'
    );

    expect(fs.existsSync(privateKeyPath)).toBe(true);
    expect(fs.existsSync(publicKeyPath)).toBe(true);
    expect(extractEmbeddedPublicKey(read('src/main/license/license-service.ts'))).toBe(
      read(path.relative(process.cwd(), publicKeyPath))
    );
  });

  it('runs the keypair sync before Windows packaging and uses the same default key in the server', () => {
    const buildScript = read('scripts/build-windows.js');
    const serverScript = read('license-server/server.js');
    const prerequisiteBlock = buildScript.slice(
      buildScript.indexOf('try {', buildScript.indexOf("console.log('[build:win] Running build"))
    );

    expect(buildScript).toContain('ensureLicenseKeypair');
    expect(prerequisiteBlock.indexOf('ensureLicenseKeypair(env)')).toBeLessThan(
      prerequisiteBlock.indexOf('ensureElectronNativeModules(env)')
    );
    expect(serverScript).toContain('license-admin-keys-current');
    expect(serverScript).toContain('yuma-license-private-key-DO-NOT-SHARE.pem');
  });

  it('lets offline licenses issued with the admin private key verify against the desktop public key', () => {
    const privateKeyPath = path.join(
      process.cwd(),
      'release',
      'license-admin-keys-current',
      'yuma-license-private-key-DO-NOT-SHARE.pem'
    );
    const licenseSource = read('src/main/license/license-service.ts');
    const publicKey = extractEmbeddedPublicKey(licenseSource);
    const payload = {
      version: 1,
      appId: 'com.yumaagent.app',
      licenseId: 'off_test',
      customer: '中文演示客户',
      machineId: 'a'.repeat(64),
      issuedAt: Date.now(),
      expiresAt: Date.now() + 365 * 24 * 60 * 60 * 1000,
      features: ['desktop', 'cad', 'knowledge'],
    };
    const payloadPart = Buffer.from(JSON.stringify(payload))
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
    const signature = crypto.sign(
      null,
      Buffer.from(payloadPart),
      fs.readFileSync(privateKeyPath, 'utf8')
    );
    const licenseKey = `YUMA-LIC-v1.${payloadPart}.${signature
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '')}`;
    const [, encodedPayload, encodedSignature] = licenseKey.split('.');
    const decodedSignature = Buffer.from(
      encodedSignature.replace(/-/g, '+').replace(/_/g, '/'),
      'base64'
    );

    expect(licenseKey).toMatch(/^YUMA-LIC-v1\./);
    expect(
      crypto.verify(null, Buffer.from(encodedPayload), publicKey, decodedSignature)
    ).toBe(true);
  });
});
