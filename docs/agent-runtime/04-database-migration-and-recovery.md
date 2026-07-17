# 数据库迁移与恢复

## 兼容迁移

`sessions` 新增 `agent_mode TEXT NOT NULL DEFAULT 'chat'`。旧会话缺少该字段时自动补列并作为普通对话加载；原 `mode = general/specialized` 与专项技能快照保持不变。

`agent_runs` 新增可空 `goal_id`。旧运行无需回填，仍按原逻辑读取。

新增：

- `agent_goals`：原始目标、状态、阶段、计划/基线、轮次、缺口、指纹、策略、预算、父/恢复关系和时间戳。
- `goal_events`：创建、状态切换、验收、恢复、预算扩展等审计事件。
- `goal_evidence`：测试、启动、产物、变更文件、运行轨迹和检查点证据；`criterion_ids_json` 保存证据实际支持的验收标准 ID，避免用无关证据误判其他标准已满足。

所有迁移使用 `CREATE TABLE IF NOT EXISTS` 和兼容的补列逻辑。迁移测试从不含新字段的旧 `agent_runs` 表开始，验证旧记录保留且新列可用。

## 异常退出

启动时，queued/running 等旧运行恢复为 `interrupted`；active/planning/executing/verifying/repairing 目标也恢复为 `interrupted`。completed/cancelled/failed 等终态不会被改写。

继续目标时复用同一个 goal ID、原始目标和不可变基线。恢复前先在数据库中原子切换为 executing，再加入执行队列；重复恢复请求会被拒绝。新运行通过 `parent_run_id` 关联该目标最近一次运行，预算限制目标可追加持久化轮次；不会新建一个看似相同但丢失历史的目标。

## 文件安全

检查点保存目标明确涉及文件的路径、存在状态、大小和 SHA-256。恢复时会把上一检查点与当前文件系统重新比较，区分新增、修改、删除和未变，并据此避免盲目重放已有副作用。路径必须位于工作目录内；不自动提交、不清理、不覆盖用户原有未提交文件。

## 回退

旧版本会忽略新增表和列；新表不会改变旧消息、会话和运行记录。应用代码回退前应先暂停目标并备份本机数据库。回退不会自动删除目标数据，重新升级后可继续读取。
