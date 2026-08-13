import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const scriptPath = path.join(process.cwd(), 'scripts', 'build-windows.js');
const script = fs.readFileSync(scriptPath, 'utf8');

describe('Windows packaging native module guardrails', () => {
  it('rebuilds better-sqlite3 for Electron before invoking the Windows package build', () => {
    const rebuildIndex = script.indexOf('ensureElectronNativeModules');
    const buildIndex = script.indexOf("['run', 'build'");

    expect(rebuildIndex).toBeGreaterThanOrEqual(0);
    expect(buildIndex).toBeGreaterThanOrEqual(0);
    expect(rebuildIndex).toBeLessThan(buildIndex);
    expect(script).toContain("['run', 'rebuild']");
  });

  it('runs the packaged app smoke test after electron-builder finishes', () => {
    expect(script).toContain('verifyPackagedSmokeTest');
    expect(script).toContain('--smoke-test');
    expect(script).toContain('better-sqlite3');
    expect(script).toContain('YUMA_AGENT_SMOKE_TEST_USER_DATA_DIR');
  });

  it('supports an isolated release directory when the default unpacked app is running', () => {
    expect(script).toContain('YUMA_RELEASE_DIR');
    expect(script).toContain('--config.directories.output=');
  });

  it('restores better-sqlite3 for the Node test runtime after packaging exits', () => {
    const exitHandlerStart = script.indexOf("child.on('exit'");
    const errorHandlerStart = script.indexOf("child.on('error'");
    const exitHandler = script.slice(exitHandlerStart, errorHandlerStart);

    expect(exitHandlerStart).toBeGreaterThanOrEqual(0);
    expect(errorHandlerStart).toBeGreaterThan(exitHandlerStart);
    expect(exitHandler).toContain('finally');
    expect(exitHandler).toContain('restoreNodeNativeModules(env)');
    expect(script).toContain("['rebuild', 'better-sqlite3']");
  });
});
