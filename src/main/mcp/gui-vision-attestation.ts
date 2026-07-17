import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { basename, resolve } from 'node:path';

export const BUNDLED_GUI_VERIFY_TOOL_NAME = 'mcp__GUI_Operate__gui_verify_vision';
export const BUILTIN_GUI_OPERATE_SERVER_ID = 'builtin-gui-operate';
export const GUI_VISION_ATTESTATION_SOURCE = 'aladdin-bundled-gui-operate';
export const GUI_VISION_ATTESTATION_VERSION = 1;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_CAPTURE_AGE_MS = 2 * 60_000;
const MAX_CAPTURE_DURATION_MS = 2 * 60_000;
const MAX_FILE_TIME_SKEW_MS = 60_000;

export function isTrustedBundledGuiServerDefinition(input: {
  config: {
    id: string;
    name: string;
    type: string;
    command?: string;
    env?: Record<string, string>;
    enabled: boolean;
  };
  resolvedArgs: readonly string[];
  trustedArgs: readonly string[];
}): boolean {
  const { config } = input;
  return (
    config.id === BUILTIN_GUI_OPERATE_SERVER_ID &&
    config.name === 'GUI_Operate' &&
    config.type === 'stdio' &&
    config.command === 'node' &&
    config.enabled === true &&
    Object.keys(config.env || {}).length === 0 &&
    JSON.stringify(input.resolvedArgs) === JSON.stringify(input.trustedArgs)
  );
}

export interface GuiVisionAttestation {
  verification_source: typeof GUI_VISION_ATTESTATION_SOURCE;
  attestation_version: typeof GUI_VISION_ATTESTATION_VERSION;
  fresh_capture: true;
  captured_at: number;
  screenshot_sha256: string;
  screenshot_size: number;
  screenshot_path: string;
  display_index: number;
}

export function buildGuiVisionAttestation(input: {
  screenshotPath: string;
  screenshotBytes: Buffer;
  capturedAt: number;
  displayIndex: number;
}): GuiVisionAttestation {
  return {
    verification_source: GUI_VISION_ATTESTATION_SOURCE,
    attestation_version: GUI_VISION_ATTESTATION_VERSION,
    fresh_capture: true,
    captured_at: input.capturedAt,
    screenshot_sha256: createHash('sha256').update(input.screenshotBytes).digest('hex'),
    screenshot_size: input.screenshotBytes.byteLength,
    screenshot_path: input.screenshotPath,
    display_index: input.displayIndex,
  };
}

export interface VerifiedGuiVisionAttestation {
  trusted: boolean;
  reason?: string;
  screenshotHash?: string;
  screenshotSize?: number;
  capturedAt?: number;
  freshCapture?: boolean;
}

export function verifyGuiVisionAttestation(input: {
  toolName: string;
  trustedBuiltinTool: boolean;
  output: Record<string, unknown>;
  traceTimestamp: number;
  startupTimestamp?: number;
  now?: number;
}): VerifiedGuiVisionAttestation {
  const reject = (reason: string): VerifiedGuiVisionAttestation => ({ trusted: false, reason });
  if (input.toolName !== BUNDLED_GUI_VERIFY_TOOL_NAME) return reject('untrusted-tool');
  if (!input.trustedBuiltinTool) return reject('untrusted-execution-provenance');
  if (input.output.verification_source !== GUI_VISION_ATTESTATION_SOURCE) {
    return reject('untrusted-server');
  }
  if (input.output.attestation_version !== GUI_VISION_ATTESTATION_VERSION) {
    return reject('unsupported-attestation');
  }
  if (input.output.fresh_capture !== true) return reject('reused-screenshot');
  if (typeof input.output.screenshot_path !== 'string') return reject('missing-screenshot-path');
  if (!isTrustedGuiScreenshotPath(input.output.screenshot_path)) {
    return reject('screenshot-outside-trusted-directory');
  }
  const capturedAt = input.output.captured_at;
  const declaredHash = input.output.screenshot_sha256;
  const declaredSize = input.output.screenshot_size;
  if (!Number.isFinite(capturedAt) || typeof capturedAt !== 'number') {
    return reject('missing-capture-time');
  }
  if (typeof declaredHash !== 'string' || !/^[a-f0-9]{64}$/i.test(declaredHash)) {
    return reject('missing-screenshot-hash');
  }
  if (!Number.isSafeInteger(declaredSize) || (declaredSize as number) <= 8) {
    return reject('invalid-screenshot-size');
  }
  if (input.startupTimestamp === undefined || capturedAt < input.startupTimestamp) {
    return reject('screenshot-not-after-startup');
  }
  if (
    capturedAt < input.traceTimestamp - 5_000 ||
    capturedAt - input.traceTimestamp > MAX_CAPTURE_DURATION_MS
  ) {
    return reject('capture-time-outside-tool-call');
  }
  if ((input.now ?? Date.now()) - capturedAt > MAX_CAPTURE_AGE_MS) {
    return reject('stale-screenshot');
  }

  try {
    const screenshot = readFileSync(input.output.screenshot_path);
    const fileStat = statSync(input.output.screenshot_path);
    if (!fileStat.isFile()) return reject('screenshot-not-file');
    if (Math.abs(fileStat.mtimeMs - capturedAt) > MAX_FILE_TIME_SKEW_MS) {
      return reject('screenshot-file-time-mismatch');
    }
    if (
      screenshot.byteLength !== declaredSize ||
      !screenshot.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)
    ) {
      return reject('invalid-png-bytes');
    }
    const actualHash = createHash('sha256').update(screenshot).digest('hex');
    if (actualHash.toLowerCase() !== declaredHash.toLowerCase()) {
      return reject('screenshot-hash-mismatch');
    }
    return {
      trusted: true,
      screenshotHash: actualHash,
      screenshotSize: screenshot.byteLength,
      capturedAt,
      freshCapture: true,
    };
  } catch {
    return reject('missing-or-unreadable-screenshot');
  }
}

function isTrustedGuiScreenshotPath(candidate: string): boolean {
  const normalized = resolve(candidate).replace(/\\/g, '/').toLocaleLowerCase('en-US');
  if (!normalized.includes('/yuma-agent/gui_operate/screenshots/')) return false;
  return /^gui_verify_\d+\.png$/i.test(basename(normalized));
}
