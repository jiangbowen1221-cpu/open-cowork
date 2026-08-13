import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { SkillsRuntimeExtension } from '../src/main/skills/skills-runtime-extension';
import type { SkillsManager } from '../src/main/skills/skills-manager';
import type { Skill } from '../src/renderer/types';

const skills: Skill[] = [
  {
    id: 'global-executive-weekly-report',
    name: 'executive-weekly-report',
    applicationDisplayName: 'Chinese weekly report',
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

  it('injects a canary candidate only for an assigned session', async () => {
    const manager = createManager();
    const evolution = {
      resolveCanaryCandidate: vi.fn().mockReturnValue({
        id: 'candidate-1',
        proposedSkillMd: '---\nname: executive-weekly-report\n---\nCanary workflow',
      }),
    };
    const extension = new SkillsRuntimeExtension(manager as unknown as SkillsManager, evolution);
    const result = await extension.beforeSessionRun({
      session: { id: 'session-canary' } as never,
      prompt: '@Chinese weekly report create the report.',
      existingMessages: [],
      isColdStart: true,
    });

    expect(evolution.resolveCanaryCandidate).toHaveBeenCalledWith(
      'global-executive-weekly-report',
      'session-canary'
    );
    expect(result.systemPromptSections?.join('\n')).toContain('Canary workflow');
    expect(result.systemPromptSections?.join('\n')).toContain('candidate-1');
    expect(result.promptPrefix).toContain('approved canary candidate');
  });

  it('records the assigned canary cohort outcome after the run', async () => {
    const manager = createManager();
    const evolution = {
      resolveCanaryCandidate: vi.fn(),
      resolveCanaryAssignment: vi.fn().mockReturnValue({
        candidate: { id: 'candidate-1', proposedSkillMd: 'Canary workflow' },
        cohort: 'control' as const,
      }),
      recordCanaryOutcome: vi.fn(),
    };
    const extension = new SkillsRuntimeExtension(manager as unknown as SkillsManager, evolution);
    const context = {
      session: { id: 'session-control' } as never,
      prompt: '@Chinese weekly report create the report.',
      existingMessages: [],
      isColdStart: true,
    };
    await extension.beforeSessionRun(context);
    await extension.afterSessionRun?.({
      session: context.session,
      prompt: context.prompt,
      messages: [{ role: 'assistant', content: [{ type: 'text', text: 'Completed.' }] }] as never,
    });

    expect(evolution.recordCanaryOutcome).toHaveBeenCalledWith('candidate-1', {
      sessionId: 'session-control',
      cohort: 'control',
      success: true,
      safetyViolation: false,
      metadata: { source: 'skills-runtime-extension', error: null },
    });
  });

  it('records an outcome observation for every selected Skill run', async () => {
    const manager = createManager();
    const evolution = {
      resolveCanaryCandidate: vi.fn(),
      recordObservation: vi.fn(),
    };
    const extension = new SkillsRuntimeExtension(manager as unknown as SkillsManager, evolution);
    const session = { id: 'session-observation' } as never;
    await extension.beforeSessionRun({
      session,
      prompt: '@Chinese weekly report create the report.',
      existingMessages: [],
      isColdStart: true,
    });
    await extension.afterSessionRun?.({
      session,
      prompt: '@Chinese weekly report create the report.',
      messages: [{ role: 'assistant', content: [{ type: 'text', text: 'Completed.' }] }] as never,
    });

    expect(evolution.recordObservation).toHaveBeenCalledWith({
      skillId: 'global-executive-weekly-report',
      sessionId: 'session-observation',
      outcome: 'success',
      summary: 'Skill run completed with an assistant response.',
      evidence: ['session:session-observation'],
      metadata: { source: 'skills-runtime-extension', error: null },
    });
  });

  it('records failed Skill runs so evolution can learn from real failures', async () => {
    const manager = createManager();
    const evolution = {
      resolveCanaryCandidate: vi.fn(),
      recordObservation: vi.fn(),
    };
    const extension = new SkillsRuntimeExtension(manager as unknown as SkillsManager, evolution);
    const session = { id: 'session-failure' } as never;
    await extension.beforeSessionRun({
      session,
      prompt: '@Chinese weekly report create the report.',
      existingMessages: [],
      isColdStart: true,
    });
    await extension.afterSessionRun?.({
      session,
      prompt: '@Chinese weekly report create the report.',
      messages: [],
      outcome: 'failure',
      error: 'artifact validation failed',
    });

    expect(evolution.recordObservation).toHaveBeenCalledWith({
      skillId: 'global-executive-weekly-report',
      sessionId: 'session-failure',
      outcome: 'failure',
      summary: 'Skill run ended with failure. artifact validation failed',
      evidence: ['session:session-failure'],
      metadata: {
        source: 'skills-runtime-extension',
        error: 'artifact validation failed',
      },
    });
  });

  it('selects a skill by the business-facing name inserted by the @ picker', async () => {
    const extension = new SkillsRuntimeExtension(createManager() as unknown as SkillsManager);
    const result = await extension.beforeSessionRun({
      session: {} as never,
      prompt: '@Chinese weekly report create the report.',
      existingMessages: [],
      isColdStart: true,
    });

    expect(result.promptPrefix).toContain('executive-weekly-report');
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
