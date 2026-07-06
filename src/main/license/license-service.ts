import { app } from 'electron';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { logWarn } from '../utils/logger';

const APP_ID = 'com.yumaagent.app';
const LICENSE_DISABLED_MARKER = 'yuma-license-disabled.flag';
const LICENSE_SERVER_CONFIG_FILE = 'yuma-license-server.json';
const ONLINE_CHECK_TIMEOUT_MS = 8000;
const ONLINE_ACTIVATE_TIMEOUT_MS = 15000;
const ONLINE_DEACTIVATE_TIMEOUT_MS = 8000;
const LICENSE_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAA6KRWrx3NTBeU6834/XPDiW9rhk+kQeTrEfSj+L6kG4=
-----END PUBLIC KEY-----`;

export interface LicensePayload {
  version: 1;
  appId: string;
  licenseId: string;
  customer: string;
  machineId: string;
  issuedAt: number;
  expiresAt?: number;
  features?: string[];
}

export interface LicenseStatus {
  required: boolean;
  activated: boolean;
  machineCode: string;
  machineId: string;
  licensePath: string;
  mode?: 'offline' | 'online';
  serverUrl?: string;
  onlineGraceExpiresAt?: number;
  lastOnlineCheckAt?: number;
  license?: LicensePayload;
  error?: string;
}

export interface LicenseActivationResult {
  success: boolean;
  status: LicenseStatus;
  error?: string;
}

interface StoredLicense {
  key: string;
  signedLicenseKey?: string;
  onlineLicenseKey?: string;
  serverUrl?: string;
  onlineGraceExpiresAt?: number;
  lastOnlineCheckAt?: number;
  activatedAt: number;
}

interface OnlineLicenseResponse {
  ok?: boolean;
  active: boolean;
  signedLicenseKey?: string;
  graceExpiresAt?: number;
  serverTime?: number;
  customer?: string;
  features?: string[];
  error?: string;
}

function base64UrlDecode(value: string): Buffer {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padding = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(`${normalized}${padding}`, 'base64');
}

function safeJsonParse<T>(text: string): T | null {
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function normalizeMachineCode(value: string): string {
  return value
    .trim()
    .replace(/^YM-/i, '')
    .replace(/[^a-f0-9]/gi, '')
    .toLowerCase();
}

function formatMachineCode(machineId: string): string {
  return `YM-${machineId.toUpperCase().match(/.{1,4}/g)?.join('-') || machineId.toUpperCase()}`;
}

function readWindowsMachineGuid(): string {
  if (process.platform !== 'win32') {
    return '';
  }
  try {
    const output = execFileSync(
      'reg',
      ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'],
      { encoding: 'utf8', windowsHide: true }
    );
    const match = output.match(/MachineGuid\s+REG_SZ\s+([^\r\n]+)/i);
    return match?.[1]?.trim() || '';
  } catch (error) {
    logWarn('[License] Failed to read Windows MachineGuid:', error);
    return '';
  }
}

function readLinuxMachineId(): string {
  for (const filePath of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
    try {
      if (fs.existsSync(filePath)) {
        return fs.readFileSync(filePath, 'utf8').trim();
      }
    } catch {
      // ignore and try the next source
    }
  }
  return '';
}

function getMachineFingerprintSource(): string {
  const platformSpecificId =
    process.platform === 'win32'
      ? readWindowsMachineGuid()
      : process.platform === 'linux'
        ? readLinuxMachineId()
        : os.hostname();

  return [
    APP_ID,
    process.platform,
    os.arch(),
    platformSpecificId || os.hostname(),
  ].join('|');
}

export class LicenseService {
  private readonly licensePath: string;

  constructor() {
    this.licensePath = path.join(app.getPath('userData'), 'license.json');
  }

  private getLicenseServerUrl(): string {
    const envUrl = process.env.YUMA_LICENSE_SERVER_URL?.trim();
    if (envUrl) {
      return envUrl.replace(/\/+$/, '');
    }

    const candidates = [
      process.resourcesPath ? path.join(process.resourcesPath, LICENSE_SERVER_CONFIG_FILE) : '',
      process.execPath ? path.join(path.dirname(process.execPath), LICENSE_SERVER_CONFIG_FILE) : '',
      path.join(__dirname, '..', '..', 'resources', LICENSE_SERVER_CONFIG_FILE),
    ].filter(Boolean);

    for (const candidate of candidates) {
      try {
        if (!fs.existsSync(candidate)) {
          continue;
        }
        const parsed = safeJsonParse<{ serverUrl?: string }>(fs.readFileSync(candidate, 'utf8'));
        const serverUrl = parsed?.serverUrl?.trim();
        if (serverUrl) {
          return serverUrl.replace(/\/+$/, '');
        }
      } catch (error) {
        logWarn('[License] Failed to read license server config:', error);
      }
    }

    return '';
  }

  private hasLicenseDisabledMarker(): boolean {
    const candidates = [
      process.resourcesPath ? path.join(process.resourcesPath, LICENSE_DISABLED_MARKER) : '',
      process.execPath ? path.join(path.dirname(process.execPath), LICENSE_DISABLED_MARKER) : '',
    ].filter(Boolean);
    return candidates.some((candidate) => {
      try {
        return fs.existsSync(candidate);
      } catch {
        return false;
      }
    });
  }

  isRequired(): boolean {
    return (
      app.isPackaged &&
      process.env.YUMA_AGENT_LICENSE_DISABLED !== '1' &&
      !this.hasLicenseDisabledMarker()
    );
  }

  getMachineId(): string {
    return crypto.createHash('sha256').update(getMachineFingerprintSource()).digest('hex');
  }

  getMachineCode(): string {
    return formatMachineCode(this.getMachineId());
  }

  async getStatus(): Promise<LicenseStatus> {
    const machineId = this.getMachineId();
    const serverUrl = this.getLicenseServerUrl();
    const baseStatus: LicenseStatus = {
      required: this.isRequired(),
      activated: !this.isRequired(),
      machineCode: formatMachineCode(machineId),
      machineId,
      licensePath: this.licensePath,
      mode: serverUrl ? 'online' : 'offline',
      serverUrl,
    };

    if (!this.isRequired()) {
      return baseStatus;
    }

    const stored = this.readStoredLicense();
    if (!stored) {
      return { ...baseStatus, activated: false };
    }

    if (serverUrl && stored.onlineLicenseKey) {
      return this.getOnlineStatus(baseStatus, stored, serverUrl);
    }

    const verified = this.verifyLicenseKey(stored.signedLicenseKey || stored.key);
    if (!verified.valid) {
      return { ...baseStatus, activated: false, error: verified.error };
    }

    return {
      ...baseStatus,
      activated: true,
      license: verified.payload,
    };
  }

  async activate(licenseKey: string): Promise<LicenseActivationResult> {
    const serverUrl = this.getLicenseServerUrl();
    if (serverUrl && !licenseKey.trim().startsWith('YUMA-LIC-v1.')) {
      return this.activateOnline(licenseKey, serverUrl);
    }

    const verified = this.verifyLicenseKey(licenseKey);
    if (!verified.valid) {
      return {
        success: false,
        status: await this.getStatus(),
        error: verified.error,
      };
    }

    fs.mkdirSync(path.dirname(this.licensePath), { recursive: true });
    const stored: StoredLicense = {
      key: licenseKey.trim(),
      activatedAt: Date.now(),
    };
    fs.writeFileSync(this.licensePath, JSON.stringify(stored, null, 2), 'utf8');

    return {
      success: true,
      status: await this.getStatus(),
    };
  }

  async deactivate(): Promise<LicenseStatus> {
    try {
      const stored = this.readStoredLicense();
      const serverUrl = this.getLicenseServerUrl() || stored?.serverUrl || '';
      if (stored?.onlineLicenseKey && serverUrl) {
        await this.releaseOnlineActivation(stored, serverUrl);
      }
      if (fs.existsSync(this.licensePath)) {
        fs.unlinkSync(this.licensePath);
      }
    } catch (error) {
      logWarn('[License] Failed to remove license file:', error);
    }
    return this.getStatus();
  }

  private async releaseOnlineActivation(stored: StoredLicense, serverUrl: string): Promise<void> {
    try {
      await this.postOnlineLicense(
        serverUrl,
        '/api/license/deactivate',
        {
          licenseKey: stored.onlineLicenseKey,
          machineId: this.getMachineId(),
          machineCode: this.getMachineCode(),
          hostname: os.hostname(),
          platform: process.platform,
          arch: os.arch(),
          appVersion: app.getVersion(),
        },
        ONLINE_DEACTIVATE_TIMEOUT_MS
      );
    } catch (error) {
      logWarn('[License] Failed to release online activation:', error);
    }
  }

  private async activateOnline(
    licenseKey: string,
    serverUrl: string
  ): Promise<LicenseActivationResult> {
    try {
      const response = await this.postOnlineLicense(
        serverUrl,
        '/api/license/activate',
        {
          licenseKey: licenseKey.trim(),
          machineId: this.getMachineId(),
          machineCode: this.getMachineCode(),
          hostname: os.hostname(),
          platform: process.platform,
          arch: os.arch(),
          appVersion: app.getVersion(),
        },
        ONLINE_ACTIVATE_TIMEOUT_MS
      );

      if (!response.active || !response.signedLicenseKey) {
        return {
          success: false,
          status: await this.getStatus(),
          error: response.error || '在线授权失败',
        };
      }

      const verified = this.verifyLicenseKey(response.signedLicenseKey);
      if (!verified.valid) {
        return {
          success: false,
          status: await this.getStatus(),
          error: `授权服务器返回的签名无效：${verified.error}`,
        };
      }

      const stored: StoredLicense = {
        key: response.signedLicenseKey,
        signedLicenseKey: response.signedLicenseKey,
        onlineLicenseKey: licenseKey.trim(),
        serverUrl,
        onlineGraceExpiresAt: response.graceExpiresAt,
        lastOnlineCheckAt: Date.now(),
        activatedAt: Date.now(),
      };
      fs.mkdirSync(path.dirname(this.licensePath), { recursive: true });
      fs.writeFileSync(this.licensePath, JSON.stringify(stored, null, 2), 'utf8');

      return {
        success: true,
        status: await this.getStatus(),
      };
    } catch (error) {
      return {
        success: false,
        status: await this.getStatus(),
        error: error instanceof Error ? error.message : '在线授权服务不可用',
      };
    }
  }

  private async getOnlineStatus(
    baseStatus: LicenseStatus,
    stored: StoredLicense,
    serverUrl: string
  ): Promise<LicenseStatus> {
    try {
      const response = await this.postOnlineLicense(
        serverUrl,
        '/api/license/check',
        {
          licenseKey: stored.onlineLicenseKey,
          machineId: this.getMachineId(),
          machineCode: this.getMachineCode(),
          hostname: os.hostname(),
          platform: process.platform,
          arch: os.arch(),
          appVersion: app.getVersion(),
        },
        ONLINE_CHECK_TIMEOUT_MS
      );

      if (!response.active) {
        return {
          ...baseStatus,
          activated: false,
          error: response.error || '在线授权已停用',
        };
      }

      const signedLicenseKey = response.signedLicenseKey || stored.signedLicenseKey || stored.key;
      const verified = this.verifyLicenseKey(signedLicenseKey);
      if (!verified.valid) {
        return { ...baseStatus, activated: false, error: verified.error };
      }

      const refreshed: StoredLicense = {
        ...stored,
        key: signedLicenseKey,
        signedLicenseKey,
        serverUrl,
        onlineGraceExpiresAt: response.graceExpiresAt,
        lastOnlineCheckAt: Date.now(),
      };
      fs.writeFileSync(this.licensePath, JSON.stringify(refreshed, null, 2), 'utf8');

      return {
        ...baseStatus,
        activated: true,
        onlineGraceExpiresAt: response.graceExpiresAt,
        lastOnlineCheckAt: refreshed.lastOnlineCheckAt,
        license: verified.payload,
      };
    } catch (error) {
      const signedLicenseKey = stored.signedLicenseKey || stored.key;
      const verified = this.verifyLicenseKey(signedLicenseKey);
      const graceExpiresAt = stored.onlineGraceExpiresAt || 0;
      if (verified.valid && graceExpiresAt > Date.now()) {
        return {
          ...baseStatus,
          activated: true,
          onlineGraceExpiresAt: graceExpiresAt,
          lastOnlineCheckAt: stored.lastOnlineCheckAt,
          license: verified.payload,
          error: '授权服务器暂时不可用，当前处于离线宽限期',
        };
      }

      return {
        ...baseStatus,
        activated: false,
        error: error instanceof Error ? error.message : '在线授权服务不可用，离线宽限期已结束',
      };
    }
  }

  private async postOnlineLicense(
    serverUrl: string,
    endpoint: string,
    body: Record<string, unknown>,
    timeoutMs: number
  ): Promise<OnlineLicenseResponse> {
    const response = await fetch(`${serverUrl}${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': `YumaAgent/${app.getVersion()}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });

    const text = await response.text();
    const parsed = safeJsonParse<OnlineLicenseResponse>(text);
    if (!response.ok) {
      throw new Error(parsed?.error || `授权服务器返回 ${response.status}`);
    }
    if (!parsed) {
      throw new Error('授权服务器返回内容无法解析');
    }
    return parsed;
  }

  private readStoredLicense(): StoredLicense | null {
    try {
      if (!fs.existsSync(this.licensePath)) {
        return null;
      }
      return safeJsonParse<StoredLicense>(fs.readFileSync(this.licensePath, 'utf8'));
    } catch (error) {
      logWarn('[License] Failed to read license file:', error);
      return null;
    }
  }

  private verifyLicenseKey(
    licenseKey: string
  ): { valid: true; payload: LicensePayload } | { valid: false; error: string } {
    const trimmed = licenseKey.trim();
    const prefix = 'YUMA-LIC-v1.';
    if (!trimmed.startsWith(prefix)) {
      return { valid: false, error: '授权码格式不正确' };
    }

    const parts = trimmed.slice(prefix.length).split('.');
    if (parts.length !== 2) {
      return { valid: false, error: '授权码结构不完整' };
    }

    const [payloadPart, signaturePart] = parts;
    let payload: LicensePayload | null = null;
    try {
      payload = safeJsonParse<LicensePayload>(base64UrlDecode(payloadPart).toString('utf8'));
    } catch {
      return { valid: false, error: '授权码内容无法解析' };
    }

    if (!payload) {
      return { valid: false, error: '授权码内容无法解析' };
    }

    const signature = base64UrlDecode(signaturePart);
    const validSignature = crypto.verify(
      null,
      Buffer.from(payloadPart),
      LICENSE_PUBLIC_KEY,
      signature
    );
    if (!validSignature) {
      return { valid: false, error: '授权码签名无效' };
    }

    if (payload.version !== 1 || payload.appId !== APP_ID) {
      return { valid: false, error: '授权码不适用于当前应用' };
    }

    if (normalizeMachineCode(payload.machineId) !== this.getMachineId()) {
      return { valid: false, error: '授权码不适用于当前电脑' };
    }

    if (payload.expiresAt && payload.expiresAt < Date.now()) {
      return { valid: false, error: '授权码已过期' };
    }

    return { valid: true, payload };
  }
}
