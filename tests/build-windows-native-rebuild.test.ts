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
  });
});
