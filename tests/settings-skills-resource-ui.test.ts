import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const settingsSource = fs.readFileSync(
  path.resolve('src/renderer/components/settings/SettingsSkills.tsx'),
  'utf8'
);
const preloadSource = fs.readFileSync(path.resolve('src/preload/index.ts'), 'utf8');
const mainSource = fs.readFileSync(path.resolve('src/main/index.ts'), 'utf8');

describe('Settings Skills resource detail', () => {
  it('wires skill resource reads through the preload boundary', () => {
    expect(mainSource).toContain("ipcMain.handle('skills:readResource'");
    expect(preloadSource).toContain("ipcRenderer.invoke('skills:readResource'");
  });

  it('shows runtime status, validation warnings, and support resources in Chinese', () => {
    expect(settingsSource).toContain('运行状态');
    expect(settingsSource).toContain('调用标识');
    expect(settingsSource).toContain('资源文件');
    expect(settingsSource).toContain('不可调用');
    expect(settingsSource).toContain('handleSelectResource');
    expect(settingsSource).toContain('editingPrompt.resources');
  });
});
