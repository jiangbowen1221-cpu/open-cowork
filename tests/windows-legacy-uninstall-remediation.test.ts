import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

describe('windows legacy uninstall remediation', () => {
  it('uses a custom NSIS include with actionable recovery guidance', () => {
    const builderConfig = fs.readFileSync(
      path.resolve(process.cwd(), 'electron-builder.yml'),
      'utf8'
    );
    const installerInclude = fs.readFileSync(
      path.resolve(process.cwd(), 'resources/installer.nsh'),
      'utf8'
    );

    expect(builderConfig).toContain('include: installer.nsh');
    expect(installerInclude).toContain('!macro customUnInstallCheck');
    expect(installerInclude).toContain('阿拉丁智能系统-旧版本清理.cmd');
    expect(installerInclude).toContain('$LOCALAPPDATA\\Programs\\驭马智能体');
  });

  it('removes stale desktop shortcuts during installation while preserving the new install shortcut', () => {
    const installerInclude = fs.readFileSync(
      path.resolve(process.cwd(), 'resources/installer.nsh'),
      'utf8'
    );

    expect(installerInclude).toContain('!macro customInstall');
    expect(installerInclude).toContain('YumaAgentRemoveLegacyDesktopShortcuts');
    expect(installerInclude).toContain('$INSTDIR\\${APP_EXECUTABLE_FILENAME}');
    expect(installerInclude).toContain('WScript.Shell');
    expect(installerInclude).toContain('Removing stale desktop shortcut');
    expect(installerInclude).toContain('yuma-agent');
  });

  it('closes long-lived resources during quit cleanup', () => {
    const source = fs.readFileSync(path.resolve(process.cwd(), 'src/main/index.ts'), 'utf8');

    expect(source).toContain('closeDatabase();');
    expect(source).toContain('closeLogFile();');
    expect(source).toContain('stopNavServer();');
    expect(source).toContain(
      "await withTimeout(remoteManager.stop(), 5000, 'Remote control shutdown');"
    );
    expect(source).toContain("await withTimeout(mcpManager.shutdown(), 5000, 'MCP shutdown');");
  });

  it('removes stale desktop shortcuts that point at old unpacked builds', () => {
    const cleanupScript = fs.readFileSync(
      path.resolve(process.cwd(), 'resources/windows/阿拉丁智能系统-旧版本清理.ps1'),
      'utf8'
    );

    expect(cleanupScript).toContain('Get-YumaAgentDesktopShortcuts');
    expect(cleanupScript).toContain('*.lnk');
    expect(cleanupScript).toContain('Test-LegacyYumaPath');
    expect(cleanupScript).toContain('yuma-agent');
    expect(cleanupScript).toContain('Removing desktop shortcut');
  });

  it('keeps the cleanup PowerShell script parseable and safe for non-AppData cleanup', () => {
    const cleanupScript = fs.readFileSync(
      path.resolve(process.cwd(), 'resources/windows/阿拉丁智能系统-旧版本清理.ps1'),
      'utf8'
    );

    expect(cleanupScript).not.toContain('$pathValue:');
    expect(cleanupScript).toContain('${pathValue}:');
    expect(cleanupScript).toContain('Get-ObjectPropertyString');
    expect(cleanupScript).toContain('(Test-LegacyYumaPath $displayIcon) -or');
    expect(cleanupScript).toContain('if (Test-LegacyYumaPath $installLocation)');
    expect(cleanupScript).toContain(
      'if ($displayIconPath -and (Test-LegacyYumaPath $displayIconPath))'
    );
    expect(cleanupScript).toContain(
      'if ($uninstallPath -and (Test-LegacyYumaPath $uninstallPath))'
    );
    expect(cleanupScript).not.toMatch(/Test-LegacyYumaPath\s+\$[a-zA-Z]+\s+-or/);
    expect(cleanupScript).toContain('[switch]$Preview');
    expect(cleanupScript).toContain(
      'Preview mode. No files, shortcuts, or registry entries will be removed.'
    );
    expect(cleanupScript).toContain('Open Cowork');
    expect(cleanupScript).toContain('AppData cleanup is disabled. Local settings will be kept.');
  });
});
