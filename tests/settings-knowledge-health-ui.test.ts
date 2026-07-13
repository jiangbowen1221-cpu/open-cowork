import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const settingsSource = fs.readFileSync(
  path.resolve('src/renderer/components/settings/SettingsKnowledge.tsx'),
  'utf8'
);
const preloadSource = fs.readFileSync(path.resolve('src/preload/index.ts'), 'utf8');
const mainSource = fs.readFileSync(path.resolve('src/main/index.ts'), 'utf8');

describe('knowledge health settings UI', () => {
  it('wires index audit and repair through Electron IPC', () => {
    expect(mainSource).toContain("ipcMain.handle('knowledge.auditIndex'");
    expect(mainSource).toContain("ipcMain.handle('knowledge.repairIndex'");
    expect(preloadSource).toContain("ipcRenderer.invoke('knowledge.auditIndex'");
    expect(preloadSource).toContain("ipcRenderer.invoke('knowledge.repairIndex'");
  });

  it('shows document health and a Chinese repair action', () => {
    expect(settingsSource).toContain('检查并修复索引');
    expect(settingsSource).toContain('索引健康');
    expect(settingsSource).toContain('解析受限');
    expect(settingsSource).toContain('已拒绝');
    expect(settingsSource).toContain('extractionWarnings');
  });
});
