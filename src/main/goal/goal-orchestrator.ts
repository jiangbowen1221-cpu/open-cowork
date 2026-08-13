import { classifyPrematureStop, computeRetryDecision, updateGoalStall } from './goal-state-machine';
import type {
  GoalGap,
  GoalEvidence,
  GoalEvidenceKind,
  GoalPlan,
  GoalRecord,
  GoalStrategy,
  GoalVerifierVerdict,
} from './goal-types';
import type { AddGoalEvidenceInput, AgentRunStore } from '../run/run-store';
import { classifyAgentFailure } from '../claude/tool-failure-classifier';
import {
  buildPrecisionFallbackPlan,
  preparePrecisionPlan,
  type PrecisionExecutionContext,
} from './precision-mode-policy';

export interface GoalPlannerRequest {
  goal: GoalRecord;
  objective: string;
  replan?: {
    planBaseline: GoalPlan;
    currentPlan: GoalPlan;
    gaps: GoalGap[];
  };
  executionContext?: PrecisionExecutionContext;
  signal?: AbortSignal;
}

export interface GoalWorkerRequest {
  goal: GoalRecord;
  objective: string;
  planBaseline: GoalPlan;
  currentPlan: GoalPlan;
  gaps: GoalGap[];
  strategy?: GoalStrategy;
  workerRound: number;
  signal?: AbortSignal;
}

export interface GoalWorkerResult {
  output: string;
  summary: string;
  evidence: AddGoalEvidenceInput[];
  workspaceDiff?: string;
  tokensUsed: number;
}

export interface GoalVerifierRequest {
  goal: GoalRecord;
  objective: string;
  planBaseline: GoalPlan;
  currentPlan: GoalPlan;
  workerResult: GoalWorkerResult;
  evidence: ReturnType<AgentRunStore['listGoalEvidence']>;
  workspaceDiff: string;
  previousGaps: GoalGap[];
  verifierRound: number;
  readOnly: true;
  signal?: AbortSignal;
}

export interface GoalStrategistRequest {
  goal: GoalRecord;
  planBaseline: GoalPlan;
  gaps: GoalGap[];
  gapFingerprint: string;
  repeatCount: number;
  signal?: AbortSignal;
}

export interface GoalOrchestratorDependencies {
  store: AgentRunStore;
  planner: (request: GoalPlannerRequest) => Promise<GoalPlan>;
  worker: (request: GoalWorkerRequest) => Promise<GoalWorkerResult>;
  verifier: (request: GoalVerifierRequest) => Promise<GoalVerifierVerdict>;
  strategist: (request: GoalStrategistRequest) => Promise<GoalStrategy>;
  strategyThreshold?: number;
  wait?: (delayMs: number, signal?: AbortSignal) => Promise<void>;
  retryBaseDelayMs?: number;
  maxTransientRetries?: number;
  signal?: AbortSignal;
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
  classification?: { taskKind: string; source: string };
  precisionContext?: PrecisionExecutionContext;
}

export function expectedGoalEvidenceKinds(text: string): GoalEvidenceKind[] {
  const kinds = new Set<GoalEvidenceKind>();
  const responseCriterion =
    /(?:\u56de\u590d|\u7b54\u590d|\u786e\u8ba4\u6d88\u606f|\u6700\u7ec8\u7b54\u590d|assistant response|final answer|reply)/i.test(
      text
    );
  const explicitTestEvidence =
    /(?:\u6d4b\u8bd5(?:\u7ed3\u679c|\u8f93\u51fa|\u547d\u4ee4|\u7528\u4f8b)|\u9000\u51fa\u7801|test (?:result|output|command|case)|exit code|vitest|lint|typecheck)/i.test(
      text
    );
  if (responseCriterion && !explicitTestEvidence) {
    return ['runtime_trace'];
  }
  if (/(测试|test|vitest|lint|typecheck|退出码|命令结果)/i.test(text)) {
    kinds.add('test_result');
  }
  if (/(启动|electron|界面|窗口|黑屏|startup)/i.test(text)) {
    kinds.add('startup_result');
  }
  if (/(产物|安装包|artifact|文件存在)/i.test(text)) kinds.add('artifact');
  if (/(git|diff|差异)/i.test(text)) kinds.add('git_diff');
  if (/(变更文件|changed file)/i.test(text)) kinds.add('changed_file');
  if (/(运行轨迹|runtime trace|工具轨迹)/i.test(text)) kinds.add('runtime_trace');
  return [...kinds];
}

function normalizeGoalEvidenceLocator(value: string): string {
  return value
    .toLocaleLowerCase('en-US')
    .replace(/["'`]/g, '')
    .replace(/\\/g, '/')
    .replace(/\s+/g, ' ')
    .trim();
}

export function validateGoalPlan(plan: GoalPlan): void {
  if (!plan.title.trim() || !plan.summary.trim()) throw new Error('Goal plan is incomplete.');
  if (!plan.criteria.some((criterion) => criterion.kind === 'required')) {
    throw new Error('Goal plan must contain at least one required acceptance criterion.');
  }
  const unauditableCriterion = plan.criteria.find(
    (criterion) =>
      criterion.kind === 'required' &&
      expectedGoalEvidenceKinds(`${criterion.description} ${criterion.evidenceRequired.join(' ')}`)
        .length === 0
  );
  if (unauditableCriterion) {
    throw new Error(
      `Required acceptance criterion "${unauditableCriterion.id}" must name an auditable evidence type.`
    );
  }
  const requiredCriteria = plan.criteria.filter((criterion) => criterion.kind === 'required');
  for (const evidenceKind of [
    'test_result',
    'startup_result',
    'artifact',
    'git_diff',
    'changed_file',
    'runtime_trace',
  ] as const) {
    const sameKind = requiredCriteria.filter((criterion) =>
      expectedGoalEvidenceKinds(
        `${criterion.description} ${criterion.evidenceRequired.join(' ')}`
      ).includes(evidenceKind)
    );
    if (sameKind.length < 2) continue;
    const locators = sameKind.map((criterion) => ({
      criterion,
      locator: normalizeGoalEvidenceLocator(criterion.evidenceLocator || ''),
    }));
    const missing = locators.find(({ locator }) => locator.length < 6);
    if (missing) {
      throw new Error(
        `Required acceptance criterion "${missing.criterion.id}" must define a unique evidenceLocator for shared evidence kind ${evidenceKind}.`
      );
    }
    if (new Set(locators.map(({ locator }) => locator)).size !== locators.length) {
      throw new Error(
        `Required acceptance criteria sharing evidence kind ${evidenceKind} must use distinct evidenceLocator values.`
      );
    }
    const overlapping = locators.find(({ locator }, index) =>
      locators.some(
        ({ locator: other }, otherIndex) =>
          index !== otherIndex &&
          (locator.startsWith(`${other} `) || other.startsWith(`${locator} `))
      )
    );
    if (overlapping) {
      throw new Error(
        `Required acceptance criteria sharing evidence kind ${evidenceKind} must not use overlapping evidenceLocator prefixes.`
      );
    }
  }
  if (plan.steps.length === 0) throw new Error('Goal plan must contain executable steps.');
}

export class GoalOrchestrator {
  private readonly strategyThreshold: number;
  private readonly wait: (delayMs: number, signal?: AbortSignal) => Promise<void>;
  private readonly retryBaseDelayMs: number;
  private readonly maxTransientRetries: number;

  constructor(private readonly dependencies: GoalOrchestratorDependencies) {
    this.strategyThreshold = Math.max(1, dependencies.strategyThreshold ?? 3);
    this.wait =
      dependencies.wait ??
      ((delayMs, signal) =>
        new Promise((resolve) => {
          if (signal?.aborted) {
            resolve();
            return;
          }
          const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
          }, delayMs);
          const onAbort = () => {
            clearTimeout(timer);
            resolve();
          };
          signal?.addEventListener('abort', onAbort, { once: true });
        }));
    this.retryBaseDelayMs = Math.max(0, dependencies.retryBaseDelayMs ?? 1_000);
    this.maxTransientRetries = Math.max(0, dependencies.maxTransientRetries ?? 3);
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
      goal =
        existing.status === 'budget_limited'
          ? store.extendGoalBudget(existing.id, {
              workerRounds: input.maxWorkerRounds ?? 8,
              verifierRounds: input.maxVerifierRounds ?? input.maxWorkerRounds ?? 8,
            })
          : existing;
      if (['paused', 'interrupted', 'blocked', 'budget_limited'].includes(goal.status)) {
        goal = store.claimGoalForResume(goal.id, {
          phase: 'execution',
          currentAction: '已领取恢复请求，正在重新核验证据',
        });
      }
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
      if (input.classification) {
        store.addGoalEvent(goal.id, 'goal_classified', input.classification);
      }
    }

    const objective = input.goalId ? goal.objective : input.objective;

    if (!goal.planBaseline) {
      goal = store.transitionGoal(goal.id, 'planning', {
        phase: 'planning',
        currentAction: '正在生成结构化计划和验收基线',
      });
      let plan: GoalPlan;
      try {
        const proposedPlan = await this.dependencies.planner({
          goal,
          objective,
          executionContext: input.precisionContext,
          signal: this.dependencies.signal,
        });
        plan = preparePrecisionPlan(proposedPlan, objective, input.precisionContext);
        this.validatePlan(plan);
      } catch (error) {
        const current = store.getGoal(goal.id) || goal;
        if (this.shouldStop(current)) return current;
        if (!this.shouldUseDeterministicFallback(error, 'planner')) {
          return this.failRole(current, 'planner', error);
        }
        plan = buildPrecisionFallbackPlan(objective, input.precisionContext);
        this.validatePlan(plan);
        store.addGoalEvent(goal.id, 'planner_fallback_used', {
          category: classifyAgentFailure(error).category,
          message: error instanceof Error ? error.message : String(error),
        });
      }
      goal = store.getGoal(goal.id) as GoalRecord;
      if (this.shouldStop(goal)) return goal;
      goal = store.saveGoalPlan(goal.id, plan, { freezeBaseline: true });
    }
    goal = store.transitionGoal(goal.id, 'executing', {
      phase: 'execution',
      currentAction: input.goalId ? '已恢复目标，正在重新核验证据并继续执行' : '正在执行计划',
    });

    const startedAt = Date.now();
    const baseElapsedMs = goal.budget.elapsedMs;
    for (let round = goal.workerRounds + 1; round <= goal.budget.maxWorkerRounds; round += 1) {
      goal = store.getGoal(goal.id) as GoalRecord;
      if (this.shouldStop(goal)) return goal;

      goal = store.updateGoalProgress(goal.id, {
        workerRounds: round,
        elapsedMs: baseElapsedMs + (Date.now() - startedAt),
        currentAction: `工作模型执行第 ${round} 轮`,
      });
      let workerResult: GoalWorkerResult;
      try {
        workerResult = await this.dependencies.worker({
          goal,
          objective,
          planBaseline: goal.planBaseline as GoalPlan,
          currentPlan: goal.currentPlan as GoalPlan,
          gaps: goal.gaps,
          strategy: goal.strategy,
          workerRound: round,
          signal: this.dependencies.signal,
        });
      } catch (error) {
        goal = store.getGoal(goal.id) as GoalRecord;
        if (this.shouldStop(goal)) return goal;
        const failure = classifyAgentFailure(error);
        store.addGoalEvent(goal.id, 'worker_failed', {
          workerRound: round,
          category: failure.category,
          retryable: failure.retryable,
          message: failure.message,
        });
        const recoverable = failure.category === 'loop_guard' || failure.retryable;
        if (recoverable) {
          const recoveryGap: GoalGap = {
            criterionId: 'runtime-recovery',
            summary:
              failure.category === 'loop_guard'
                ? '工作过程出现重复调用，必须检查真实状态并改用不同方法继续。'
                : `工作轮次因${failure.category}中断，继续前必须核验已产生的副作用和文件状态。`,
            evidence: [failure.message],
            severity: 'blocking',
          };
          const stall = updateGoalStall(
            goal.gapFingerprint,
            goal.stallCount,
            [recoveryGap],
            this.strategyThreshold
          );
          const recoveryStage =
            failure.category !== 'loop_guard'
              ? 'retry'
              : stall.repeatCount === 1
                ? 'correct'
                : stall.repeatCount < this.strategyThreshold
                  ? 'replan'
                  : 'reframe';
          goal = store.updateGoalProgress(goal.id, {
            gaps: [recoveryGap],
            gapFingerprint: stall.fingerprint,
            stallCount: stall.repeatCount,
            currentAction:
              recoveryStage === 'correct'
                ? '检测到重复调用，正在纠偏并核验真实状态'
                : recoveryStage === 'replan'
                  ? '重复仍在继续，正在暂停当前做法并重新规划'
                  : recoveryStage === 'reframe'
                    ? '停滞持续，正在重构实现或验证策略'
                    : '临时失败，正在核验副作用后有限重试',
          });
          if (recoveryStage === 'replan') {
            let replanned: GoalPlan;
            try {
              const proposedPlan = await this.dependencies.planner({
                goal,
                objective,
                replan: {
                  planBaseline: goal.planBaseline as GoalPlan,
                  currentPlan: goal.currentPlan as GoalPlan,
                  gaps: [recoveryGap],
                },
                executionContext: input.precisionContext,
                signal: this.dependencies.signal,
              });
              replanned = preparePrecisionPlan(proposedPlan, objective, input.precisionContext);
              this.validatePlan(replanned);
            } catch (error) {
              const current = store.getGoal(goal.id) || goal;
              if (this.shouldStop(current)) return current;
              if (!this.shouldUseDeterministicFallback(error, 'planner')) {
                return this.failRole(current, 'planner', error);
              }
              replanned = buildPrecisionFallbackPlan(objective, input.precisionContext);
              this.validatePlan(replanned);
              store.addGoalEvent(goal.id, 'planner_fallback_used', {
                phase: 'replan',
                category: classifyAgentFailure(error).category,
                message: error instanceof Error ? error.message : String(error),
              });
            }
            goal = store.getGoal(goal.id) as GoalRecord;
            if (this.shouldStop(goal)) return goal;
            const currentPlan = this.preserveBaselineCriteria(
              replanned,
              goal.planBaseline as GoalPlan,
              goal.currentPlan as GoalPlan
            );
            goal = store.saveGoalPlan(goal.id, currentPlan);
            store.addGoalEvent(goal.id, 'goal_replanned', {
              repeatCount: stall.repeatCount,
              gapFingerprint: stall.fingerprint,
              title: currentPlan.title,
            });
          }
          const shouldInvokeStrategy =
            stall.shouldReframeStrategy &&
            (stall.repeatCount === this.strategyThreshold || !goal.strategy);
          if (shouldInvokeStrategy) {
            let strategy: GoalStrategy;
            try {
              strategy = await this.dependencies.strategist({
                goal,
                planBaseline: goal.planBaseline as GoalPlan,
                gaps: [recoveryGap],
                gapFingerprint: stall.fingerprint,
                repeatCount: stall.repeatCount,
                signal: this.dependencies.signal,
              });
            } catch (error) {
              const current = store.getGoal(goal.id) || goal;
              if (this.shouldStop(current)) return current;
              if (!this.shouldUseDeterministicFallback(error, 'strategist')) {
                return this.failRole(current, 'strategist', error);
              }
              strategy = this.buildDeterministicStrategy([recoveryGap]);
              store.addGoalEvent(goal.id, 'strategist_fallback_used', {
                category: classifyAgentFailure(error).category,
                message: error instanceof Error ? error.message : String(error),
              });
            }
            goal = store.getGoal(goal.id) as GoalRecord;
            if (this.shouldStop(goal)) return goal;
            goal = store.updateGoalProgress(goal.id, { strategy });
            store.addGoalEvent(goal.id, 'strategy_reframed', {
              repeatCount: stall.repeatCount,
              reason: strategy.reason,
            });
          }
          store.addGoalEvent(goal.id, 'worker_recovery_requested', {
            workerRound: round,
            category: failure.category,
            repeatCount: stall.repeatCount,
            recoveryStage,
          });

          const retryDecision = failure.retryable
            ? computeRetryDecision({
                retryable: true,
                attempt: Math.max(0, stall.repeatCount - 1),
                maxAttempts: this.maxTransientRetries,
                idempotent: this.isExplicitlyRetrySafe(error),
                baseDelayMs: this.retryBaseDelayMs,
              })
            : undefined;

          if (round >= goal.budget.maxWorkerRounds || retryDecision?.retry === false) {
            store.addGoalEvent(goal.id, 'goal_paused_after_stall', {
              workerRound: round,
              category: failure.category,
              repeatCount: stall.repeatCount,
              retryExhausted: retryDecision?.retry === false,
            });
            return store.transitionGoal(goal.id, 'paused', {
              phase: shouldInvokeStrategy || goal.strategy ? 'strategy' : 'repair',
              currentAction:
                failure.category === 'loop_guard'
                  ? '重复调用在纠偏、重规划和策略重构后仍未解除，已暂停并保存进度'
                  : '临时错误在有限恢复轮次后仍未解除，已暂停并保存进度',
            });
          }

          if (retryDecision?.retry && retryDecision.delayMs > 0) {
            await this.wait(retryDecision.delayMs, this.dependencies.signal);
          }

          goal = store.getGoal(goal.id) as GoalRecord;
          if (this.shouldStop(goal)) return goal;

          goal = store.transitionGoal(goal.id, 'repairing', {
            phase:
              recoveryStage === 'reframe'
                ? 'strategy'
                : recoveryStage === 'replan'
                  ? 'planning'
                  : 'repair',
            currentAction: '正在根据失败证据重新规划',
          });
          goal = store.transitionGoal(goal.id, 'executing', {
            phase: 'execution',
            currentAction: '已切换恢复策略，开始下一轮执行',
          });
          continue;
        }
        const blockingCategories = new Set([
          'provider_config',
          'auth',
          'permission_denied',
          'command_not_found',
          'invalid_arguments',
          'file_conflict',
        ]);
        return store.transitionGoal(
          goal.id,
          blockingCategories.has(failure.category) ? 'blocked' : 'failed',
          {
            currentAction: `工作轮次停止：${failure.message}`,
          }
        );
      }

      goal = store.getGoal(goal.id) as GoalRecord;
      if (this.shouldStop(goal)) return goal;
      goal = store.updateGoalProgress(goal.id, {
        tokensUsed: goal.budget.tokensUsed + Math.max(0, workerResult.tokensUsed),
        elapsedMs: baseElapsedMs + (Date.now() - startedAt),
      });
      for (const evidence of workerResult.evidence) {
        store.addGoalEvidence(
          goal.id,
          this.bindEvidenceToCriteria(evidence, goal.planBaseline as GoalPlan),
          { expectedEvidenceEpoch: goal.evidenceEpoch }
        );
      }

      goal = store.getGoal(goal.id) as GoalRecord;
      if (this.shouldStop(goal)) return goal;
      if (this.budgetExceeded(goal)) {
        return store.transitionGoal(goal.id, 'budget_limited', {
          currentAction: '目标达到 token 或时间预算限制',
        });
      }

      const stopDecision = classifyPrematureStop(workerResult.output, {
        hasUnmetCriteria: true,
        hasActionableNextStep: true,
        externalBlocker: false,
      });
      if (stopDecision.premature) {
        const prematureGap: GoalGap = {
          criterionId: 'premature-stop',
          summary: '工作模型提前停止，但仍有可执行的验收工作，必须继续。',
          evidence: [workerResult.output.slice(0, 500)],
          severity: 'blocking',
        };
        store.addGoalEvent(goal.id, 'premature_stop_detected', {
          workerRound: round,
          output: workerResult.output.slice(0, 500),
        });
        goal = store.updateGoalProgress(goal.id, {
          gaps: [prematureGap],
          currentAction: '检测到提前停止，正在继续未完成工作',
        });
        if (round >= goal.budget.maxWorkerRounds) {
          return store.transitionGoal(goal.id, 'budget_limited', {
            currentAction: '提前停止后已达到最大工作轮次，进度已保存',
          });
        }
        goal = store.transitionGoal(goal.id, 'repairing', {
          phase: 'repair',
          currentAction: '正在纠正提前停止并继续执行',
        });
        goal = store.transitionGoal(goal.id, 'executing', {
          phase: 'execution',
          currentAction: '继续执行尚未完成的验收工作',
        });
        continue;
      }

      goal = store.transitionGoal(goal.id, 'verifying', {
        phase: 'verification',
        currentAction: `独立验收第 ${goal.verifierRounds + 1} 轮`,
      });
      const verifierRound = goal.verifierRounds + 1;
      // A resumed goal starts a new evidence epoch. Historical evidence is useful
      // context, but only fresh evidence from the claimed resume may satisfy the
      // immutable acceptance baseline.
      const recordedEvidence = store.listGoalEvidence(goal.id, {
        evidenceEpoch: goal.evidenceEpoch,
      });
      let verdict: GoalVerifierVerdict;
      try {
        verdict = await this.dependencies.verifier({
          goal,
          objective,
          planBaseline: goal.planBaseline as GoalPlan,
          currentPlan: goal.currentPlan as GoalPlan,
          workerResult,
          evidence: recordedEvidence,
          workspaceDiff: workerResult.workspaceDiff || '',
          previousGaps: goal.gaps,
          verifierRound,
          readOnly: true,
          signal: this.dependencies.signal,
        });
      } catch (error) {
        const current = store.getGoal(goal.id) || goal;
        if (this.shouldStop(current)) return current;
        if (!this.shouldUseDeterministicFallback(error, 'verifier')) {
          return this.failRole(current, 'verifier', error);
        }
        verdict = {
          passed: true,
          summary: '模型结构化验收不可用，已切换为本地逐项真实证据验收。',
          gaps: [],
          checkedCriterionIds: (current.planBaseline as GoalPlan).criteria
            .filter((criterion) => criterion.kind === 'required')
            .map((criterion) => criterion.id),
        };
        store.addGoalEvent(goal.id, 'verifier_fallback_used', {
          category: classifyAgentFailure(error).category,
          message: error instanceof Error ? error.message : String(error),
        });
      }
      goal = store.getGoal(goal.id) as GoalRecord;
      if (this.shouldStop(goal)) return goal;
      verdict = this.requireAllCriteria(verdict, goal.planBaseline as GoalPlan, recordedEvidence);
      goal = store.updateGoalProgress(goal.id, {
        verifierRounds: verifierRound,
        elapsedMs: baseElapsedMs + (Date.now() - startedAt),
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

      const shouldInvokeStrategy =
        stall.shouldReframeStrategy &&
        (stall.repeatCount === this.strategyThreshold || !goal.strategy);
      if (shouldInvokeStrategy) {
        let strategy: GoalStrategy;
        try {
          strategy = await this.dependencies.strategist({
            goal,
            planBaseline: goal.planBaseline as GoalPlan,
            gaps: verdict.gaps,
            gapFingerprint: stall.fingerprint,
            repeatCount: stall.repeatCount,
            signal: this.dependencies.signal,
          });
        } catch (error) {
          const current = store.getGoal(goal.id) || goal;
          if (this.shouldStop(current)) return current;
          if (!this.shouldUseDeterministicFallback(error, 'strategist')) {
            return this.failRole(current, 'strategist', error);
          }
          strategy = this.buildDeterministicStrategy(verdict.gaps);
          store.addGoalEvent(goal.id, 'strategist_fallback_used', {
            category: classifyAgentFailure(error).category,
            message: error instanceof Error ? error.message : String(error),
          });
        }
        goal = store.getGoal(goal.id) as GoalRecord;
        if (this.shouldStop(goal)) return goal;
        goal = store.updateGoalProgress(goal.id, { strategy });
        store.addGoalEvent(goal.id, 'strategy_reframed', {
          repeatCount: stall.repeatCount,
          reason: strategy.reason,
        });
      }

      if (
        stall.shouldReframeStrategy &&
        !shouldInvokeStrategy &&
        stall.repeatCount > this.strategyThreshold &&
        goal.strategy
      ) {
        store.addGoalEvent(goal.id, 'goal_paused_after_stall', {
          category: 'acceptance_stall',
          repeatCount: stall.repeatCount,
          gapFingerprint: stall.fingerprint,
          gaps: verdict.gaps,
        });
        return store.transitionGoal(goal.id, 'paused', {
          phase: 'strategy',
          currentAction:
            '相同验收缺口在一次策略调整后仍未收敛，可能存在证据识别或验收链路异常；已暂停并保存进度',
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
    validateGoalPlan(plan);
  }

  private preserveBaselineCriteria(
    replanned: GoalPlan,
    baseline: GoalPlan,
    previous: GoalPlan
  ): GoalPlan {
    const baselineIds = new Set(baseline.criteria.map((criterion) => criterion.id));
    return {
      ...replanned,
      criteria: [
        ...baseline.criteria.map((criterion) => ({
          ...criterion,
          evidenceRequired: [...criterion.evidenceRequired],
        })),
        ...replanned.criteria
          .filter((criterion) => !baselineIds.has(criterion.id))
          .map((criterion) => ({
            ...criterion,
            evidenceRequired: [...criterion.evidenceRequired],
          })),
      ],
      deviations: [
        ...new Set([
          ...previous.deviations,
          ...replanned.deviations,
          'LoopGuard 触发重新规划；不可变验收基线保持不变。',
        ]),
      ],
    };
  }

  private requireAllCriteria(
    verdict: GoalVerifierVerdict,
    baseline: GoalPlan,
    evidence: GoalEvidence[]
  ): GoalVerifierVerdict {
    const checked = new Set(verdict.checkedCriterionIds);
    const missing = baseline.criteria.filter(
      (criterion) => criterion.kind === 'required' && !checked.has(criterion.id)
    );
    const missingEvidence = verdict.passed
      ? baseline.criteria
          .filter((criterion) => criterion.kind === 'required' && checked.has(criterion.id))
          .map((criterion) => ({
            criterion,
            missingKinds: this.expectedEvidenceKinds(
              `${criterion.description} ${criterion.evidenceRequired.join(' ')}`
            ).filter(
              (kind) =>
                !evidence.some(
                  (item) =>
                    item.criterionIds.includes(criterion.id) &&
                    item.kind === kind &&
                    this.isTrustworthyPassingEvidence(item)
                )
            ),
          }))
          .filter(({ missingKinds }) => missingKinds.length > 0)
      : [];
    const requiredIds = new Set(
      baseline.criteria
        .filter((criterion) => criterion.kind === 'required')
        .map((criterion) => criterion.id)
    );
    const unresolvedFailures = new Map<string, GoalEvidence>();
    for (const item of evidence) {
      if (item.passed === undefined) continue;
      for (const criterionId of item.criterionIds.filter((id) => requiredIds.has(id))) {
        const key = `${criterionId}:${item.kind}`;
        if (this.isTrustworthyPassingEvidence(item)) unresolvedFailures.delete(key);
        else if (item.passed === false) unresolvedFailures.set(key, item);
      }
    }
    if (
      missing.length === 0 &&
      missingEvidence.length === 0 &&
      (!verdict.passed || (evidence.length > 0 && unresolvedFailures.size === 0))
    ) {
      return verdict;
    }
    return {
      passed: false,
      summary:
        evidence.length === 0
          ? '没有记录任何可独立核验的真实证据。'
          : unresolvedFailures.size > 0
            ? '仍有未被后续成功结果覆盖的真实失败证据。'
            : missingEvidence.length > 0
              ? '强制验收项缺少类型匹配的真实证据。'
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
        ...(evidence.length === 0
          ? [
              {
                criterionId: 'evidence',
                summary: '执行者只有完成声明，缺少真实证据，不能判定目标完成。',
                evidence: [],
                severity: 'blocking' as const,
              },
            ]
          : []),
        ...[...unresolvedFailures.values()].map((item) => ({
          criterionId: 'failed-evidence',
          summary: `存在未解决的真实失败证据：${item.summary}`,
          evidence: [item.source],
          severity: 'blocking' as const,
        })),
        ...missingEvidence.map(({ criterion, missingKinds }) => ({
          criterionId: criterion.id,
          summary: `强制验收项“${criterion.description}”缺少 ${missingKinds.join(
            ' / '
          )} 类型的真实通过证据。`,
          evidence: criterion.evidenceRequired,
          severity: 'blocking' as const,
        })),
      ],
    };
  }

  private expectedEvidenceKinds(text: string): GoalEvidenceKind[] {
    return expectedGoalEvidenceKinds(text);
  }

  private bindEvidenceToCriteria(
    evidence: AddGoalEvidenceInput,
    baseline: GoalPlan
  ): AddGoalEvidenceInput {
    const validRequiredIds = new Set(
      baseline.criteria
        .filter((criterion) => criterion.kind === 'required')
        .map((criterion) => criterion.id)
    );
    const explicit = [...new Set(evidence.criterionIds || [])].filter((id) =>
      validRequiredIds.has(id)
    );
    if (explicit.length > 0) return { ...evidence, criterionIds: explicit };

    const candidates = baseline.criteria.filter(
      (criterion) =>
        criterion.kind === 'required' &&
        this.expectedEvidenceKinds(
          `${criterion.description} ${criterion.evidenceRequired.join(' ')}`
        ).includes(evidence.kind)
    );
    const normalizedSource = this.normalizeEvidenceLocator(evidence.source);
    const normalizedOutput =
      evidence.kind === 'runtime_trace' && typeof evidence.metadata?.output === 'string'
        ? this.normalizeEvidenceLocator(evidence.metadata.output)
        : '';
    const locatorMatches =
      normalizedSource.length >= 6
        ? candidates.filter((criterion) => {
            const explicitLocator = this.normalizeEvidenceLocator(criterion.evidenceLocator || '');
            if (explicitLocator.length >= 6) {
              return (
                normalizedSource === explicitLocator ||
                normalizedSource.startsWith(`${explicitLocator}:`) ||
                (normalizedOutput.length >= 6 && normalizedOutput.includes(explicitLocator)) ||
                this.matchesSemanticEvidenceLocator(explicitLocator, evidence)
              );
            }
            return criterion.evidenceRequired.some((requirement) =>
              this.normalizeEvidenceLocator(requirement).includes(normalizedSource)
            );
          })
        : [];
    return {
      ...evidence,
      criterionIds:
        locatorMatches.length === 1
          ? [locatorMatches[0].id]
          : candidates.length === 1 && !candidates[0].evidenceLocator
            ? [candidates[0].id]
            : [],
    };
  }

  private matchesSemanticEvidenceLocator(locator: string, evidence: AddGoalEvidenceInput): boolean {
    const output = typeof evidence.metadata?.output === 'string' ? evidence.metadata.output : '';
    const directResponse = evidence.metadata?.directAssistantResponse === true;
    if (locator === 'assistant_response') return directResponse;
    if (locator === 'research_sources') {
      return !directResponse && /https?:\/\/[^\s"')\]]+/i.test(output);
    }
    if (locator === 'numeric_recalculation') {
      const numericValues = output.match(/-?\d+(?:\.\d+)?/g) || [];
      return (
        !directResponse &&
        numericValues.length >= 2 &&
        /(?:合计|总计|税额|价税|重算|复核|差异|sum|total|formula|recalculat)/i.test(output)
      );
    }
    if (locator === 'code_validation') return evidence.kind === 'test_result';
    if (/^\.[a-z0-9]+$/i.test(locator)) {
      return evidence.kind === 'artifact' && evidence.source.toLowerCase().endsWith(locator);
    }
    return false;
  }

  private normalizeEvidenceLocator(value: string): string {
    return normalizeGoalEvidenceLocator(value);
  }

  private isTrustworthyPassingEvidence(evidence: GoalEvidence): boolean {
    if (evidence.passed !== true || evidence.kind === 'checkpoint') return false;
    const metadata = evidence.metadata || {};
    const output = typeof metadata.output === 'string' ? metadata.output : '';
    if (metadata.skipped === true || /(?:\bskipped?\b|跳过)/i.test(output)) return false;
    const failureComparableOutput = output.replace(/\b0+\s+fail(?:ed|ures?)\b/gi, '');
    if (/(?:\b[1-9]\d*\s+failed\b|\bfail(?:ed|ure)?\b|失败)/i.test(failureComparableOutput)) {
      return false;
    }
    if (evidence.kind === 'test_result') return metadata.exitCode === 0;
    if (evidence.kind === 'startup_result') {
      return (
        metadata.exitCode === 0 &&
        metadata.rendererVisible === true &&
        metadata.blackScreen === false &&
        metadata.visualVerifier === 'gui_verify_vision' &&
        metadata.trustedGuiServer === true &&
        metadata.freshCapture === true &&
        typeof metadata.capturedAt === 'number' &&
        typeof metadata.startupTraceStepId === 'string' &&
        metadata.startupTraceStepId.length > 0 &&
        typeof metadata.screenshotPath === 'string' &&
        metadata.screenshotPath.length > 0 &&
        metadata.screenshotExists === true &&
        typeof metadata.screenshotHash === 'string' &&
        metadata.screenshotHash.length === 64 &&
        evidence.hash === metadata.screenshotHash
      );
    }
    if (evidence.kind === 'artifact') return metadata.exists === true;
    if (evidence.kind === 'git_diff' || evidence.kind === 'changed_file') {
      return Boolean(evidence.hash);
    }
    return evidence.kind === 'runtime_trace' && Boolean(evidence.hash);
  }

  private failRole(
    goal: GoalRecord,
    role: 'planner' | 'verifier' | 'strategist',
    error: unknown
  ): GoalRecord {
    const current = this.dependencies.store.getGoal(goal.id) || goal;
    if (this.shouldStop(current)) return current;
    const failure = classifyAgentFailure(error);
    this.dependencies.store.addGoalEvent(goal.id, `${role}_failed`, {
      category: failure.category,
      retryable: failure.retryable,
      message: failure.message,
    });
    const blockedCategories = new Set([
      'provider_config',
      'auth',
      'permission_denied',
      'command_not_found',
      'invalid_arguments',
      'file_conflict',
    ]);
    const roleLabel = role === 'planner' ? '计划器' : role === 'verifier' ? '独立验收器' : '策略器';
    return this.dependencies.store.transitionGoal(
      current.id,
      blockedCategories.has(failure.category) ? 'blocked' : 'failed',
      { currentAction: `${roleLabel}停止：${failure.message}` }
    );
  }

  private shouldUseDeterministicFallback(
    error: unknown,
    role: 'planner' | 'verifier' | 'strategist'
  ): boolean {
    const failure = classifyAgentFailure(error);
    if (failure.category === 'model_format') return true;
    if (role !== 'planner') return false;
    return /(?:goal plan|required acceptance criterion|acceptance criteria|plan step|criterion|evidencelocator|auditable evidence)/i.test(
      failure.message
    );
  }

  private buildDeterministicStrategy(gaps: GoalGap[]): GoalStrategy {
    return {
      reason: '结构化策略输出不可用，按当前真实缺口切换为确定性修复路径。',
      changedApproach: [
        '停止重复失败的方法，先检查已有文件、工具结果和副作用，再选择当前环境可执行的替代路径。',
      ],
      nextActions: gaps.length
        ? gaps.map((gap) => `针对验收项 ${gap.criterionId} 补齐真实证据：${gap.summary}`)
        : ['重新核对用户原始要求，并补齐缺失的真实产物或验证证据。'],
    };
  }

  private shouldStop(goal: GoalRecord): boolean {
    return (
      this.dependencies.signal?.aborted === true ||
      ['paused', 'blocked', 'budget_limited', 'completed', 'cancelled', 'failed'].includes(
        goal.status
      )
    );
  }

  private isExplicitlyRetrySafe(error: unknown): boolean {
    return Boolean(
      error &&
      typeof error === 'object' &&
      'goalRetrySafe' in error &&
      (error as { goalRetrySafe?: unknown }).goalRetrySafe === true
    );
  }

  private budgetExceeded(goal: GoalRecord): boolean {
    return (
      (goal.budget.tokenLimit !== undefined && goal.budget.tokensUsed >= goal.budget.tokenLimit) ||
      (goal.budget.timeLimitMs !== undefined && goal.budget.elapsedMs >= goal.budget.timeLimitMs)
    );
  }
}
