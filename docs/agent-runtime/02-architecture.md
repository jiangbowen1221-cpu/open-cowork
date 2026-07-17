# Agent 目标运行时架构

## 定位

目标运行时是阿拉丁现有执行引擎外的一层可靠性控制，不替换 Pi Agent SDK，不另建聊天系统。普通会话仍直接使用原有 `SessionManager → AgentEngine → ClaudeAgentRunner` 路径；只有 `session.agentMode === 'goal'` 时进入目标编排。

## 运行链路

1. `WelcomeView` 允许用户明确选择普通对话或长期目标，默认仍是普通对话。
2. `SessionManager.processPrompt()` 继续统一处理附件、工作目录、模型、专项技能和消息持久化。
3. 目标模式调用 `GoalOrchestrator`；普通模式执行原逻辑。
4. 计划器通过 `runPiAiOneShot()` 使用新上下文生成结构化计划，首次计划冻结为不可变基线；每条强制标准必须声明可审计的证据类型，含糊标准不能进入执行阶段。
5. 工作轮次调用原有 `runAgentTask()`，所以 Skills、MCP、专项技能绑定、权限和沙箱不变。
6. 工具轨迹由 `goal-evidence.ts` 转成真实证据；证据通过 `criterionIds` 绑定具体标准，目标相关文件检查点只保存哈希和状态，不自动 Git 提交。
7. 验收器通过另一个新的无工具上下文只读验收。工作模型的完成声明不是证据。
8. 未通过时，缺口写回数据库并进入返工；同一缺口重复达到阈值后，隔离策略器要求改变方法。
9. 只有验收通过、所有 required 标准分别具有与自身绑定的可信通过证据、且不存在未覆盖失败证据，状态机才允许 `completed`。测试证据必须是退出码 0 且未跳过、产物证据必须证明文件存在，检查点不能替代强制验收证据。

## 关键模块

- `src/main/goal/goal-types.ts`：目标、计划、标准、证据、缺口、预算和策略类型。
- `src/main/goal/goal-state-machine.ts`：状态转换、重启恢复、缺口指纹、提前停止和有限重试规则。
- `src/main/goal/goal-orchestrator.ts`：计划、工作、证据、验收、返工、策略重构和完成门槛。
- `src/main/goal/goal-role-runtime.ts`：隔离计划器、验收器和策略器的真实模型调用。
- `src/main/goal/goal-role-prompts.ts`：严格 JSON 契约和压缩后的 `<goal_state>`。
- `src/main/goal/goal-evidence.ts`：工具轨迹证据和无提交文件检查点。
- `src/main/run/run-store.ts`：目标、事件、证据和运行关联的 SQLite 事实源。
- `src/main/session/session-manager.ts`：真实会话入口、目标控制和原能力兼容边界。
- `RunStatusPanel.tsx`：现有聊天页内的目标状态和暂停/继续/取消/返回控制。

## 完成权限

工作运行可以结束，但不能直接完成目标。`AgentRunStore.transitionGoal()` 只允许从 `verifying` 进入 `completed`；`GoalOrchestrator` 还会逐项检查 required 标准、标准绑定证据和未解决失败证据。这两层共同防止执行者绕过验收。

## 取消、恢复与副作用边界

- 目标暂停或取消会中止当前角色调用，并在下一次可观察边界重新读取持久化状态；已取消目标不会继续进入下一轮写文件。
- 恢复操作先在 SQLite 中原子占用目标，再进入执行队列；同一目标不能被两个恢复请求并发启动，恢复运行通过 `parent_run_id` 关联上一运行。
- 工具轨迹记录是否具有副作用和是否幂等。只有明确标记为可安全重试、且检查点未发现目标文件变化的失败，才允许有限重试；未知副作用默认不重放。

## 数据和隐私

计划、摘要、缺口和有限证据保存在本机 SQLite。目标运行时没有新增遥测、代码上传、第三方仓库上传或账号系统。模型调用继续使用用户当前选择的阿拉丁模型配置；其数据边界与原有模型调用一致。
