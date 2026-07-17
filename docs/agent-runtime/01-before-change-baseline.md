# Agent 目标运行时改造前基线

记录时间：2026-07-17  
基线提交：`8ce01d58e650d726d49f3cecf4a90522d6baf609`

## Git 状态

- 功能分支：`codex/grok-build-agent-runtime`
- 产品分支：`codex/西安爱生专板改造`
- 产品分支基点：`fd2f081c`
- 唯一原有未提交文件：`license-server/data/yuma-license-server.json`
- 保护规则：该文件不暂存、不提交、不覆盖、不还原。

## 改造前自动化结果

| 检查 | 结果 |
| --- | --- |
| `npm run typecheck` | 通过 |
| `npx vitest run` | 193 个文件；1105 通过、8 跳过；1113 项 |
| `npm run lint` | 通过；0 error，12 个既有 warning |

## 改造前执行架构

- `src/main/session/session-manager.ts` 负责会话、任务分类、运行创建和调用 Agent。
- `src/main/claude/agent-runner.ts` 负责 Pi Agent SDK 会话、工具、Skills、MCP、压缩、重试和 LoopGuard。
- `src/main/run/run-store.ts` 保存 Agent 运行、状态、父运行和快照。
- `src/main/run/run-snapshot.ts` 保存消息、轨迹、产物和恢复提示。
- `src/main/workflow/task-workflow.ts` 提供 general/code/cad 的 plan/execute/verify/repair 阶段。
- `src/renderer/components/RunStatusPanel.tsx` 显示现有运行状态和继续入口。

## 改造前能力与缺口

已有能力：真实 Agent 执行、Pi 会话复用、Skills、MCP、专项技能绑定、附件、工作目录、权限、沙箱、运行快照和启动时中断恢复。

核心缺口：普通长任务在一次工作模型返回后即可被标记完成；没有覆盖所有任务的持久化目标、不可变验收基线、独立只读验收、证据驱动返工、同缺口停滞策略和完整目标控制 UI。

## 前后对比场景

改造前后使用同一组场景：普通首页对话、自动 Skills、专项应用教程/附件/开始/返回、专项技能持续绑定、MCP、文件读写、上下文压缩、应用关闭恢复、取消、授权后台、浅色/深色/窄窗口和客户安装包启动。

新增目标模式另测：执行者错误宣称完成被拒绝、验收缺口返工后通过、同缺口触发策略重构、不同缺口持续收敛、工具有限重试、假测试/不存在产物被拒绝、恢复后重新核验证据。

