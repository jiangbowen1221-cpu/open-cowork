# 参考机制与阿拉丁原生实现映射

参考版本：Git `98c3b2438aa922fbbe6178a5c0a4c48f85edc8ce`，源码修订 `124d85bc5dc6e7805560215fcc6d5413944920e1`。

本工程阅读参考源码以理解可靠目标执行机制，然后按阿拉丁既有 TypeScript/Electron 架构重新设计。没有引入 Rust 运行时、TUI、认证、计费、上传、遥测或自动更新代码。

| 参考机制 | 阿拉丁原生实现 | 适配说明 |
| --- | --- | --- |
| goal tracker | `goal-types.ts`、`AgentRunStore.agent_goals` | 使用现有 SQLite 和会话 ID；状态、轮次、缺口、预算、策略持久化 |
| goal planner | `goal-role-runtime.ts` planner、`goal-role-prompts.ts` | 使用当前配置模型的一次性隔离上下文，JSON 严格校验 |
| immutable plan baseline | `saveGoalPlan(..., freezeBaseline)` | 数据层拒绝第二次冻结，当前计划只能记录偏差 |
| verifier | 隔离 one-shot verifier + `GoalOrchestrator.requireAllCriteria()` | 只读、默认不信任执行者；无证据或失败证据不能通过 |
| strategist | strategist + 缺口 SHA-256 指纹 | 同一缺口达到阈值才改变方法，防止每轮无关扩项 |
| stop detector | `classifyPrematureStop()` | 有可执行下一步时，“稍后再试/请用户检查”不视为真实完成 |
| retry/recovery | 失败分类 + 工作轮次恢复缺口 | 临时错误有限恢复；非幂等和参数/冲突错误不盲目重放 |
| compaction state | `buildGoalWorkerContext()` | 每轮重新注入原目标、基线、缺口、决策、文件、证据和下一步 |
| persistence/restart | `agent_goals`、`goal_events`、`goal_evidence` | 进程启动时 in-flight 目标变为 interrupted，终态不变 |
| workspace checkpoint | 文件哈希检查点 | 不自动提交用户项目，只比较目标明确记录的文件 |
| run loop | `GoalOrchestrator` 包裹现有 `runAgentTask()` | 保留 Pi Agent、Skills、MCP、专项绑定、附件、权限和沙箱 |

明确未采用：参考产品品牌和 UI、xAI 登录/订阅/计费、GCS/仓库上传、遥测/反馈、终端全屏界面、Pager、自动更新、Rust 执行框架、重复 Skills/MCP/沙箱实现、自动创建远程分支或提交用户项目。

