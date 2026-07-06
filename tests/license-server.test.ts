import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const serverPath = path.join(process.cwd(), 'license-server', 'server.js');
const children: ChildProcess[] = [];

function freePort(): number {
  return 19000 + Math.floor(Math.random() * 20000);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForHealth(baseUrl: string): Promise<void> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < 10000) {
    try {
      const response = await fetch(`${baseUrl}/health`);
      if (response.ok) return;
    } catch {
      // retry
    }
    await delay(150);
  }
  throw new Error('license server did not become healthy');
}

async function adminFetch(baseUrl: string, token: string, pathName: string, body?: unknown) {
  const response = await fetch(`${baseUrl}${pathName}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || `HTTP ${response.status}`);
  }
  return data;
}

async function startLicenseServer() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuma-license-server-'));
  const port = freePort();
  const token = `test-token-${crypto.randomBytes(8).toString('hex')}`;
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

  const child = spawn(process.execPath, [serverPath], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(port),
      YUMA_LICENSE_ADMIN_TOKEN: token,
      YUMA_LICENSE_PRIVATE_KEY: privatePem,
      YUMA_LICENSE_DB: path.join(tempDir, 'licenses.json'),
    },
    stdio: 'ignore',
  });
  children.push(child);

    const baseUrl = `http://127.0.0.1:${port}`;
    await waitForHealth(baseUrl);
    return { baseUrl, token, tempDir };
}

describe('online license server', () => {
  afterEach(() => {
    while (children.length) {
      children.pop()?.kill();
    }
  });

  it('creates a customer license and activates a machine online', async () => {
    const { baseUrl, token } = await startLicenseServer();

    const adminPage = await fetch(`${baseUrl}/admin`);
    expect(await adminPage.text()).toContain('阿拉丁智能系统授权后台');

    const customer = await adminFetch(baseUrl, token, '/api/admin/customers', {
      name: '测试客户',
      contact: 'test@example.com',
    });
    expect(customer.id).toMatch(/^cus_/);

    const license = await adminFetch(baseUrl, token, '/api/admin/licenses', {
      customerId: customer.id,
      days: 30,
      maxActivations: 1,
      offlineGraceDays: 3,
      features: 'desktop,knowledge',
    });
    expect(license.licenseKey).toMatch(/^YUMA-ONL-/);

    const machineId = 'a'.repeat(64);
    const activateResponse = await fetch(`${baseUrl}/api/license/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        licenseKey: license.licenseKey,
        machineId,
        machineCode: `YM-${'A'.repeat(64)}`,
        hostname: 'test-host',
        platform: 'win32',
        appVersion: '3.3.1',
      }),
    });
    const activation = await activateResponse.json();

    expect(activateResponse.ok).toBe(true);
    expect(activation.active).toBe(true);
    expect(activation.signedLicenseKey).toMatch(/^YUMA-LIC-v1\./);
    expect(activation.features).toContain('knowledge');

    await adminFetch(baseUrl, token, '/api/admin/licenses/revoke', { id: license.id });
    const checkResponse = await fetch(`${baseUrl}/api/license/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseKey: license.licenseKey, machineId }),
    });
    const check = await checkResponse.json();
    expect(checkResponse.status).toBe(403);
    expect(check.active).toBe(false);
  }, 20000);

  it('updates license limits, exports backup data, and releases seats for new machines', async () => {
    const { baseUrl, token } = await startLicenseServer();

    const customer = await adminFetch(baseUrl, token, '/api/admin/customers', {
      name: '测试客户',
      contact: 'ops@example.com',
    });
    const license = await adminFetch(baseUrl, token, '/api/admin/licenses', {
      customerId: customer.id,
      days: 7,
      maxActivations: 1,
      offlineGraceDays: 2,
      features: 'desktop',
      notes: 'initial order',
    });

    const update = await adminFetch(baseUrl, token, '/api/admin/licenses/update', {
      id: license.id,
      days: 30,
      maxActivations: 2,
      offlineGraceDays: 5,
      features: ['desktop', 'knowledge', 'cad'],
      notes: 'renewed and upgraded',
    });
    expect(update.max_activations).toBe(2);
    expect(update.offline_grace_days).toBe(5);
    expect(update.features).toEqual(['desktop', 'knowledge', 'cad']);
    expect(update.expires_at).toBeGreaterThan(Date.now() + 20 * 24 * 60 * 60 * 1000);

    for (const machineId of ['b'.repeat(64), 'c'.repeat(64)]) {
      const response = await fetch(`${baseUrl}/api/license/activate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ licenseKey: license.licenseKey, machineId }),
      });
      expect(response.ok).toBe(true);
    }

    const fullResponse = await fetch(`${baseUrl}/api/license/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseKey: license.licenseKey, machineId: 'd'.repeat(64) }),
    });
    expect(fullResponse.status).toBe(403);

    const deactivateResponse = await fetch(`${baseUrl}/api/license/deactivate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseKey: license.licenseKey, machineId: 'b'.repeat(64) }),
    });
    expect(deactivateResponse.ok).toBe(true);
    expect(await deactivateResponse.json()).toEqual({ ok: true });

    const replacementResponse = await fetch(`${baseUrl}/api/license/activate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ licenseKey: license.licenseKey, machineId: 'd'.repeat(64) }),
    });
    expect(replacementResponse.ok).toBe(true);

    const exported = await adminFetch(baseUrl, token, '/api/admin/export');
    expect(exported.customers).toHaveLength(1);
    expect(exported.licenses[0].notes).toBe('renewed and upgraded');
    expect(exported.activations.some((item: { status: string }) => item.status === 'released')).toBe(true);
    expect(exported.events.some((item: { type: string }) => item.type === 'activation.released')).toBe(true);
  }, 20000);

  it('issues offline machine-bound licenses from the graphical admin backend', async () => {
    const { baseUrl, token } = await startLicenseServer();

    const adminPage = await fetch(`${baseUrl}/admin`);
    const adminHtml = await adminPage.text();
    expect(adminHtml).toContain('离线机器授权码');
    expect(adminHtml).toContain('客户机器码');

    const offline = await adminFetch(baseUrl, token, '/api/admin/offline-license/issue', {
      customer: '离线演示客户',
      machineCode: `YM-${'A'.repeat(64)}`,
      days: 365,
      features: 'desktop,cad,knowledge',
    });

    expect(offline.licenseKey).toMatch(/^YUMA-LIC-v1\./);
    expect(offline.machineId).toBe('a'.repeat(64));
  }, 20000);
});
