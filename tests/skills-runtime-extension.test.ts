import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { SkillsRuntimeExtension } from '../src/main/skills/skills-runtime-extension';
import type { SkillsManager } from '../src/main/skills/skills-manager';
import type { Skill } from '../src/renderer/types';

const skills: Skill[] = [
  {
    id: 'global-executive-weekly-report',
    name: 'executive-weekly-report',
    displayName: '管理层周报',
    description: 'Generate an evidence-based management report.',
    aliases: ['运维周报'],
    source: 'global',
    rootPath: path.resolve('.claude/skills/academic-paper'),
    runtimeStatus: 'ready',
    validation: { errors: [], warnings: [] },
    resources: [],
    category: '运维管理',
    type: 'custom',
    enabled: true,
    createdAt: 1,
  },
  {
    id: 'global-broken',
    name: '错误技能',
    displayName: '错误技能',
    description: 'Broken.',
    source: 'global',
    rootPath: path.resolve('.claude/skills/academic-paper'),
    runtimeStatus: 'invalid',
    validation: { errors: ['invalid'], warnings: [] },
    resources: [],
    type: 'custom',
    enabled: true,
    createdAt: 2,
  },
];

function createManager() {
  return {
    listSkills: vi.fn(async () => skills),
    createSkillFromText: vi.fn(async (input) => ({
      success: true,
      installedSkills: [{ ...skills[0], displayName: input.name }],
      message: `Created skill: ${input.name}`,
      sourceType: 'text' as const,
    })),
    refreshSkills: vi.fn(async () => skills),
  };
}

describe('SkillsRuntimeExtension', () => {
  it('always loads the skill bound to a specialized session even when the prompt does not name it', async () => {
    const manager = createManager();
    const extension = new SkillsRuntimeExtension(manager as unknown as SkillsManager);
    const result = await extension.beforeSessionRun({
      session: {
        mode: 'specialized',
        specializedSkill: {
          id: 'global-executive-weekly-report',
          name: 'executive-weekly-report',
          displayName: '管理层周报',
        },
      } as never,
      prompt: '这是第二轮，请把第三部分再精简一些。',
      existingMessages: [],
      isColdStart: false,
    });

    expect(result.promptPrefix).toContain('executive-weekly-report');
    expect(result.promptPrefix).toContain('specialized application');
  });

  it('blocks a specialized session when its bound skill is no longer runnable', async () => {
    const extension = new SkillsRuntimeExtension(createManager() as unknown as SkillsManager);
    await expect(
      extension.beforeSessionRun({
        session: {
          mode: 'specialized',
          specializedSkill: { id: 'missing', name: 'missing', displayName: '已失效专项' },
        } as never,
        prompt: '继续',
        existingMessages: [],
        isColdStart: false,
      })
    ).rejects.toThrow('返回专项应用');
  });

  it('selects an exact ready skill and injects its authoritative path', async () => {
    const manager = createManager();
    const extension = new SkillsRuntimeExtension(manager as unknown as SkillsManager);

    const result = await extension.beforeSessionRun({
      session: {} as never,
      prompt: '请使用管理层周报技能，根据本周运维数据生成报告。',
      existingMessages: [],
      isColdStart: true,
    });

    expect(result.promptPrefix).toContain('executive-weekly-report');
    expect(result.promptPrefix).toContain(
      path.join(path.resolve('.claude/skills/academic-paper'), 'SKILL.md')
    );
  });

  it('exposes deterministic list, inspect, create, and refresh tools', async () => {
    const manager = createManager();
    const extension = new SkillsRuntimeExtension(manager as unknown as SkillsManager);
    const result = await extension.beforeSessionRun({
      session: {} as never,
      prompt: 'Create a reusable SOP skill.',
      existingMessages: [],
      isColdStart: true,
    });
    const tools = result.customTools || [];

    expect(tools.map((tool) => tool.name)).toEqual([
      'skill_list',
      'skill_inspect',
      'skill_create',
      'skill_refresh',
    ]);

    const createTool = tools.find((tool) => tool.name === 'skill_create')!;
    const output = await createTool.execute('call-1', {
      name: '每日巡检',
      sourceText: '每天读取数据完整性指标，列出缺失数据、影响范围和责任人。',
    });

    expect(manager.createSkillFromText).toHaveBeenCalledWith(
      expect.objectContaining({ name: '每日巡检' })
    );
    expect(output.content[0]).toMatchObject({ type: 'text' });
    expect(output.content[0].text).toContain('每日巡检');
  });
});
