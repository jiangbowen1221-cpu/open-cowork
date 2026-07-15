import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');

describe('specialized applications UI', () => {
  it('replaces quick actions with the single specialized applications entry', () => {
    const source = read('src/renderer/components/WelcomeView.tsx');
    expect(source).toContain('专项应用');
    expect(source).toContain('进入专项应用');
    expect(source).not.toContain('quickTags');
  });

  it('offers business-oriented guide sections without technical skill concepts', () => {
    const source = read('src/renderer/components/SpecializedAppsView.tsx');
    const businessLabels = read('src/shared/skill-business.ts');
    for (const label of [
      '能帮你做什么',
      '怎么使用这个智能体',
      '需要准备',
      '会交付什么',
      '使用步骤',
      '试试这样问',
      '开始专项任务',
    ]) {
      expect(source).toContain(label);
    }
    expect(businessLabels).toContain('其他专项');
    expect(source).not.toContain('SKILL.md');
    expect(source).not.toContain('运行状态');
  });

  it('always shows the customer how to use the selected agent even when it has no workflow steps', () => {
    const source = read('src/renderer/components/SpecializedAppsView.tsx');
    expect(source).toContain('guide.howToUse');
    expect(source).toContain('怎么使用这个智能体');
    expect(source).not.toContain('guide.howToUse.length > 0');
  });

  it('uses the same task composer for general and specialized tasks', () => {
    expect(read('src/renderer/components/WelcomeView.tsx')).toContain('<TaskComposer');
    expect(read('src/renderer/components/SpecializedAppsView.tsx')).toContain('<TaskComposer');
  });

  it('returns the detail tutorial to the top when another capability is selected', () => {
    const source = read('src/renderer/components/SpecializedAppsView.tsx');
    expect(source).toContain('scrollTo({ top: 0');
    expect(source).toContain('[selectedId]');
  });

  it('hides guide sections that have no documented content', () => {
    const source = read('src/renderer/components/SpecializedAppsView.tsx');
    expect(source).toContain('guide.steps.length > 0');
    expect(source).toContain('guide.examples.length > 0');
    expect(source).toContain('items.length === 0');
  });

  it('lets a specialized conversation return to the applications workbench', () => {
    const source = read('src/renderer/components/ChatView.tsx');
    expect(source).toContain('返回专项应用');
    expect(source).toContain("setMainView('specialized-apps')");
    expect(source).toContain('setActiveSession(null)');
  });
});
