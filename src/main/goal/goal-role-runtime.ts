import type { AppConfig } from '../config/config-store';
import { runHarnessOneShot } from '../harness/harness-headless';
import { classifyAgentFailure } from '../claude/tool-failure-classifier';
import type {
  GoalPlannerRequest,
  GoalStrategistRequest,
  GoalVerifierRequest,
} from './goal-orchestrator';
import {
  buildGoalPlannerPrompt,
  buildGoalStrategistPrompt,
  buildGoalVerifierPrompt,
  parseGoalPlanResponse,
  parseGoalStrategyResponse,
  parseGoalVerifierResponse,
} from './goal-role-prompts';
import {
  buildGoalFinalPolishPrompt,
  normalizeGoalFinalOverview,
  type GoalFinalReportFacts,
} from './goal-final-report';

type OneShotRunner = typeof runHarnessOneShot;

export interface GoalRoleRuntimeDependencies {
  getConfig: () => AppConfig;
  runOneShot?: OneShotRunner;
  wait?: (delayMs: number) => Promise<void>;
}

export function createGoalRoleRuntime(dependencies: GoalRoleRuntimeDependencies) {
  const oneShot = dependencies.runOneShot ?? runHarnessOneShot;
  const wait =
    dependencies.wait ??
    ((delayMs: number) => new Promise<void>((resolveWait) => setTimeout(resolveWait, delayMs)));

  async function runStructuredRole<T>(input: {
    prompt: string;
    systemPrompt: string;
    options: Parameters<OneShotRunner>[3];
    parse: (text: string) => T;
    validate?: (value: T) => void;
  }): Promise<T> {
    let prompt = input.prompt;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (input.options?.signal?.aborted) throw new Error('Goal role aborted by user');
      let result: Awaited<ReturnType<OneShotRunner>>;
      try {
        result = await oneShot(prompt, input.systemPrompt, dependencies.getConfig(), input.options);
      } catch (error) {
        const failure = classifyAgentFailure(error);
        if (!failure.retryable || attempt === 2) throw error;
        await wait(250 * 2 ** attempt);
        if (input.options?.signal?.aborted) throw new Error('Goal role aborted by user');
        continue;
      }
      try {
        const parsed = input.parse(result.text);
        input.validate?.(parsed);
        return parsed;
      } catch (error) {
        if (attempt === 2) throw error;
        prompt = `${input.prompt}\n\n上一次输出无法解析：${
          error instanceof Error ? error.message : String(error)
        }。请纠正格式，只输出满足约定字段的严格 JSON，不要使用 Markdown 或补充说明。`;
      }
    }
    throw new Error('Structured role exhausted its bounded format retry.');
  }

  return {
    planner: async (request: GoalPlannerRequest) => {
      return runStructuredRole({
        prompt: buildGoalPlannerPrompt(request.objective, request.replan, request.executionContext),
        systemPrompt:
          '你是阿拉丁智能系统的目标计划器。只制定可执行、可验证且不缩小用户范围的计划。',
        options: { temperature: 0.1, maxTokens: 4_000, signal: request.signal },
        parse: parseGoalPlanResponse,
      });
    },
    verifier: async (request: GoalVerifierRequest) => {
      return runStructuredRole({
        prompt: buildGoalVerifierPrompt({
          objective: request.objective,
          planBaseline: request.planBaseline,
          currentPlan: request.currentPlan,
          previousGaps: request.previousGaps,
          evidence: request.evidence,
          workerSummary: request.workerResult.summary,
          workspaceDiff: request.workspaceDiff,
        }),
        systemPrompt:
          '你是与工作模型上下文隔离的独立验收器。严格只读，依据真实证据验收，不得相信执行者自述。',
        options: { temperature: 0, maxTokens: 4_000, signal: request.signal },
        parse: parseGoalVerifierResponse,
      });
    },
    strategist: async (request: GoalStrategistRequest) => {
      return runStructuredRole({
        prompt: buildGoalStrategistPrompt({
          objective: request.goal.objective,
          planBaseline: request.planBaseline,
          gaps: request.gaps,
          repeatCount: request.repeatCount,
        }),
        systemPrompt: '你是目标停滞策略器。改变失败方法，但绝不弱化原始目标或验收基线。',
        options: { temperature: 0.2, maxTokens: 2_000, signal: request.signal },
        parse: parseGoalStrategyResponse,
      });
    },
    summarizer: async (facts: GoalFinalReportFacts): Promise<string> => {
      const result = await oneShot(
        buildGoalFinalPolishPrompt(facts),
        '你是精准任务结果编辑。只能将已核实事实改写得简洁易读，不得添加任何新事实。',
        dependencies.getConfig(),
        { temperature: 0.1, maxTokens: 320 }
      );
      const overview = normalizeGoalFinalOverview(result.text);
      if (!overview) {
        throw new Error('Goal final summary returned unusable content.');
      }
      return overview;
    },
  };
}
