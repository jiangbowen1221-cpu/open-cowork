import type { AppConfig } from '../config/config-store';
import { runPiAiOneShot } from '../claude/claude-sdk-one-shot';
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

type OneShotRunner = typeof runPiAiOneShot;

export interface GoalRoleRuntimeDependencies {
  getConfig: () => AppConfig;
  runOneShot?: OneShotRunner;
}

export function createGoalRoleRuntime(dependencies: GoalRoleRuntimeDependencies) {
  const oneShot = dependencies.runOneShot ?? runPiAiOneShot;
  return {
    planner: async (request: GoalPlannerRequest) => {
      const result = await oneShot(
        buildGoalPlannerPrompt(request.objective),
        '你是阿拉丁智能系统的目标计划器。只制定可执行、可验证且不缩小用户范围的计划。',
        dependencies.getConfig(),
        { temperature: 0.1, maxTokens: 4_000 }
      );
      return parseGoalPlanResponse(result.text);
    },
    verifier: async (request: GoalVerifierRequest) => {
      const result = await oneShot(
        buildGoalVerifierPrompt({
          objective: request.objective,
          planBaseline: request.planBaseline,
          currentPlan: request.currentPlan,
          previousGaps: request.previousGaps,
          evidence: request.evidence,
          workerSummary: request.workerResult.summary,
          workspaceDiff: '',
        }),
        '你是与工作模型上下文隔离的独立验收器。严格只读，依据真实证据验收，不得相信执行者自述。',
        dependencies.getConfig(),
        { temperature: 0, maxTokens: 4_000 }
      );
      return parseGoalVerifierResponse(result.text);
    },
    strategist: async (request: GoalStrategistRequest) => {
      const result = await oneShot(
        buildGoalStrategistPrompt({
          objective: request.goal.objective,
          planBaseline: request.planBaseline,
          gaps: request.gaps,
          repeatCount: request.repeatCount,
        }),
        '你是目标停滞策略器。改变失败方法，但绝不弱化原始目标或验收基线。',
        dependencies.getConfig(),
        { temperature: 0.2, maxTokens: 2_000 }
      );
      return parseGoalStrategyResponse(result.text);
    },
  };
}
