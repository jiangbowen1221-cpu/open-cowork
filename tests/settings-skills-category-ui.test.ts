import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const settingsSkills = readFileSync(
  path.resolve(process.cwd(), 'src/renderer/components/settings/SettingsSkills.tsx'),
  'utf8'
);

describe('settings skills category management UI', () => {
  it('lets customers assign categories when installing or creating skills', () => {
    expect(settingsSkills).toContain('installUrlCategory');
    expect(settingsSkills).toContain('sopSkillCategory');
    expect(settingsSkills).toContain('分类，例如：文档类 / 运维类 / 应急处置');
    expect(settingsSkills).toContain('category: installUrlCategory.trim() || undefined');
    expect(settingsSkills).toContain('category: sopSkillCategory.trim() || undefined');
  });

  it('shows a category filter and category badge in the skill list', () => {
    expect(settingsSkills).toContain('categoryFilter');
    expect(settingsSkills).toContain('技能分类');
    expect(settingsSkills).toContain('全部分类');
    expect(settingsSkills).toContain('display.category');
  });

  it('keeps customer-facing Chinese names for CAD and research skills', () => {
    expect(settingsSkills).toContain('    cad:');
    expect(settingsSkills).toContain('机械 CAD 三维建模');
    expect(settingsSkills).toContain('    dxf:');
    expect(settingsSkills).toContain('二维 DXF 制图');
    expect(settingsSkills).toContain("'academic-paper':");
    expect(settingsSkills).toContain('科研论文写作流水线');
    expect(settingsSkills).toContain("'academic-paper-reviewer':");
    expect(settingsSkills).toContain('科研论文评审专家');
  });

  it('does not collapse unknown English skills into one indistinguishable label', () => {
    expect(settingsSkills).toContain('`自定义技能：${converted || name}`');
  });
});
