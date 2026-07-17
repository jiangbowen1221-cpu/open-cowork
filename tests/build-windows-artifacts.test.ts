import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { writeLegacyCleanupArtifacts } = require('../scripts/build-windows-artifacts.js');

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('build-windows artifacts helper', () => {
  it('copies legacy cleanup tools into the requested output directory', () => {
    const outputDir = fs.mkdtempSync(path.join(process.cwd(), '.tmp-build-win-artifacts-'));
    tempDirs.push(outputDir);

    const copiedPaths = writeLegacyCleanupArtifacts({
      projectRoot: process.cwd(),
      outputDir,
    });

    expect(copiedPaths).toHaveLength(2);
    expect(fs.existsSync(path.join(outputDir, '阿拉丁智能系统-旧版本清理.cmd'))).toBe(true);
    expect(fs.existsSync(path.join(outputDir, '阿拉丁智能系统-旧版本清理.ps1'))).toBe(true);

    const cmdContent = fs.readFileSync(
      path.join(outputDir, '阿拉丁智能系统-旧版本清理.cmd'),
      'utf8'
    );
    expect(cmdContent).toContain('ExecutionPolicy Bypass');
  });
});
