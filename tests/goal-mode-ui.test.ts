import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const welcome = readFileSync('src/renderer/components/WelcomeView.tsx', 'utf8');
const statusPanel = readFileSync('src/renderer/components/RunStatusPanel.tsx', 'utf8');
const chatView = readFileSync('src/renderer/components/ChatView.tsx', 'utf8');
const preload = readFileSync('src/preload/index.ts', 'utf8');

describe('precision mode UI wiring', () => {
  it('keeps ordinary chat as the default and offers an explicit precision mode', () => {
    expect(welcome).toContain("useState<'chat' | 'goal'>('chat')");
    expect(welcome).toContain('普通对话');
    expect(welcome).toContain('精准模式');
    expect(welcome).toContain('开始精准任务');
    expect(welcome).toContain('需要时同样会自动使用现有 Skills');
    expect(welcome).toContain('{ agentMode }');
  });

  it('shows required goal progress and controls in the existing chat view', () => {
    for (const label of [
      '工作',
      '验收',
      '已运行',
      '正在做',
      '最近验收缺口',
      '暂停',
      '继续',
      '取消',
      '返回普通对话',
    ]) {
      expect(statusPanel).toContain(label);
    }
    expect(chatView).toContain('window.electronAPI.goals.getLatest');
    expect(chatView).toContain('goal={activeGoal}');
  });

  it('wires pause, resume, cancel, and status lookup through typed IPC', () => {
    expect(preload).toContain("ipcRenderer.invoke('goals.getLatest'");
    expect(preload).toContain("ipcRenderer.invoke('goals.pause'");
    expect(preload).toContain("ipcRenderer.invoke('goals.resume'");
    expect(preload).toContain("ipcRenderer.invoke('goals.cancel'");
  });

  it('does not expose reference-project branding in product UI', () => {
    expect(`${welcome}\n${statusPanel}\n${chatView}`).not.toMatch(/Grok|xAI|SpaceXAI|SOURCE_REV/);
  });
});
