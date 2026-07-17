import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(import.meta.dirname, '..');
const auditScript = path.join(repoRoot, 'scripts', 'audit-product-identity.js');

describe('product identity audit', () => {
  it('rejects upstream project identity from customer-delivery surfaces', () => {
    const output = execFileSync(process.execPath, [auditScript, '--root', repoRoot], {
      cwd: repoRoot,
      encoding: 'utf8',
    });

    expect(output).toContain('Product identity audit passed');
  });

  it('allows GitHub references owned by bundled skills', () => {
    const output = execFileSync(process.execPath, [auditScript, '--root', repoRoot, '--explain'], {
      cwd: repoRoot,
      encoding: 'utf8',
    });

    expect(output).toContain('resources/skills/**: excluded');
  });

  it('uses the Aladdin application id for packaging and the Windows taskbar', () => {
    const builder = fs.readFileSync(path.join(repoRoot, 'electron-builder.yml'), 'utf8');
    const main = fs.readFileSync(path.join(repoRoot, 'src/main/index.ts'), 'utf8');

    expect(builder).toContain('appId: com.aladdin.intelligent');
    expect(main).toContain("app.setAppUserModelId('com.aladdin.intelligent')");
  });

  it('allows historical product names only in the legacy cleanup helper', () => {
    const fixtureRoot = fs.mkdtempSync(path.join(repoRoot, '.tmp-product-audit-'));
    try {
      fs.writeFileSync(
        path.join(fixtureRoot, '阿拉丁智能系统-旧版本清理.ps1'),
        'Remove-Item "Open Cowork"',
        'utf8'
      );

      const output = execFileSync(process.execPath, [auditScript, '--artifact', fixtureRoot], {
        cwd: repoRoot,
        encoding: 'utf8',
      });
      expect(output).toContain('Product identity audit passed');
    } finally {
      fs.rmSync(fixtureRoot, { recursive: true, force: true });
    }
  });
});
