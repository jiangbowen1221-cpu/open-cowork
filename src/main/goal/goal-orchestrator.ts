import { updateGoalStall } from './goal-state-machine';
import type {
  GoalGap,
  GoalPlan,
  GoalRecord,
  GoalStrategy,
  GoalVerifierVerdict,
} from './goal-types';
import type { AddGoalEvidenceInput, AgentRunStore } from '../run/run-store';

export interface GoalPlannerRequest {
  goal: GoalRecord;
  objective: string;
}

export interface GoalWorkerRequest {
  goal: GoalRecord;
  objective: string;
  planBaseline: GoalPlan;
  currentPlan: GoalPlan;
  gaps: GoalGap[];
  strategy?: GoalStrategy;
  workerRound: number;
}

export interface GoalWorkerResult {
  output: string;
  summary: string;
  evidence: AddGoalEvidenceInput[];
  tokensUsed: number;
}

export interface GoalVerifierRequest {
  goal: GoalRecord;
  objective: string;
  planBaseline: GoalPlan;
  currentPlan: GoalPlan;
  workerResult: GoalWorkerResult;
  evidence: ReturnType<AgentRunStore['listGoalEvidence']>;
  previousGaps: GoalGap[];
  verifierRound: number;
  readOnly: true;
}

export interface GoalStrategistRequest {
  goal: GoalRecord;
  planBaseline: GoalPlan;
  gaps: GoalGap[];
  gapFingerprint: string;
  repeatCount: number;
}

export interface GoalOrchestratorDependencies {
  store: AgentRunStore;
  planner: (request: GoalPlannerRequest) => Promise<GoalPlan>;
  worker: (request: GoalWorkerRequest) => Promise<GoalWorkerResult>;
  verifier: (request: GoalVerifierRequest) => Promise<GoalVerifierVerdict>;
  strategist: (request: GoalStrategistRequest) => Promise<GoalStrategy>;
  strategyThreshold?: number;
}

export interface RunGoalInput {
  goalId?: string;
  sessionId: string;
  objective: string;
  name: string;
  maxWorkerRounds?: number;
  maxVerifierRounds?: number;
  tokenLimit?: number;
  timeLimitMs?: number;
}

export class GoalOrchestrator {
  private readonly strategyThreshold: number;

  constructor(private readonly dependencies: GoalOrchestratorDependencies) {
    this.strategyThreshold = Math.max(1, dependencies.strategyThreshold ?? 3);
  }

  async run(input: RunGoalInput): Promise<GoalRecord> {
    const { store } = this.dependencies;
    let goal: GoalRecord;
    if (input.goalId) {
      const existing = store.getGoal(input.goalId);
      if (!existing) throw new Error(`Goal not found: ${input.goalId}`);
      if (existing.sessionId !== input.sessionId) {
        throw new Error('A resumed goal must use its original session.');
      }
      if (['completed', 'cancelled', 'failed'].includes(existing.status)) {
        throw new Error(
          `Goal ${existing.id} cannot resume from terminal status ${existing.status}.`
        );
      }
      goal = existing;
    } else {
      goal = store.createGoal({
        sessionId: input.sessionId,
        objective: input.objective,
        name: input.name,
        budget: {
          tokenLimit: input.tokenLimit,
          timeLimitMs: input.timeLimitMs,
          maxWorkerRounds: input.maxWorkerRounds ?? 8,
          maxVerifierRounds: input.maxVerifierRounds ?? input.maxWorkerRounds ?? 8,
        },
      });
    }

    if (!goal.planBaseline) {
      goal = store.transitionGoal(goal.id, 'planning', {
        phase: 'planning',
        currentAction: '正在生成结构化计划和验收基线',
      });
      const plan = await this.dependencies.planner({ goal, objective: input.objective });
      this.validatePlan(plan);
      goal = store.saveGoalPlan(goal.id, plan, { freezeBaseline: true });
    }
    goal = store.transitionGoal(goal.id, 'executing', {
      phase: 'execution',
      currentAction: input.goalId ? '已恢复目标，正在重新核验证据并继续执行' : '正在执行计划',
    });

    const startedAt = Date.now();
    for (let round = goal.workerRounds + 1; round <= goal.budget.maxWorkerRounds; round += 1) {
      goal = store.getGoal(goal.id) as GoalRecord;
      if (this.shouldStop(goal)) return goal;

      goal = store.updateGoalProgress(goal.id, {
        workerRounds: round,
        elapsedMs: Date.now() - startedAt,
        currentAction: `工作模型执行第 ${round} 轮`,
      });
      const workerResult = await this.dependencies.worker({
        goal,
        objective: input.objective,
        planBaseline: goal.planBaseline as GoalPlan,
        currentPlan: goal.currentPlan as GoalPlan,
        gaps: goal.gaps,
        strategy: goal.strategy,
        workerRound: round,
      });

      goal = store.updateGoalProgress(goal.id, {
        tokensUsed: goal.budget.tokensUsed + Math.max(0, workerResult.tokensUsed),
        elapsedMs: Date.now() - startedAt,
      });
      for (const evidence of workerResult.evidence) store.addGoalEvidence(goal.id, evidence);

      goal = store.getGoal(goal.id) as GoalRecord;
      if (this.shouldStop(goal)) return goal;
      if (this.budgetExceeded(goal)) {
        return store.transitionGoal(goal.id, 'budget_limited', {
          currentAction: '目标达到 token 或时间预算限制',
        });
      }

      goal = store.transitionGoal(goal.id, 'verifying', {
        phase: 'verification',
        currentAction: `独立验收第 ${goal.verifierRounds + 1} 轮`,
      });
      const verifierRound = goal.verifierRounds + 1;
      const recordedEvidence = store.listGoalEvidence(goal.id);
      let verdict = await this.dependencies.verifier({
        goal,
        objective: input.objective,
        planBaseline: goal.planBaseline as GoalPlan,
        currentPlan: goal.currentPlan as GoalPlan,
        workerResult,
        evidence: recordedEvidence,
        previousGaps: goal.gaps,
        verifierRound,
        readOnly: true,
      });
      verdict = this.requireAllCriteria(
        verdict,
        goal.planBaseline as GoalPlan,
        recordedEvidence.length
      );
      goal = store.updateGoalProgress(goal.id, {
        verifierRounds: verifierRound,
        elapsedMs: Date.now() - startedAt,
      });

      if (verdict.passed) {
        store.addGoalEvent(goal.id, 'verification_passed', {
          verifierRound,
          summary: verdict.summary,
        });
        return store.transitionGoal(goal.id, 'completed', {
          phase: 'complete',
          currentAction: '全部强制验收标准已通过',
        });
      }

      const stall = updateGoalStall(
        goal.gapFingerprint,
        goal.stallCount,
        verdict.gaps,
        this.strategyThreshold
      );
      goal = store.updateGoalProgress(goal.id, {
        gaps: verdict.gaps,
        gapFingerprint: stall.fingerprint,
        stallCount: stall.repeatCount,
        currentAction: '验收未通过，准备按缺口返工',
      });
      store.addGoalEvent(goal.id, 'verification_rejected', {
        verifierRound,
        summary: verdict.summary,
        gaps: verdict.gaps,
      });

      if (stall.shouldReframeStrategy) {
        const strategy = await this.dependencies.strategist({
          goal,
          planBaseline: goal.planBaseline as GoalPlan,
          gaps: verdict.gaps,
          gapFingerprint: stall.fingerprint,
          repeatCount: stall.repeatCount,
        });
        goal = store.updateGoalProgress(goal.id, { strategy });
        store.addGoalEvent(goal.id, 'strategy_reframed', {
          repeatCount: stall.repeatCount,
          reason: strategy.reason,
        });
      }

      if (round >= goal.budget.maxWorkerRounds || verifierRound >= goal.budget.maxVerifierRounds) {
        return store.transitionGoal(goal.id, 'budget_limited', {
          currentAction: '已保存全部进度，等待增加轮次预算后继续',
        });
      }

      goal = store.transitionGoal(goal.id, 'repairing', {
        phase: stall.shouldReframeStrategy ? 'strategy' : 'repair',
        currentAction: '正在根据独立验收缺口返工',
      });
      goal = store.transitionGoal(goal.id, 'executing', {
        phase: 'execution',
        currentAction: '开始下一轮修复执行',
      });
    }

    return store.transitionGoal(goal.id, 'budget_limited', {
      currentAction: '已达到最大工作轮次',
    });
  }

  private validatePlan(plan: GoalPlan): void {
    if (!plan.title.trim() || !plan.summary.trim()) throw new Error('Goal plan is incomplete.');
    if (!plan.criteria.some((criterion) => criterion.kind === 'required')) {
      throw new Error('Goal plan must contain at least one required acceptance criterion.');
    }
    if (plan.steps.length === 0) throw new Error('Goal plan must contain executable steps.');
  }

  private requireAllCriteria(
    verdict: GoalVerifierVerdict,
    baseline: GoalPlan,
    evidenceCount: number
  ): GoalVerifierVerdict {
    const checked = new Set(verdict.checkedCriterionIds);
    const missing = baseline.criteria.filter(
      (criterion) => criterion.kind === 'required' && !checked.has(criterion.id)
    );
    if (missing.length === 0 && (!verdict.passed || evidenceCount > 0)) return verdict;
    return {
      passed: false,
      summary:
        evidenceCount === 0
          ? '没有记录任何可独立核验的真实证据。'
          : '验收器未检查全部强制验收标准。',
      checkedCriterionIds: verdict.checkedCriterionIds,
      gaps: [
        ...verdict.gaps,
        ...missing.map((criterion) => ({
          criterionId: criterion.id,
          summary: `强制验收项“${criterion.description}”未检查。`,
          evidence: [],
          severity: 'blocking' as const,
        })),
        ...(evidenceCount === 0
          ? [
              {
                criterionId: 'evidence',
                summary: '执行者只有完成声明，缺少真实证据，不能判定目标完成。',
                evidence: [],
                severity: 'blocking' as const,
              },
            ]
          : []),
      ],
    };
  }

  private shouldStop(goal: GoalRecord): boolean {
    return ['paused', 'blocked', 'budget_limited', 'completed', 'cancelled', 'failed'].includes(
      goal.status
    );
  }

  private budgetExceeded(goal: GoalRecord): boolean {
    return (
      (goal.budget.tokenLimit !== undefined && goal.budget.tokensUsed >= goal.budget.tokenLimit) ||
      (goal.budget.timeLimitMs !== undefined && goal.budget.elapsedMs >= goal.budget.timeLimitMs)
    );
  }
}
