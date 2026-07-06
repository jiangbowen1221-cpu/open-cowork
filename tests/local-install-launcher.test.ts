import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);

describe('local internal install launcher', () => {
  it('creates a confirmation-based launcher for switching this machine to the internal build', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'scripts/create-local-install-launcher.js'),
      'utf8'
    );
    const packageJson = fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8');

    expect(packageJson).toContain('launcher:local-install');
    expect(source).toContain('本机切换到内部新版-双击我.cmd');
    expect(source).toContain('local-internal-install.ps1');
    expect(source).toContain('阿拉丁智能系统-3.3.1-win-x64-*-内部自用安装包.zip');
    expect(source).toContain('findLatestInternalPackage');
    expect(source).toContain('Read-Host');
    expect(source).toContain('默认保留聊天记录和配置');
    expect(source).toContain('不会清理 AppData');
    expect(source).toContain('一键安装-内部自用.cmd');
    expect(source).not.toContain('-RemoveAppData');
  });

  it('keeps the double-click cmd wrapper ASCII-only and delegates Unicode work to PowerShell', () => {
    const { launcherCmdContent, launcherPs1Content } = require('../scripts/create-local-install-launcher.js');

    const cmd = launcherCmdContent();
    const ps1 = launcherPs1Content();

    expect(cmd).toMatch(/powershell\.exe .*local-internal-install\.ps1/);
    expect(cmd).not.toMatch(/[^\x00-\x7F]/);
    expect(cmd).not.toMatch(/echo .*echo /);
    expect(ps1).toContain('阿拉丁智能系统 - 本机切换到内部新版');
    expect(ps1).toContain('Get-ChildItem');
    expect(ps1).toContain('Sort-Object LastWriteTime -Descending');
    expect(ps1).toContain('Expand-Archive');
    expect(ps1).toContain('一键安装-内部自用.cmd');
    expect(ps1).not.toContain('-RemoveAppData');
  });
});
