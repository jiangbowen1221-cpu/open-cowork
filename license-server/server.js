#!/usr/bin/env node
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { URL } = require('node:url');

const APP_ID = 'com.yumaagent.app';
const PORT = Number(process.env.PORT || process.env.YUMA_LICENSE_PORT || 8787);
const HOST = process.env.HOST || process.env.YUMA_LICENSE_HOST || '0.0.0.0';
const ADMIN_TOKEN = process.env.YUMA_LICENSE_ADMIN_TOKEN || '';
const DB_PATH =
  process.env.YUMA_LICENSE_DB || path.join(__dirname, 'data', 'yuma-license-server.json');
const PRIVATE_KEY_PATH =
  process.env.YUMA_LICENSE_PRIVATE_KEY_FILE ||
  path.join(
    __dirname,
    '..',
    'release',
    'license-admin-keys-current',
    'yuma-license-private-key-DO-NOT-SHARE.pem'
  );
const PRIVATE_KEY = process.env.YUMA_LICENSE_PRIVATE_KEY || readPrivateKey(PRIVATE_KEY_PATH);

if (!ADMIN_TOKEN) {
  console.error('ERROR: Please set YUMA_LICENSE_ADMIN_TOKEN before starting the server.');
  process.exit(1);
}

if (!PRIVATE_KEY) {
  console.error(
    'ERROR: Private key not found. Set YUMA_LICENSE_PRIVATE_KEY_FILE or YUMA_LICENSE_PRIVATE_KEY.'
  );
  process.exit(1);
}

function readPrivateKey(privateKeyPath) {
  try {
    return fs.existsSync(privateKeyPath) ? fs.readFileSync(privateKeyPath, 'utf8') : '';
  } catch {
    return '';
  }
}

function now() {
  return Date.now();
}

function emptyData() {
  return {
    version: 1,
    customers: [],
    licenses: [],
    activations: [],
    events: [],
  };
}

function normalizeData(parsed) {
  return {
    version: Number(parsed?.version || 1),
    customers: Array.isArray(parsed?.customers) ? parsed.customers : [],
    licenses: Array.isArray(parsed?.licenses) ? parsed.licenses : [],
    activations: Array.isArray(parsed?.activations) ? parsed.activations : [],
    events: Array.isArray(parsed?.events) ? parsed.events : [],
  };
}

function loadData() {
  try {
    if (!fs.existsSync(DB_PATH)) return emptyData();
    return normalizeData(JSON.parse(fs.readFileSync(DB_PATH, 'utf8')));
  } catch {
    return emptyData();
  }
}

let data = loadData();

function saveData() {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const tempPath = `${DB_PATH}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf8');
  try {
    fs.renameSync(tempPath, DB_PATH);
  } catch (error) {
    if (process.platform !== 'win32' || !['EPERM', 'EACCES'].includes(error?.code)) {
      throw error;
    }
    fs.copyFileSync(tempPath, DB_PATH);
    fs.rmSync(tempPath, { force: true });
  }
  try {
    fs.chmodSync(DB_PATH, 0o600);
  } catch {
    // Some Windows filesystems do not expose POSIX permissions.
  }
}

function json(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(body));
}

function html(res, body) {
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1024 * 1024) {
        reject(new Error('Request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!body.trim()) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function requireString(value, name) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${name} is required`);
  }
  return value.trim();
}

function normalizeMachineId(value) {
  return String(value || '')
    .trim()
    .replace(/^YM-/i, '')
    .replace(/[^a-f0-9]/gi, '')
    .toLowerCase();
}

function formatMachineCode(machineId) {
  return `YM-${String(machineId).toUpperCase().match(/.{1,4}/g)?.join('-') || machineId}`;
}

function base64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function generateId(prefix) {
  return `${prefix}_${crypto.randomBytes(9).toString('hex')}`;
}

function generateOnlineLicenseKey() {
  return `YUMA-ONL-${crypto.randomBytes(18).toString('base64url').toUpperCase()}`;
}

function parsePositiveInt(value, fallback, name) {
  if (value === undefined || value === null || value === '') return fallback;
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) {
    throw new Error(`${name} must be a positive number`);
  }
  return Math.round(number);
}

function parseFeaturesInput(value) {
  const raw = Array.isArray(value) ? value : String(value || 'desktop').split(',');
  const features = raw
    .map((item) => String(item).trim())
    .filter(Boolean)
    .filter((item, index, array) => array.indexOf(item) === index);
  return features.length ? features : ['desktop'];
}

function expiresFromDays(daysValue) {
  if (daysValue === undefined) return undefined;
  if (daysValue === null || daysValue === '') return null;
  const days = parsePositiveInt(daysValue, null, 'days');
  return now() + days * 24 * 60 * 60 * 1000;
}

function isAdmin(req, parsedUrl) {
  const auth = req.headers.authorization || '';
  const bearer = auth.startsWith('Bearer ') ? auth.slice('Bearer '.length).trim() : '';
  return (bearer || parsedUrl.searchParams.get('token') || '') === ADMIN_TOKEN;
}

function addEvent(type, message, options = {}) {
  data.events.unshift({
    id: generateId('evt'),
    type,
    license_id: options.licenseId || null,
    activation_id: options.activationId || null,
    machine_id: options.machineId || '',
    message,
    created_at: now(),
  });
  data.events = data.events.slice(0, 500);
  saveData();
}

function findLicenseByKey(licenseKey) {
  const license = data.licenses.find((item) => item.license_key === licenseKey);
  if (!license) return null;
  const customer = data.customers.find((item) => item.id === license.customer_id);
  return customer
    ? {
        ...license,
        customer_name: customer.name,
        customer_status: customer.status,
      }
    : null;
}

function findLicenseById(id) {
  const license = data.licenses.find((item) => item.id === id);
  if (!license) throw new Error('授权不存在');
  return license;
}

function parseFeatures(row) {
  return Array.isArray(row.features) && row.features.length ? row.features : ['desktop'];
}

function graceExpiry(row) {
  const graceDays = Math.max(1, Number(row.offline_grace_days || 7));
  const grace = now() + graceDays * 24 * 60 * 60 * 1000;
  return row.expires_at ? Math.min(grace, Number(row.expires_at)) : grace;
}

function signMachineLicense(row, machineId) {
  const graceExpiresAt = graceExpiry(row);
  const payload = {
    version: 1,
    appId: APP_ID,
    licenseId: row.id,
    customer: row.customer_name,
    machineId,
    issuedAt: now(),
    expiresAt: graceExpiresAt,
    features: parseFeatures(row),
  };
  const payloadPart = base64Url(JSON.stringify(payload));
  const signature = crypto.sign(null, Buffer.from(payloadPart), PRIVATE_KEY);
  return {
    signedLicenseKey: `YUMA-LIC-v1.${payloadPart}.${base64Url(signature)}`,
    graceExpiresAt,
  };
}

function signOfflineMachineLicense(input) {
  const machineId = normalizeMachineId(input.machineId || input.machineCode);
  if (!/^[a-f0-9]{64}$/.test(machineId)) throw new Error('机器码无效');

  const payload = {
    version: 1,
    appId: APP_ID,
    licenseId: input.licenseId || generateId('off'),
    customer: requireString(input.customer, 'customer'),
    machineId,
    issuedAt: now(),
    expiresAt: expiresFromDays(input.days),
    features: parseFeaturesInput(input.features),
  };
  const payloadPart = base64Url(JSON.stringify(payload));
  const signature = crypto.sign(null, Buffer.from(payloadPart), PRIVATE_KEY);
  const licenseKey = `YUMA-LIC-v1.${payloadPart}.${base64Url(signature)}`;
  addEvent('offline.license.issued', `为客户 ${payload.customer} 签发离线机器授权码`, {
    machineId,
  });
  return { licenseKey, machineId, payload };
}

function validateLicense(row) {
  if (!row) return '授权码不存在';
  if (row.customer_status !== 'active') return '客户已停用';
  if (row.status !== 'active') return '授权已停用';
  if (row.expires_at && Number(row.expires_at) < now()) return '授权已过期';
  return '';
}

function upsertActivation(row, input) {
  const machineId = normalizeMachineId(input.machineId || input.machineCode);
  if (!/^[a-f0-9]{64}$/.test(machineId)) throw new Error('机器码无效');

  const machineCode = input.machineCode || formatMachineCode(machineId);
  const existing = data.activations.find(
    (item) => item.license_id === row.id && item.machine_id === machineId
  );

  if (existing) {
    if (existing.status !== 'active') throw new Error('这台机器的授权已被停用或释放');
    Object.assign(existing, {
      machine_code: machineCode,
      hostname: input.hostname || existing.hostname || '',
      platform: input.platform || existing.platform || '',
      arch: input.arch || existing.arch || '',
      app_version: input.appVersion || existing.app_version || '',
      last_seen_at: now(),
    });
    saveData();
    return existing;
  }

  const activeCount = data.activations.filter(
    (item) => item.license_id === row.id && item.status === 'active'
  ).length;
  if (activeCount >= row.max_activations) {
    throw new Error(`授权机器数已满，上限 ${row.max_activations} 台`);
  }

  const activation = {
    id: generateId('act'),
    license_id: row.id,
    machine_id: machineId,
    machine_code: machineCode,
    hostname: input.hostname || '',
    platform: input.platform || '',
    arch: input.arch || '',
    app_version: input.appVersion || '',
    status: 'active',
    activated_at: now(),
    last_seen_at: now(),
    revoked_at: null,
    released_at: null,
  };
  data.activations.push(activation);
  saveData();
  addEvent('activation.created', `机器 ${machineCode} 已激活`, {
    licenseId: row.id,
    activationId: activation.id,
    machineId,
  });
  return activation;
}

function handleClientLicense(input, mode) {
  const licenseKey = requireString(input.licenseKey, 'licenseKey');
  const row = findLicenseByKey(licenseKey);
  const invalidReason = validateLicense(row);
  if (invalidReason) return { status: 403, body: { active: false, error: invalidReason } };

  try {
    const activation = upsertActivation(row, input);
    const signed = signMachineLicense(row, activation.machine_id);
    addEvent(`license.${mode}`, `授权 ${row.id} ${mode}`, {
      licenseId: row.id,
      activationId: activation.id,
      machineId: activation.machine_id,
    });
    return {
      status: 200,
      body: {
        active: true,
        signedLicenseKey: signed.signedLicenseKey,
        graceExpiresAt: signed.graceExpiresAt,
        customer: row.customer_name,
        features: parseFeatures(row),
        serverTime: now(),
      },
    };
  } catch (error) {
    return {
      status: 403,
      body: { active: false, error: error instanceof Error ? error.message : String(error) },
    };
  }
}

function releaseActivation(input) {
  const licenseKey = requireString(input.licenseKey, 'licenseKey');
  const row = findLicenseByKey(licenseKey);
  const invalidReason = validateLicense(row);
  if (invalidReason) return { status: 403, body: { ok: false, error: invalidReason } };

  const machineId = normalizeMachineId(input.machineId || input.machineCode);
  if (!/^[a-f0-9]{64}$/.test(machineId)) throw new Error('机器码无效');
  const activation = data.activations.find(
    (item) => item.license_id === row.id && item.machine_id === machineId
  );
  if (!activation) return { status: 200, body: { ok: true } };

  activation.status = 'released';
  activation.updated_at = now();
  activation.released_at = now();
  saveData();
  addEvent('activation.released', `机器 ${activation.machine_code || machineId} 已释放`, {
    licenseId: row.id,
    activationId: activation.id,
    machineId,
  });
  return { status: 200, body: { ok: true } };
}

function createCustomer(input) {
  const at = now();
  const customer = {
    id: generateId('cus'),
    name: requireString(input.name, 'name'),
    contact: input.contact || '',
    notes: input.notes || '',
    status: 'active',
    created_at: at,
    updated_at: at,
  };
  data.customers.push(customer);
  saveData();
  addEvent('customer.created', `新建客户 ${customer.name}`);
  return customer;
}

function updateCustomer(input) {
  const id = requireString(input.id, 'id');
  const customer = data.customers.find((item) => item.id === id);
  if (!customer) throw new Error('客户不存在');
  if (input.name !== undefined) customer.name = requireString(input.name, 'name');
  if (input.contact !== undefined) customer.contact = String(input.contact || '');
  if (input.notes !== undefined) customer.notes = String(input.notes || '');
  customer.updated_at = now();
  saveData();
  addEvent('customer.updated', `更新客户 ${customer.name}`);
  return customer;
}

function createLicense(input) {
  const customerId = requireString(input.customerId, 'customerId');
  const customer = data.customers.find((item) => item.id === customerId);
  if (!customer) throw new Error('客户不存在');

  const at = now();
  const expiresAt = expiresFromDays(input.days);
  const license = {
    id: generateId('lic'),
    customer_id: customerId,
    license_key: generateOnlineLicenseKey(),
    status: 'active',
    max_activations: parsePositiveInt(input.maxActivations, 1, 'maxActivations'),
    expires_at: expiresAt === undefined ? null : expiresAt,
    features: parseFeaturesInput(input.features),
    offline_grace_days: parsePositiveInt(input.offlineGraceDays, 7, 'offlineGraceDays'),
    notes: input.notes || '',
    created_at: at,
    updated_at: at,
    revoked_at: null,
  };
  data.licenses.push(license);
  saveData();
  addEvent('license.created', `为客户 ${customer.name} 创建授权 ${license.id}`, {
    licenseId: license.id,
  });
  return { id: license.id, licenseKey: license.license_key };
}

function updateLicense(input) {
  const license = findLicenseById(requireString(input.id, 'id'));
  if (input.maxActivations !== undefined) {
    license.max_activations = parsePositiveInt(input.maxActivations, 1, 'maxActivations');
  }
  if (input.offlineGraceDays !== undefined) {
    license.offline_grace_days = parsePositiveInt(input.offlineGraceDays, 7, 'offlineGraceDays');
  }
  if (input.features !== undefined) {
    license.features = parseFeaturesInput(input.features);
  }
  if (input.notes !== undefined) {
    license.notes = String(input.notes || '');
  }
  if (input.days !== undefined) {
    license.expires_at = expiresFromDays(input.days);
  }
  if (input.expiresAt !== undefined) {
    license.expires_at = input.expiresAt ? Number(input.expiresAt) : null;
  }
  license.updated_at = now();
  saveData();
  addEvent('license.updated', `更新授权 ${license.id}`, { licenseId: license.id });
  return license;
}

function extendLicense(input) {
  const license = findLicenseById(requireString(input.id, 'id'));
  const days = parsePositiveInt(input.days, null, 'days');
  const base = license.expires_at && Number(license.expires_at) > now() ? Number(license.expires_at) : now();
  license.expires_at = base + days * 24 * 60 * 60 * 1000;
  license.updated_at = now();
  saveData();
  addEvent('license.extended', `授权 ${license.id} 续期 ${days} 天`, { licenseId: license.id });
  return license;
}

function setStatus(collection, id, status) {
  const item = data[collection].find((entry) => entry.id === id);
  if (!item) throw new Error('记录不存在');
  item.status = status;
  item.updated_at = now();
  if (collection === 'licenses' || collection === 'activations') {
    item.revoked_at = status === 'revoked' ? now() : null;
  }
  if (collection === 'activations' && status === 'released') {
    item.released_at = now();
  }
  saveData();
  addEvent(`${collection}.status`, `${id} -> ${status}`, {
    licenseId: collection === 'licenses' ? id : item.license_id,
    activationId: collection === 'activations' ? id : null,
    machineId: item.machine_id,
  });
}

function metrics() {
  const activeLicenses = data.licenses.filter((item) => item.status === 'active').length;
  const activeMachines = data.activations.filter((item) => item.status === 'active').length;
  const expiringSoon = data.licenses.filter(
    (item) =>
      item.status === 'active' &&
      item.expires_at &&
      Number(item.expires_at) > now() &&
      Number(item.expires_at) < now() + 30 * 24 * 60 * 60 * 1000
  ).length;
  return {
    customers: data.customers.length,
    licenses: data.licenses.length,
    activations: data.activations.length,
    activeLicenses,
    activeMachines,
    expiringSoon,
  };
}

function listState() {
  const customers = [...data.customers].sort((a, b) => b.created_at - a.created_at);
  const licenses = [...data.licenses]
    .map((license) => {
      const customer = data.customers.find((item) => item.id === license.customer_id);
      return {
        ...license,
        customer_name: customer?.name || '',
        active_activations: data.activations.filter(
          (item) => item.license_id === license.id && item.status === 'active'
        ).length,
      };
    })
    .sort((a, b) => b.created_at - a.created_at);
  const activations = [...data.activations]
    .map((activation) => {
      const license = data.licenses.find((item) => item.id === activation.license_id);
      const customer = data.customers.find((item) => item.id === license?.customer_id);
      return {
        ...activation,
        license_key: license?.license_key || '',
        customer_name: customer?.name || '',
      };
    })
    .sort((a, b) => b.last_seen_at - a.last_seen_at);
  return { metrics: metrics(), customers, licenses, activations, events: data.events.slice(0, 100) };
}

function exportData() {
  return {
    exportedAt: now(),
    appId: APP_ID,
    customers: data.customers,
    licenses: data.licenses,
    activations: data.activations,
    events: data.events,
  };
}

async function route(req, res) {
  const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const method = req.method || 'GET';

  try {
    if (method === 'GET' && parsedUrl.pathname === '/health') {
      return json(res, 200, { ok: true, appId: APP_ID, time: now(), metrics: metrics() });
    }
    if (method === 'GET' && (parsedUrl.pathname === '/' || parsedUrl.pathname === '/admin')) {
      return html(res, adminHtml());
    }
    if (method === 'POST' && parsedUrl.pathname === '/api/license/activate') {
      const result = handleClientLicense(await parseJsonBody(req), 'activate');
      return json(res, result.status, result.body);
    }
    if (method === 'POST' && parsedUrl.pathname === '/api/license/check') {
      const result = handleClientLicense(await parseJsonBody(req), 'check');
      return json(res, result.status, result.body);
    }
    if (method === 'POST' && parsedUrl.pathname === '/api/license/deactivate') {
      const result = releaseActivation(await parseJsonBody(req));
      return json(res, result.status, result.body);
    }
    if (parsedUrl.pathname.startsWith('/api/admin/')) {
      if (!isAdmin(req, parsedUrl)) return json(res, 401, { error: '管理员令牌无效' });
      if (method === 'GET' && parsedUrl.pathname === '/api/admin/state') {
        return json(res, 200, listState());
      }
      if (method === 'GET' && parsedUrl.pathname === '/api/admin/export') {
        return json(res, 200, exportData());
      }
      const input = await parseJsonBody(req);
      if (method === 'POST' && parsedUrl.pathname === '/api/admin/customers') {
        return json(res, 200, createCustomer(input));
      }
      if (method === 'POST' && parsedUrl.pathname === '/api/admin/customers/update') {
        return json(res, 200, updateCustomer(input));
      }
      if (method === 'POST' && parsedUrl.pathname === '/api/admin/licenses') {
        return json(res, 200, createLicense(input));
      }
      if (method === 'POST' && parsedUrl.pathname === '/api/admin/offline-license/issue') {
        return json(res, 200, signOfflineMachineLicense(input));
      }
      if (method === 'POST' && parsedUrl.pathname === '/api/admin/licenses/update') {
        return json(res, 200, updateLicense(input));
      }
      if (method === 'POST' && parsedUrl.pathname === '/api/admin/licenses/extend') {
        return json(res, 200, extendLicense(input));
      }
      if (method === 'POST' && parsedUrl.pathname === '/api/admin/licenses/revoke') {
        setStatus('licenses', requireString(input.id, 'id'), 'revoked');
        return json(res, 200, { ok: true });
      }
      if (method === 'POST' && parsedUrl.pathname === '/api/admin/licenses/enable') {
        setStatus('licenses', requireString(input.id, 'id'), 'active');
        return json(res, 200, { ok: true });
      }
      if (method === 'POST' && parsedUrl.pathname === '/api/admin/activations/revoke') {
        setStatus('activations', requireString(input.id, 'id'), 'revoked');
        return json(res, 200, { ok: true });
      }
      if (method === 'POST' && parsedUrl.pathname === '/api/admin/activations/release') {
        setStatus('activations', requireString(input.id, 'id'), 'released');
        return json(res, 200, { ok: true });
      }
      if (method === 'POST' && parsedUrl.pathname === '/api/admin/activations/enable') {
        setStatus('activations', requireString(input.id, 'id'), 'active');
        return json(res, 200, { ok: true });
      }
      if (method === 'POST' && parsedUrl.pathname === '/api/admin/customers/status') {
        const status = requireString(input.status, 'status');
        if (!['active', 'disabled'].includes(status)) {
          throw new Error('status must be active or disabled');
        }
        setStatus('customers', requireString(input.id, 'id'), status);
        return json(res, 200, { ok: true });
      }
    }
    return json(res, 404, { error: 'Not found' });
  } catch (error) {
    return json(res, 400, { error: error instanceof Error ? error.message : String(error) });
  }
}

function adminHtml() {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>阿拉丁智能系统授权后台</title>
  <style>
    :root{color-scheme:light;--bg:#f6f7f9;--card:#fff;--text:#18202a;--muted:#6b7280;--line:#e5e7eb;--brand:#2563eb;--danger:#dc2626}
    body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;background:var(--bg);color:var(--text)}
    header{padding:24px 32px;background:#111827;color:white}
    header h1{margin:0 0 8px;font-size:24px} header p{margin:0;color:#d1d5db}
    main{padding:24px 32px;display:grid;gap:18px}
    .card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px;box-shadow:0 8px 24px rgba(15,23,42,.06)}
    .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:14px}
    .stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:12px}.stat{border:1px solid var(--line);border-radius:14px;padding:14px;background:#fbfdff}.stat b{display:block;font-size:24px}
    input,textarea,select{width:100%;box-sizing:border-box;border:1px solid #d1d5db;border-radius:10px;padding:10px 12px;font-size:14px;background:white;color:var(--text)}
    textarea{min-height:70px}
    button{border:0;border-radius:10px;background:var(--brand);color:white;padding:9px 13px;cursor:pointer}
    button.secondary{background:#4b5563} button.danger{background:var(--danger)}
    button:disabled{opacity:.6;cursor:not-allowed}
    table{width:100%;border-collapse:collapse;font-size:13px} th,td{border-bottom:1px solid var(--line);padding:9px;text-align:left;vertical-align:top}
    code{word-break:break-all;background:#f3f4f6;border-radius:6px;padding:2px 5px}
    .muted{color:var(--muted)}.row{display:flex;gap:8px;flex-wrap:wrap}.row input{flex:1;min-width:180px}.ok{color:#047857}.bad{color:#b91c1c}.warn{color:#b45309}
    .toolbar{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.copy{font-size:12px}
  </style>
</head>
<body>
  <header><h1>阿拉丁智能系统授权后台</h1><p>管理客户、在线授权码、机器激活、续期、停用、释放和审计记录。</p></header>
  <main>
    <section class="card"><h2>管理员令牌</h2><div class="row"><input id="token" placeholder="输入 YUMA_LICENSE_ADMIN_TOKEN" /><button onclick="saveToken()">保存并刷新</button><button class="secondary" onclick="exportBackup()">导出备份</button></div><p class="muted">令牌只保存在当前浏览器本地。公网部署时请务必使用 HTTPS，并设置足够长的随机令牌。</p></section>
    <section class="card"><h2>客户交付三步</h2><div class="grid"><div><h3>1. 客户发来客户机器码</h3><p class="muted">客户打开客户版安装包后，会在激活页看到本机机器码。让客户复制发给你，同时告诉你客户公司名。</p></div><div><h3>2. 新建客户并生成授权码</h3><p class="muted">在下面创建客户，设置有效天数、允许机器数、离线宽限天数和功能模块，然后点击生成授权码。</p></div><div><h3>3. 复制给客户并持续管控</h3><p class="muted">把生成的 <code>YUMA-ONL-...</code> 复制给客户。后续可在这里停用授权码或释放机器席位，控制是否还能继续使用。</p></div></div></section>
    <section class="card"><h2>概览</h2><div id="metrics" class="stats"></div></section>
     <section class="grid">
       <div class="card"><h2>新建客户</h2><input id="customerName" placeholder="客户公司名" /><p><input id="customerContact" placeholder="联系人/电话/微信，可选" /></p><textarea id="customerNotes" placeholder="备注，可选"></textarea><p><button onclick="createCustomer()">创建客户</button></p></div>
       <div class="card"><h2>生成授权码</h2><select id="licenseCustomer"></select><p><input id="licenseDays" placeholder="有效天数，例如 365；留空为永久" /></p><p><input id="licenseMachines" placeholder="允许机器数，默认 1" /></p><p><input id="licenseGrace" placeholder="离线宽限天数，默认 7" /></p><p><input id="licenseFeatures" placeholder="功能模块，默认 desktop；多个用逗号分隔" /></p><textarea id="licenseNotes" placeholder="授权备注，可选"></textarea><p><button onclick="createLicense()">生成授权码</button></p><p id="newLicense"></p></div>
       <div class="card"><h2>生成离线机器授权码</h2><p class="muted">客户包没有配置公网授权后台时，用这个。客户把激活页的客户机器码发给你，你在这里生成 <code>YUMA-LIC-v1...</code> 发回给客户。</p><input id="offlineCustomer" placeholder="客户公司名" /><p><input id="offlineMachineCode" placeholder="客户机器码，例如 YM-ABCD-..." /></p><p><input id="offlineDays" placeholder="有效天数，例如 365；留空为永久" /></p><p><input id="offlineFeatures" placeholder="功能模块，默认 desktop；多个用逗号分隔" /></p><p><button onclick="createOfflineLicense()">生成离线授权码</button></p><p id="newOfflineLicense"></p></div>
     </section>
    <section class="card"><h2>授权码</h2><div id="licenses"></div></section>
    <section class="card"><h2>已激活机器</h2><div id="activations"></div></section>
    <section class="card"><h2>客户</h2><div id="customers"></div></section>
    <section class="card"><h2>最近事件</h2><div id="events"></div></section>
  </main>
  <script>
    const $ = id => document.getElementById(id);
    const launchToken = new URLSearchParams(location.search).get('token') || '';
    if (launchToken) {
      localStorage.setItem('licenseAdminToken', launchToken);
      history.replaceState(null, '', location.pathname);
    }
    $('token').value = localStorage.getItem('licenseAdminToken') || '';
    const apiBasePath = location.pathname.replace(/\/admin\/?$/, '');
    function saveToken(){ localStorage.setItem('licenseAdminToken', $('token').value.trim()); load(); }
    async function api(path, options={}){
      const token = localStorage.getItem('licenseAdminToken') || $('token').value.trim();
      const res = await fetch(apiBasePath+path, { ...options, headers: { 'Content-Type':'application/json', Authorization: 'Bearer '+token, ...(options.headers||{}) } });
      const data = await res.json(); if(!res.ok) throw new Error(data.error || '请求失败'); return data;
    }
    function dt(v){ return v ? new Date(Number(v)).toLocaleString() : '永久'; }
    function esc(v){ return String(v ?? '').replace(/[&<>"]/g, s => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[s])); }
    function statusClass(v){ return v === 'active' ? 'ok' : (v === 'released' ? 'warn' : 'bad'); }
    function copy(text){ navigator.clipboard?.writeText(text).catch(()=>{}); }
     async function createCustomer(){ await api('/api/admin/customers',{method:'POST',body:JSON.stringify({name:$('customerName').value,contact:$('customerContact').value,notes:$('customerNotes').value})}); $('customerName').value=''; $('customerContact').value=''; $('customerNotes').value=''; await load(); }
     async function createLicense(){ const data = await api('/api/admin/licenses',{method:'POST',body:JSON.stringify({customerId:$('licenseCustomer').value,days:$('licenseDays').value,maxActivations:$('licenseMachines').value,offlineGraceDays:$('licenseGrace').value,features:$('licenseFeatures').value,notes:$('licenseNotes').value})}); $('newLicense').innerHTML = '新授权码：<code>'+esc(data.licenseKey)+'</code> <button class="secondary copy" onclick="copy(\\''+esc(data.licenseKey)+'\\')">复制</button>'; await navigator.clipboard?.writeText(data.licenseKey).catch(()=>{}); await load(); }
     async function createOfflineLicense(){ const data = await api('/api/admin/offline-license/issue',{method:'POST',body:JSON.stringify({customer:$('offlineCustomer').value,machineCode:$('offlineMachineCode').value,days:$('offlineDays').value,features:$('offlineFeatures').value})}); $('newOfflineLicense').innerHTML = '离线授权码：<code>'+esc(data.licenseKey)+'</code> <button class="secondary copy" onclick="copy(\\''+esc(data.licenseKey)+'\\')">复制</button>'; await navigator.clipboard?.writeText(data.licenseKey).catch(()=>{}); await load(); }
     async function post(path, body){ await api(path,{method:'POST',body:JSON.stringify(body)}); await load(); }
    async function editLicense(id, currentMachines, currentGrace, currentFeatures, currentNotes){
      const maxActivations = prompt('允许机器数', currentMachines);
      if(maxActivations === null) return;
      const offlineGraceDays = prompt('离线宽限天数', currentGrace);
      if(offlineGraceDays === null) return;
      const features = prompt('功能模块，逗号分隔', currentFeatures);
      if(features === null) return;
      const days = prompt('从今天起重新设置有效天数；留空表示永久；取消则不改到期日', '');
      const notes = prompt('备注', currentNotes || '');
      await post('/api/admin/licenses/update',{id,maxActivations,offlineGraceDays,features,notes, ...(days === null ? {} : {days})});
    }
    async function extendLicense(id){
      const days = prompt('要在当前到期日基础上续期多少天？', '365');
      if(days === null) return;
      await post('/api/admin/licenses/extend',{id,days});
    }
    async function exportBackup(){
      const data = await api('/api/admin/export');
      const blob = new Blob([JSON.stringify(data,null,2)], {type:'application/json'});
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'aladdin-license-backup-' + new Date().toISOString().slice(0,10) + '.json';
      a.click();
      URL.revokeObjectURL(url);
    }
    async function load(){
      const state = await api('/api/admin/state');
      const m = state.metrics || {};
      $('metrics').innerHTML = [
        ['客户数', m.customers], ['授权码', m.licenses], ['有效授权', m.activeLicenses], ['在线机器', m.activeMachines], ['30天内到期', m.expiringSoon]
      ].map(([k,v]) => '<div class="stat"><span class="muted">'+k+'</span><b>'+esc(v ?? 0)+'</b></div>').join('');
      $('licenseCustomer').innerHTML = state.customers.map(c=>'<option value="'+esc(c.id)+'">'+esc(c.name)+'</option>').join('');
      $('customers').innerHTML = '<table><tr><th>客户</th><th>状态</th><th>联系</th><th>操作</th></tr>' + state.customers.map(c => '<tr><td>'+esc(c.name)+'<br><span class="muted">'+esc(c.notes)+'</span></td><td class="'+statusClass(c.status)+'">'+esc(c.status)+'</td><td>'+esc(c.contact)+'</td><td><button class="secondary" onclick="post(\\'/api/admin/customers/status\\',{id:\\''+c.id+'\\',status:\\''+(c.status==='active'?'disabled':'active')+'\\'})">切换状态</button></td></tr>').join('') + '</table>';
      $('licenses').innerHTML = '<table><tr><th>客户</th><th>授权码</th><th>状态</th><th>机器</th><th>到期</th><th>功能</th><th>操作</th></tr>' + state.licenses.map(l => '<tr><td>'+esc(l.customer_name)+'<br><span class="muted">'+esc(l.notes)+'</span></td><td><code>'+esc(l.license_key)+'</code><br><button class="secondary copy" onclick="copy(\\''+esc(l.license_key)+'\\')">复制</button></td><td class="'+statusClass(l.status)+'">'+esc(l.status)+'</td><td>'+l.active_activations+'/'+l.max_activations+'</td><td>'+dt(l.expires_at)+'</td><td>'+esc((l.features||[]).join(', '))+'</td><td class="toolbar"><button class="secondary" onclick="editLicense(\\''+l.id+'\\',\\''+l.max_activations+'\\',\\''+l.offline_grace_days+'\\',\\''+esc((l.features||[]).join(', '))+'\\',\\''+esc(l.notes||'')+'\\')">编辑</button><button class="secondary" onclick="extendLicense(\\''+l.id+'\\')">续期</button><button class="danger" onclick="post(\\'/api/admin/licenses/revoke\\',{id:\\''+l.id+'\\'})">停用</button><button class="secondary" onclick="post(\\'/api/admin/licenses/enable\\',{id:\\''+l.id+'\\'})">启用</button></td></tr>').join('') + '</table>';
      $('activations').innerHTML = '<table><tr><th>客户</th><th>机器码</th><th>状态</th><th>设备</th><th>最近在线</th><th>操作</th></tr>' + state.activations.map(a => '<tr><td>'+esc(a.customer_name)+'</td><td><code>'+esc(a.machine_code)+'</code></td><td class="'+statusClass(a.status)+'">'+esc(a.status)+'</td><td>'+esc(a.hostname)+' '+esc(a.platform)+' '+esc(a.app_version)+'</td><td>'+dt(a.last_seen_at)+'</td><td class="toolbar"><button class="danger" onclick="post(\\'/api/admin/activations/revoke\\',{id:\\''+a.id+'\\'})">停用机器</button><button class="secondary" onclick="post(\\'/api/admin/activations/release\\',{id:\\''+a.id+'\\'})">释放席位</button><button class="secondary" onclick="post(\\'/api/admin/activations/enable\\',{id:\\''+a.id+'\\'})">启用</button></td></tr>').join('') + '</table>';
      $('events').innerHTML = '<table><tr><th>时间</th><th>事件</th><th>说明</th></tr>' + state.events.map(e => '<tr><td>'+dt(e.created_at)+'</td><td>'+esc(e.type)+'</td><td>'+esc(e.message)+'</td></tr>').join('') + '</table>';
    }
    load().catch(err => alert(err.message));
  </script>
</body>
</html>`;
}

function createLicenseServer() {
  return http.createServer(route);
}

if (require.main === module) {
  saveData();
  createLicenseServer().listen(PORT, HOST, () => {
    console.log(`Aladdin license server listening on http://${HOST}:${PORT}`);
    console.log(`Admin page: http://127.0.0.1:${PORT}/admin`);
    console.log(`Data file: ${DB_PATH}`);
  });
}

module.exports = {
  route,
  createLicenseServer,
};
