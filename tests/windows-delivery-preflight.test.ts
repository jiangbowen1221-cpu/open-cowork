import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('windows delivery preflight', () => {
  it('checks packages, private-key leakage, admin launcher, and stale desktop shortcuts', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'scripts/windows-delivery-preflight.js'),
      'utf8'
    );

    expect(source).toContain('findDesktopShortcuts');
    expect(source).toContain('findLatestPackage');
    expect(source).toContain('D:\\\\软件下载\\\\新版驭马智能体\\\\yuma-agent');
    expect(source).toContain('install-customer\\.ps1');
    expect(source).toContain('install-internal\\.ps1');
    expect(source).toContain('runInstalledAppSmokeTest');
    expect(source).toContain('runPackagedAppIdentityAudit');
    expect(source).toContain('audit-packaged-app-identity.js');
    expect(source).toContain('Packaged Application Identity Audit');
    expect(source).toContain('--smoke-test');
    expect(source).toContain('better-sqlite3 native module ABI');
    expect(source).toContain('HasPrivateKey');
    expect(source).toContain('HasAdminLauncher');
    expect(source).toContain('HasNodeExe');
    expect(source).toContain('双击打开授权管理后台\\.cmd');
    expect(source).toContain('授权后台使用说明-先读我\\.txt');
    expect(source).toContain('线上部署说明-公网授权服务\\.txt');
    expect(source).toContain('客户受控安装包');
    expect(source).toContain('内部自用安装包');
    expect(source).toContain('授权管理后台');
    expect(source).toContain('THIRD-PARTY-NOTICES\\.md');
    expect(source).toContain('Apache-2\\.0\\.txt');
  });

  it('requires both third-party files in every customer and internal application package', async () => {
    const module = await import('../scripts/windows-delivery-preflight.js');
    const appSpecs = module.EXPECTED_PACKAGE_PATTERNS.filter(
      (spec: { label: string }) => spec.label !== '授权管理后台'
    );

    expect(appSpecs).toHaveLength(2);
    for (const spec of appSpecs) {
      const patterns = spec.requiredEntries.map((entry: RegExp) => entry.source);
      expect(patterns).toContain('THIRD-PARTY-NOTICES\\.md$');
      expect(patterns).toContain('Apache-2\\.0\\.txt$');
    }
  });

  it('exposes a package script so the user can run the check without editing code', () => {
    const packageJson = fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8');

    expect(packageJson).toContain('preflight:delivery');
    expect(packageJson).toContain('node scripts/windows-delivery-preflight.js');
  });

  it('treats a skipped installed-app smoke test as a release blocker', async () => {
    const module = await import('../scripts/windows-delivery-preflight.js');

    expect(
      module.getInstalledSmokeProblems({ Skipped: true, Reason: 'desktop shortcut not found' })
    ).toEqual([expect.stringMatching(/skipped|跳过|shortcut/i)]);
  });
});
