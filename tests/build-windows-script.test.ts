import { afterEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const scriptPath = path.resolve(process.cwd(), 'scripts/build-windows.js');
const require = createRequire(import.meta.url);
const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('build-windows helper', () => {
  it.runIf(process.platform === 'win32')(
    'creates delivery ZIPs from Unicode paths containing repeated spaces',
    async () => {
      const { zipDirectory } = require('../scripts/package-windows-delivery.js');
      const root = fs.mkdtempSync(path.join(process.cwd(), '.tmp-交付  路径-'));
      tempDirs.push(root);
      const sourceDir = path.join(root, '客户  安装包');
      const zipPath = path.join(root, '客户  安装包.zip');
      fs.mkdirSync(sourceDir, { recursive: true });
      fs.writeFileSync(path.join(sourceDir, '说明.txt'), 'delivery-ok', 'utf8');

      await zipDirectory(sourceDir, zipPath);

      expect(fs.statSync(zipPath).size).toBeGreaterThan(0);
    }
  );

  it('quotes local Electron paths before forwarding them through the Windows shell', () => {
    const { shellQuoteConfigValue } = require('../scripts/build-windows.js');

    expect(shellQuoteConfigValue('C:\\runtime\\electron')).toBe('C:\\runtime\\electron');
    expect(shellQuoteConfigValue('D:\\deepseek  runtime\\electron')).toBe(
      '"D:\\deepseek  runtime\\electron"'
    );
  });

  it('exits early on non-Windows hosts to avoid misleading runs', () => {
    const source = fs.readFileSync(scriptPath, 'utf8');

    expect(source).toContain("if (process.platform !== 'win32') {");
    expect(source).toContain('Skipping build.');
    expect(source).toContain('process.exit(0);');
  });

  it('copies legacy cleanup helpers into the Windows release output after a successful build', () => {
    const source = fs.readFileSync(scriptPath, 'utf8');

    expect(source).toContain(
      "const { writeLegacyCleanupArtifacts } = require('./build-windows-artifacts');"
    );
    expect(source).toContain('writeLegacyCleanupArtifacts({');
    expect(source).toContain('Added legacy cleanup helper:');
  });

  it('packages the successful Windows variant into an explicit delivery zip', () => {
    const variantSource = fs.readFileSync(
      path.resolve(process.cwd(), 'scripts/build-windows-variant.js'),
      'utf8'
    );
    const deliverySource = fs.readFileSync(
      path.resolve(process.cwd(), 'scripts/package-windows-delivery.js'),
      'utf8'
    );

    expect(variantSource).toContain('package-windows-delivery.js');
    expect(variantSource).toContain('app');
    expect(variantSource).toContain('variant');
    expect(deliverySource).toContain('客户受控安装包');
    expect(deliverySource).toContain('内部自用安装包');
    expect(deliverySource).toContain('一键安装-客户受控.cmd');
    expect(deliverySource).toContain('一键安装-内部自用.cmd');
    expect(deliverySource).toContain('install-customer.ps1');
    expect(deliverySource).toContain('install-internal.ps1');
    expect(deliverySource).toContain('阿拉丁智能系统-旧版本清理.cmd');
    expect(deliverySource).toContain('& $cleanupPs1 -Silent');
    expect(deliverySource).toContain('默认保留聊天记录和配置');
    expect(deliverySource).not.toContain('阿拉丁智能系统-旧版本清理.cmd" -RemoveAppData');
    expect(deliverySource).toContain('Customer build must not contain yuma-license-disabled.flag');
    expect(deliverySource).toContain('Internal build must contain yuma-license-disabled.flag');
  });

  it('copies the third-party notice and the complete Apache license into app deliveries', () => {
    const { copyThirdPartyNotices } = require('../scripts/package-windows-delivery.js');
    const targetDir = fs.mkdtempSync(path.join(process.cwd(), '.tmp-third-party-notices-'));
    tempDirs.push(targetDir);

    const copied = copyThirdPartyNotices(targetDir);

    expect(copied.map((entry: string) => path.basename(entry))).toEqual([
      'THIRD-PARTY-NOTICES.md',
      'Apache-2.0.txt',
    ]);
    expect(fs.readFileSync(path.join(targetDir, 'THIRD-PARTY-NOTICES.md'), 'utf8')).toContain(
      'Grok Build source reference'
    );
    expect(fs.readFileSync(path.join(targetDir, 'Apache-2.0.txt'), 'utf8')).toContain(
      'Apache License'
    );
  });

  it('documents customer-side DeepSeek-Harness setup without embedding credentials', () => {
    const { appReadme } = require('../scripts/package-windows-delivery.js');

    const readme = appReadme('customer');

    expect(readme).toContain('设置 → DeepSeek-Harness');
    expect(readme).toContain('一键初始化');
    expect(readme).toContain('密钥只写入本机独立的 DSH_HOME');
    expect(readme).not.toMatch(/sk-[A-Za-z0-9]{20,}/);
  });

  it('packages the graphical license admin console as a self-contained private zip', () => {
    const packageJson = fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8');
    const deliverySource = fs.readFileSync(
      path.resolve(process.cwd(), 'scripts/package-windows-delivery.js'),
      'utf8'
    );

    expect(packageJson).toContain('package:license-admin');
    expect(deliverySource).toContain('授权管理后台');
    expect(deliverySource).toContain('yuma-license-private-key-DO-NOT-SHARE.pem');
    expect(deliverySource).toContain('license-server');
    expect(deliverySource).toContain('resources/node/win32-x64');
    expect(deliverySource).toContain('双击打开授权管理后台.cmd');
    expect(deliverySource).toContain('授权后台使用说明-先读我.txt');
    expect(deliverySource).toContain('线上部署说明-公网授权服务.txt');
    expect(deliverySource).toContain('adminRootLauncherCmd');
    expect(deliverySource).toContain('adminQuickStartReadme');
    expect(deliverySource).toContain('adminOnlineDeploymentReadme');
  });

  it('keeps delivery install cmd wrappers ASCII-only and runs Unicode install steps in PowerShell', () => {
    const { appInstallCmd, appInstallPs1 } = require('../scripts/package-windows-delivery.js');

    const cmd = appInstallCmd(
      'internal',
      '阿拉丁智能系统-3.3.1-win-x64-内部自用版.exe',
      'install-internal.ps1'
    );
    const ps1 = appInstallPs1('internal', '阿拉丁智能系统-3.3.1-win-x64-内部自用版.exe');

    expect(cmd).toContain('powershell.exe');
    expect(cmd).toContain('install-internal.ps1');
    // eslint-disable-next-line no-control-regex
    expect(cmd).not.toMatch(/[^\x00-\x7F]/);
    expect(cmd).not.toMatch(/echo .*echo /);
    expect(ps1).toContain('阿拉丁智能系统内部自用版安装助手');
    expect(ps1).toContain('阿拉丁智能系统-旧版本清理.ps1');
    expect(ps1).toContain('-Silent');
    expect(ps1).toContain('Start-Process');
    expect(ps1).toContain('$env:LOCALAPPDATA');
    expect(ps1).toContain('Programs\\阿拉丁智能系统');
    expect(ps1).toContain('"/D=$targetDir"');
    expect(ps1).not.toContain('-RemoveAppData');
  });
});
