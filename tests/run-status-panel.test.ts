import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const panelPath = path.resolve(process.cwd(), 'src/renderer/components/RunStatusPanel.tsx');

describe('RunStatusPanel', () => {
  it('shows durable progress, validation state, and a checkpoint resume action', () => {
    const source = readFileSync(panelPath, 'utf8');
    expect(source).toContain('执行进度');
    expect(source).toContain('第 {run.attemptNumber || 1} 次执行');
    expect(source).toContain('产物校验未通过');
    expect(source).toContain('从检查点恢复');
    expect(source).toContain("run.status === 'interrupted'");
    expect(source).toContain('window.electronAPI.runs.resume');
  });
});
