import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import {
  BUILTIN_GUI_OPERATE_SERVER_ID,
  buildGuiVisionAttestation,
  isTrustedBundledGuiServerDefinition,
  verifyGuiVisionAttestation,
} from '../src/main/mcp/gui-vision-attestation';

describe('bundled GUI vision attestation', () => {
  const roots: string[] = [];

  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  it('trusts only the locked built-in GUI server without user-controlled environment', () => {
    const trusted = {
      id: BUILTIN_GUI_OPERATE_SERVER_ID,
      name: 'GUI_Operate',
      type: 'stdio' as const,
      command: 'node',
      args: ['C:/app/resources/mcp/gui-operate-server.js'],
      env: {},
      enabled: true,
    };

    expect(
      isTrustedBundledGuiServerDefinition({
        config: trusted,
        resolvedArgs: trusted.args,
        trustedArgs: trusted.args,
      })
    ).toBe(true);
    expect(
      isTrustedBundledGuiServerDefinition({
        config: { ...trusted, id: 'user-server' },
        resolvedArgs: trusted.args,
        trustedArgs: trusted.args,
      })
    ).toBe(false);
    expect(
      isTrustedBundledGuiServerDefinition({
        config: { ...trusted, env: { NODE_OPTIONS: '--require C:/tmp/inject.js' } },
        resolvedArgs: trusted.args,
        trustedArgs: trusted.args,
      })
    ).toBe(false);
  });

  it('accepts only a fresh PNG from the GUI verification directory with matching bytes', async () => {
    const root = await mkdtemp(join(tmpdir(), 'aladdin-gui-attestation-'));
    roots.push(root);
    const screenshotPath = join(
      root,
      'yuma-agent',
      'gui_operate',
      'screenshots',
      `gui_verify_${Date.now()}.png`
    );
    await mkdir(join(screenshotPath, '..'), { recursive: true });
    const bytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
      'base64'
    );
    await writeFile(screenshotPath, bytes);
    const capturedAt = Date.now();
    const attestation = buildGuiVisionAttestation({
      screenshotPath,
      screenshotBytes: bytes,
      capturedAt,
      displayIndex: 0,
    });

    expect(
      verifyGuiVisionAttestation({
        toolName: 'mcp__GUI_Operate__gui_verify_vision',
        trustedBuiltinTool: true,
        output: attestation,
        traceTimestamp: capturedAt - 100,
        startupTimestamp: capturedAt - 500,
      })
    ).toMatchObject({
      trusted: true,
      screenshotHash: attestation.screenshot_sha256,
      freshCapture: true,
    });

    await writeFile(screenshotPath, Buffer.concat([bytes, Buffer.from('tampered')]));
    expect(
      verifyGuiVisionAttestation({
        toolName: 'mcp__GUI_Operate__gui_verify_vision',
        trustedBuiltinTool: true,
        output: attestation,
        traceTimestamp: capturedAt - 100,
        startupTimestamp: capturedAt - 500,
      }).trusted
    ).toBe(false);

    await writeFile(screenshotPath, bytes);
    expect(
      verifyGuiVisionAttestation({
        toolName: 'mcp__GUI_Operate__gui_verify_vision',
        trustedBuiltinTool: false,
        output: attestation,
        traceTimestamp: capturedAt - 100,
        startupTimestamp: capturedAt - 500,
      })
    ).toMatchObject({ trusted: false, reason: 'untrusted-execution-provenance' });
  });
});
