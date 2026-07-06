import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const sidebar = readFileSync(
  path.resolve(process.cwd(), 'src/renderer/components/Sidebar.tsx'),
  'utf8'
);
const useIpc = readFileSync(path.resolve(process.cwd(), 'src/renderer/hooks/useIPC.ts'), 'utf8');
const ipcTypes = readFileSync(path.resolve(process.cwd(), 'src/renderer/types/index.ts'), 'utf8');
const mainIndex = readFileSync(path.resolve(process.cwd(), 'src/main/index.ts'), 'utf8');

describe('sidebar manual session rename UI', () => {
  it('exposes edit, save, and cancel controls for the left session title', () => {
    expect(sidebar).toContain('editingSessionId');
    expect(sidebar).toContain('renameSession');
    expect(sidebar).toContain('保存标题');
    expect(sidebar).toContain('取消改名');
    expect(sidebar).toContain('修改标题');
  });

  it('wires manual title changes through a session.rename IPC event', () => {
    expect(useIpc).toContain("type: 'session.rename'");
    expect(ipcTypes).toContain("type: 'session.rename'");
    expect(mainIndex).toContain("case 'session.rename'");
  });
});
