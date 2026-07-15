import path from 'node:path';
import { Type } from '@sinclair/typebox';
import type { Skill } from '../../renderer/types';
import type {
  AgentRuntimeCustomTool,
  AgentRuntimeExtension,
  BeforeSessionRunContext,
  BeforeSessionRunResult,
} from '../extensions/agent-runtime-extension';
import type { SkillsManager } from './skills-manager';
import { isSkillRunnable } from './skill-runtime-readiness';

function skillNames(skill: Skill): string[] {
  return [skill.name, skill.displayName, ...(skill.aliases || [])]
    .filter((value): value is string => Boolean(value?.trim()))
    .map((value) => value.trim());
}

function findExactSkill(skills: Skill[], requestedName: string): Skill | undefined {
  const normalized = requestedName.trim().toLowerCase();
  return skills.find((skill) =>
    skillNames(skill).some((candidate) => candidate.toLowerCase() === normalized)
  );
}

function toolText(value: unknown) {
  return {
    content: [
      {
        type: 'text' as const,
        text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
      },
    ],
    details: undefined as unknown,
  };
}

export class SkillsRuntimeExtension implements AgentRuntimeExtension {
  readonly name = 'skills-runtime';

  constructor(private readonly skillsManager: SkillsManager) {}

  async beforeSessionRun(context: BeforeSessionRunContext): Promise<BeforeSessionRunResult> {
    const skills = await this.skillsManager.listSkills();
    const readySkills = skills.filter(isSkillRunnable);
    const specialized =
      context.session.mode === 'specialized' ? context.session.specializedSkill : undefined;
    const boundSkill = specialized
      ? readySkills.find((skill) => skill.id === specialized.id)
      : undefined;
    if (specialized && !boundSkill) {
      throw new Error(
        `专项能力“${specialized.displayName}”已被停用、删除或暂不可运行。请返回专项应用重新选择后再开始任务。`
      );
    }
    const prompt = context.prompt.toLowerCase();
    const selected =
      boundSkill ||
      readySkills
        .flatMap((skill) => skillNames(skill).map((name) => ({ skill, name })))
        .filter(({ name }) => prompt.includes(name.toLowerCase()))
        .sort((left, right) => right.name.length - left.name.length)[0]?.skill;

    return {
      promptPrefix: selected
        ? [
            '<selected_skill>',
            specialized
              ? `This session is bound to the specialized application "${selected.name}" (${selected.displayName || selected.name}). Follow it on every turn.`
              : `The user explicitly requested skill "${selected.name}" (${selected.displayName || selected.name}).`,
            `Read and follow this exact file before acting: ${path.join(selected.rootPath!, 'SKILL.md')}`,
            'This is a procedural skill, not enterprise knowledge. Do not search the knowledge base for the skill instructions.',
            '</selected_skill>',
          ].join('\n')
        : undefined,
      customTools: this.createTools(),
    };
  }

  private createTools(): AgentRuntimeCustomTool[] {
    return [
      {
        name: 'skill_list',
        label: '技能列表',
        description:
          'List skills from the same canonical registry used by Settings and the agent runtime.',
        parameters: Type.Object({ query: Type.Optional(Type.String()) }),
        execute: async (_toolCallId, params) => {
          const query = ((params as { query?: string }).query || '').trim().toLowerCase();
          const skills = (await this.skillsManager.listSkills()).filter(
            (skill) =>
              !query ||
              skillNames(skill).some((name) => name.toLowerCase().includes(query)) ||
              skill.description?.toLowerCase().includes(query)
          );
          return toolText(
            skills.map((skill) => ({
              id: skill.id,
              name: skill.name,
              displayName: skill.displayName,
              description: skill.description,
              category: skill.category,
              aliases: skill.aliases,
              runtimeStatus: skill.runtimeStatus,
              enabled: skill.enabled,
              rootPath: skill.rootPath,
              validation: skill.validation,
            }))
          );
        },
      },
      {
        name: 'skill_inspect',
        label: '查看技能',
        description: 'Inspect one skill, including validation status and every support resource.',
        parameters: Type.Object({ name: Type.String({ minLength: 1 }) }),
        execute: async (_toolCallId, params) => {
          const name = (params as { name: string }).name;
          const skill = findExactSkill(await this.skillsManager.listSkills(), name);
          return toolText(skill || `Skill not found: ${name}`);
        },
      },
      {
        name: 'skill_create',
        label: '创建技能',
        description:
          'Create and install a reusable skill from a user-provided SOP. The new skill immediately appears in Settings.',
        parameters: Type.Object({
          name: Type.String({ minLength: 1 }),
          description: Type.Optional(Type.String()),
          category: Type.Optional(Type.String()),
          sourceText: Type.String({ minLength: 20 }),
        }),
        execute: async (_toolCallId, params) => {
          const result = await this.skillsManager.createSkillFromText(
            params as {
              name: string;
              description?: string;
              category?: string;
              sourceText: string;
            }
          );
          return toolText(result);
        },
      },
      {
        name: 'skill_refresh',
        label: '刷新技能',
        description:
          'Refresh downloaded or externally changed skills and return the current registry.',
        parameters: Type.Object({}),
        execute: async () => toolText(await this.skillsManager.refreshSkills()),
      },
    ];
  }
}
