# 企业智能体工作台改造记录

日期：2026-06-12

## 目标与结果

本次以最小侵入方式，在现有 Electron 智能体架构上新增了企业知识库、精确溯源、告警事件驱动工作流、演示数据和运维专家 Skills。原有会话、Memory、MCP、定时任务和 Agent 执行链路保持不变。

已实现：

- 独立的“企业知识库”资产管理页面。
- 知识库创建、文档上传、删除，以及文档版本、来源、权限的管理。
- PDF、DOCX、Markdown、JSON、CSV 和纯文本解析。
- 文档分块、192 维确定性 embedding、向量相似度与关键词混合检索。
- 检索结果精确关联文档、版本、来源、内容哈希、块 ID 和行号。
- Agent 运行时注入企业知识检索工具，并要求回答附精确引用。
- 独立的“智能告警”页面。
- 告警事件根据级别、服务和来源规则匹配后自动创建 Agent 诊断会话。
- 内置知识库、知识文档、告警规则、告警事件等客户演示数据。
- 内置应急响应、管理层运维周报、故障复盘三项专家 Skills。
- 已将 DashScope OpenAI 兼容接口和 `kimi-k2.5` 配置到本机 Electron 加密配置存储中；密钥未写入仓库。

## 主要改动

### 企业知识库后端

- `src/main/enterprise/knowledge-service.ts`
  - 管理知识库、文档、资产文件和向量块。
  - 解析文档并生成本地 embedding。
  - 根据角色权限过滤文档和检索结果。
  - 返回可核验的精确引用。
  - 幂等初始化客户演示知识资产。
- `src/main/enterprise/knowledge-extension.ts`
  - 向 Agent 注入 `enterprise_knowledge_search` 工具。
  - 注入知识引用约束提示词。
- `src/shared/enterprise-types.ts`
  - 定义知识库、文档、分块、引用、检索和告警工作流的共享类型。

### 告警自动工作流

- `src/main/enterprise/alert-workflow-service.ts`
  - 保存告警规则与事件。
  - 按告警级别、服务和来源自动匹配规则。
  - 命中规则后调用现有 SessionManager 创建诊断会话。
- `src/main/index.ts`
  - 初始化企业服务和演示数据。
  - 注册知识库和告警 IPC。
  - 将知识库扩展接入现有 Agent Runtime Extension 链路。

### 前端与 IPC

- `src/preload/index.ts`
  - 暴露类型化的 `electronAPI.knowledge` 和 `electronAPI.alerts`。
- `src/renderer/components/settings/SettingsKnowledge.tsx`
  - 企业知识资产、上传索引、元数据、检索与溯源页面。
- `src/renderer/components/settings/SettingsAlerts.tsx`
  - 告警规则、告警事件和自动诊断会话页面。
- `src/renderer/components/SettingsPanel.tsx`
  - 新增“企业知识库”和“智能告警”两个设置入口。

### 专家 Skills

- `.claude/skills/incident-response-expert/SKILL.md`
- `.claude/skills/executive-ops-weekly-report/SKILL.md`
- `.claude/skills/failure-postmortem-expert/SKILL.md`

这些 Skills 分别约束应急诊断、管理层周报和故障复盘的分析流程、证据要求、输出结构和质量门槛。

### 新增依赖

- `pdf-parse@1.1.1`：文本型 PDF 提取。
- `mammoth@1.11.0`：DOCX 文本提取。
- `@types/pdf-parse@1.1.5`：TypeScript 类型。

## 数据位置

企业数据默认保存在 Electron `userData`，不写入 Git 仓库：

- 知识索引：`%APPDATA%\yuma-agent\enterprise-knowledge\knowledge-index.json`
- 上传原始资产：`%APPDATA%\yuma-agent\enterprise-knowledge\assets\`
- 演示源文件：`%APPDATA%\yuma-agent\enterprise-knowledge\demo-source\`
- 告警规则与事件：`%APPDATA%\yuma-agent\enterprise-alerts\alert-workflows.json`
- 模型配置：`%APPDATA%\yuma-agent\config.json`

本次运行后的实际演示数据核验结果：

- 1 个企业运维演示知识库。
- 3 份演示文档，版本分别为 `2.3`、`1.0`、`1.4`。
- 3 个已生成 embedding 的知识分块。
- 1 条高优告警自动诊断规则。
- 1 条支付核心链路演示告警事件。

## 测试与验证

新增自动化测试：

- `tests/enterprise-knowledge-service.test.ts`
  - 文档版本、来源、哈希、行号和引用溯源。
  - member 权限过滤。
  - embedding 确定性与归一化。
  - 结构化 JSON 解析、分块、检索与来源关联。
  - 演示数据幂等初始化。
- `tests/enterprise-alert-workflow-service.test.ts`
  - 告警事件命中规则后自动触发 Agent 会话回调。
  - 低于阈值时不触发。

已执行并通过：

- 企业功能与相关回归测试：5 个测试文件、43 个测试通过。
- 企业功能专项测试：2 个测试文件、5 个测试通过。
- `npm run typecheck`：通过。
- `npm run lint -- --no-fix`：0 个错误。
- `git diff --check`：通过。
- 三项专家 Skills 校验：全部 `Skill is valid!`。
- DashScope `kimi-k2.5` 真实 API 请求：返回 `API_OK`。
- Electron 开发模式启动：知识服务、告警服务、模型配置和专家 Skills 均成功加载。
- 浏览器 UI 验证：知识库页和智能告警页均可进入，核心资产、检索、溯源、规则与事件区域正常渲染。
- `npm run build`：TypeScript、Vite 和 electron-builder 全部成功。
- 打包应用 `--smoke-test`：Electron、`better-sqlite3`、模型配置加载与主进程启动全部通过。
- 仓库密钥扫描：未发现 API 密钥。
- Windows 安装包：`release\驭马智能体-3.3.1-win-x64.exe`。

完整测试套件在重建 Node 原生依赖后结果为：137 个测试文件通过、5 个失败；920 个测试通过、9 个失败、8 个跳过。剩余失败属于改造前已有问题：

- 2 个安装包品牌名称断言与当前安装资源不一致。
- 1 个 UNC 路径测试超时。
- 6 个 Windows Memory 路径或符号链接测试失败。

## 使用闭环

1. 在设置中进入“企业知识库”，选择内置演示知识库或创建新知识库。
2. 上传文档后，系统保存原始资产、解析文本、分块并生成 embedding。
3. 在检索区输入问题，结果会展示文档、版本、来源、块 ID、行号和哈希。
4. Agent 执行任务时可调用 `enterprise_knowledge_search`，并按注入规则引用来源。
5. 在“智能告警”中模拟高优支付告警，规则命中后会自动创建诊断 Agent 会话。
6. 原有定时任务能力可以定期调用周报、巡检和数据完整性检查 Skills。

## 已知边界与后续扩展

- 当前 embedding 是无需外部服务的本地确定性向量，适合演示与中小规模知识库。生产大规模部署建议将 `KnowledgeService.search` 和索引存储替换为企业向量数据库及专用 embedding 模型。
- PDF 当前支持文本型 PDF；扫描件需要新增 OCR 服务。
- 权限当前是文档关联的 `admin/member/viewer` 角色过滤；生产多租户需要接入真实用户身份、组织和 RBAC。
- 告警当前通过 Electron IPC 或系统内部服务进入；生产环境可在 `AlertWorkflowService.ingest` 前接入监控 Webhook、消息队列或 MCP。
- 音频、视频和监控流资产尚未实现解析；可沿用 `KnowledgeImportInput` 扩展转写、抽帧和时序摘要处理器。
- 报告模板上传和结构化报告导出尚未单独实现；现有 Skills、知识检索和定时任务链路已为该能力提供基础。
- 浏览器直接访问 Vite 开发地址时没有 Electron preload，因此无法调用 IPC；完整能力应在 Electron 客户端中使用。

## 后续 AI 接手建议

- 修改企业能力时，优先保持 `KnowledgeService`、`AlertWorkflowService`、Runtime Extension、IPC、Preload 和 Renderer 的现有边界。
- 新增文档解析器时，在 `extractText` 中按扩展名接入，并补充解析和溯源测试。
- 接入外部向量库时，保留 `KnowledgeSearchResult.citation` 契约，避免破坏精确溯源 UI 和 Agent 引用。
- 接入真实告警源时，统一调用 `AlertWorkflowService.ingest`，不要绕开规则匹配和事件状态记录。
- 模型密钥只能写入 Electron 加密配置或环境变量，不应提交到仓库或文档。
