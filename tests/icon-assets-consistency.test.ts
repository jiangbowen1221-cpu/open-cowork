import { describe, expect, it } from 'vitest';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

function readProjectFile(relativePath: string): string {
  return readFileSync(path.resolve(process.cwd(), relativePath), 'utf8');
}

describe('Windows icon assets', () => {
  it('uses the horse icon for installer, window, and tray resources', () => {
    const builder = readProjectFile('electron-builder.yml');
    const main = readProjectFile('src/main/index.ts');
    const iconIco = statSync(path.resolve(process.cwd(), 'resources/icon.ico'));
    const trayIco = statSync(path.resolve(process.cwd(), 'resources/tray-icon.ico'));

    expect(builder).toContain('icon: resources/icon.ico');
    expect(main).toContain("isWindows ? 'icon.ico'");
    expect(main).toContain("process.platform === 'win32' ? 'tray-icon.ico'");
    expect(iconIco.size).toBeGreaterThan(10000);
    expect(trayIco.size).toBeGreaterThan(10000);
  });
});
