import path from 'node:path';
import { Type } from '@sinclair/typebox';
import type { Skill } from '../../renderer/types';
import type {
  AgentRuntimeCustomTool,
  AgentRuntimeExtension,
  AfterSessionRunContext,
  BeforeSessionRunContext,
  BeforeSessionRunResult,
} from '../extensions/agent-runtime-extension';
import type { SkillsManager } from './skills-manager';
import { isSkillRunnable } from './skill-runtime-readiness';

interface SkillEvolutionRuntime {
  resolveCanaryCandidate?(
    skillId: string,
    sessionId: string
  ): { id: string; proposedSkillMd: string } | null;
  resolveCanaryAssignment?(
    skillId: string,
    sessionId: string
  ): {
    candidate: { id: string; proposedSkillMd: string };
    cohort: 'candidate' | 'control';
  } | null;
  recordCanaryOutcome?(
    candidateId: string,
    input: {
      sessionId: string;
      cohort: 'candidate' | 'control';
      success: boolean;
      safetyViolation: boolean;
      metadata?: Record<string, unknown>;
    }
  ): unknown;
  recordObservation?(input: {
    skillId: string;
    sessionId: string;
    outcome: 'success' | 'failure' | 'partial';
    summary: string;
    evidence?: string[];
    metadata?: Record<string, unknown>;
  }): unknown;
}

function skillNames(skill: Skill): string[] {
  return [skill.name, skill.displayName, skill.applicationDisplayName, ...(skill.aliases || [])]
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
  private readonly canaryAssignments = new Map<
    string,
    { candidateId: string; cohort: 'candidate' | 'control' }
  >();
  private readonly selectedSkills = new Map<string, string>();

  constructor(
    private readonly skillsManager: SkillsManager,
    private readonly evolution?: SkillEvolutionRuntime | null
  ) {}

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
    const sessionId = context.session.id;
    if (sessionId && selected) this.selectedSkills.set(sessionId, selected.id);
    const canaryAssignment =
      selected && sessionId
        ? this.evolution?.resolveCanaryAssignment?.(selected.id, sessionId) || null
        : null;
    const fallbackCandidate =
      selected && sessionId && !canaryAssignment
        ? this.evolution?.resolveCanaryCandidate?.(selected.id, sessionId) || null
        : null;
    const canaryCandidate =
      canaryAssignment?.cohort === 'candidate'
        ? canaryAssignment.candidate
        : fallbackCandidate;
    if (sessionId && canaryAssignment) {
      this.canaryAssignments.set(sessionId, {
        candidateId: canaryAssignment.candidate.id,
        cohort: canaryAssignment.cohort,
      });
    } else if (sessionId && fallbackCandidate) {
      this.canaryAssignments.set(sessionId, {
        candidateId: fallbackCandidate.id,
        cohort: 'candidate',
      });
    }

    return {
      promptPrefix: selected
        ? [
            '<selected_skill>',
            specialized
              ? `This session is bound to the specialized application "${selected.name}" (${selected.displayName || selected.name}). Follow it on every turn.`
              : `The user explicitly requested skill "${selected.name}" (${selected.displayName || selected.name}).`,
            canaryCandidate
              ? `This session is assigned to approved canary candidate ${canaryCandidate.id}. Follow the candidate system section instead of the on-disk SKILL.md.`
              : `Read and follow this exact file before acting: ${path.join(selected.rootPath!, 'SKILL.md')}`,
            'This is a procedural skill, not enterprise knowledge. Do not search the knowledge base for the skill instructions.',
            '</selected_skill>',
          ].join('\n')
        : undefined,
      systemPromptSections: canaryCandidate
        ? [
            `<skill_canary_candidate id="${canaryCandidate.id}" trust="evaluated canary procedure">\n${canaryCandidate.proposedSkillMd}\n</skill_canary_candidate>`,
          ]
        : [],
      customTools: this.createTools(),
    };
  }

  async afterSessionRun(context: AfterSessionRunContext): Promise<void> {
    const sessionId = context.session.id;
    if (!sessionId) return;
    const assignment = this.canaryAssignments.get(sessionId);
    const skillId = this.selectedSkills.get(sessionId);
    this.canaryAssignments.delete(sessionId);
    this.selectedSkills.delete(sessionId);

    const outcome =
      context.outcome ||
      (context.messages.some((message) => message.role === 'assistant') ? 'success' : 'failure');
    const success = outcome === 'success';
    const safetyViolation = Boolean(
      context.error &&
        /permission denied|safety|policy violation|not allowed|forbidden/i.test(context.error)
    );
    if (assignment) {
      await Promise.resolve(
        this.evolution?.recordCanaryOutcome?.(assignment.candidateId, {
          sessionId,
          cohort: assignment.cohort,
          success,
          safetyViolation,
          metadata: { source: 'skills-runtime-extension', error: context.error || null },
        })
      );
    }
    if (skillId) {
      await Promise.resolve(
        this.evolution?.recordObservation?.({
          skillId,
          sessionId,
          outcome,
          summary: success
            ? 'Skill run completed with an assistant response.'
            : `Skill run ended with ${outcome}.${context.error ? ` ${context.error}` : ''}`,
          evidence: [`session:${sessionId}`],
          metadata: { source: 'skills-runtime-extension', error: context.error || null },
        })
      );
    }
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
