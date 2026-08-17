# open-cowork × DeepSeek-Harness 融合交付说明

## 1. 交付结论

本分支把官方 DeepSeek-Harness 作为 open-cowork 的可选执行引擎接入，保留 open-cowork 现有的会话、目标、记忆、技能、远程入口、权限和许可证体系。第一阶段采用官方 `headless` profile 的一次性执行模式，优先保证 Windows 客户端的稳定性和可交付性。

当前实现具备以下能力：

- 代码任务或全部任务可动态路由到 DeepSeek-Harness；未启用时继续使用原 `pi` 引擎。
- 官方源码仓库和固定版本 npm 运行时均可执行。
- 客户安装包内置 `@deepseek-ai/dsh@0.1.0-rc.7` 运行时，不依赖客户另行安装源码仓库。
- Harness 继承 open-cowork 的工作目录和权限模式。
- Harness 运行前可读取受治理的 agent profile 和记忆；运行后结果回到 open-cowork 会话并进入记忆沉淀流程。
- 记忆引用随助手消息保存，可追溯到具体 memory asset。
- 用户可以在设置页一键初始化 `DSH_HOME`、模型列表和隔离凭据。
- API Key 不写入 open-cowork 配置、不打进安装包、不返回到健康检查响应。
- 客户包继续使用原有离线机器码许可证；现有许可证公私钥对保持不变。

## 2. 运行链路

```mermaid
flowchart LR
  U["用户或远程渠道"] --> S["open-cowork SessionManager"]
  S --> C["任务分类与引擎路由"]
  C -->|"Harness 未启用或非目标任务"| P["原 pi 引擎"]
  C -->|"代码或全部任务"| H["HarnessAgentEngine"]
  M["受治理记忆与 Agent Profile"] --> H
  A["open-cowork 权限模式"] --> H
  H --> D["官方 DSH headless profile"]
  D --> L["隔离 DSH_HOME 与模型凭据"]
  D --> R["最终答案"]
  R --> S
  S --> DB["会话、引用、目标和记忆沉淀"]
```

关键边界：DeepSeek-Harness 负责执行，open-cowork 仍是产品控制面和数据归属方。

## 3. 设置和使用

打开“设置 → DeepSeek-Harness”：

1. “仓库目录”可以留空。客户安装版会自动使用安装包内置运行时；开发版可填写官方源码仓库或 npm 运行时目录。
2. “DSH_HOME”可以留空，默认使用当前 Windows 用户目录下的 `.dsh`；也可以指定单独目录。
3. 在“一键初始化模型”填写 OpenAI 兼容服务地址、默认模型、可用模型和 API Key。
4. 点击“初始化或更新隔离运行目录”。体检应显示仓库入口、依赖、设置和凭据全部通过。
5. 选择任务路由：
   - `仅代码开发任务`：推荐，其他任务继续使用原引擎。
   - `全部任务`：通用、代码和 CAD 任务均交给 Harness。
6. 选择权限映射并启用 DeepSeek-Harness，保存配置。

默认模型清单：

- `kimi-k2.6`（当前真实融合验收模型）
- `deepseek-v4-pro`
- `deepseek-v4-flash`
- `glm-5.2`

## 4. 安全与权限设计

### 4.1 凭据边界

- 模型凭据只保存在 `DSH_HOME/.credentials.yaml`。
- 主进程启动 Harness 子进程时使用环境变量白名单，不继承父进程里的 API Key、token、secret 或 password。
- 健康检查只返回“凭据文件存在/不存在”，不读取或返回密钥值。
- 构建脚本拒绝把 `.credentials.yaml`、`.env` 或 `settings.yaml` 复制到安装包运行时。
- 打包产物中的 `open-cowork-runtime.json` 明确记录 `credentialsIncluded: false`。
- 进程错误和 stderr 在进入 UI 前会脱敏常见 API Key、Bearer token 和密码格式。

### 4.2 权限映射

| open-cowork | Harness | 含义 |
|---|---|---|
| 询问确认 `guided` | `workspace-write` | 仅允许工作区写入 |
| 完全访问 `full_access` | `danger-full-access` | 继承用户明确开启的完全访问 |
| 显式覆盖 | 对应覆盖值 | 由 Harness 设置页固定 |

### 4.3 记忆边界

- Harness 只调用 `agent-profile` 和 `memory` 两个安全扩展。
- 企业知识库等依赖 open-cowork 自定义工具的扩展不会被直接注入，避免模型收到当前执行器无法调用的工具指令。
- 记忆检索继续执行 workspace、identity 和 ACL 范围控制。
- 最近会话历史最多保留 16 条消息、32,000 字符；进程输出最多保留 1,000,000 字符，避免无界内存增长。

## 5. 已完成的验收

### 5.1 DeepSeek-Harness 官方基线

- 官方提交：`99f6f02fecdb7dff40c3fbc9470f5907c29f74ca`
- 固定运行时：`@deepseek-ai/dsh@0.1.0-rc.7`
- 安装、类型检查和构建通过。
- 四个给定模型均完成真实 OpenAI 兼容接口调用。
- Web UI 真实任务通过，最终标记为 `DSH_UI_OK:@deepseek-ai/dsh-root`。
- Headless 真实任务通过，最终标记为 `DSH_HEADLESS_OK:@deepseek-ai/dsh-root`。
- Web 冷启动两次、会话持久化和 Zstd 日志恢复通过。
- 可重复验收套件 6/6 通过，报告位于上级工作区 `artifacts/acceptance/dsh-acceptance-latest.json`。

官方上游全量测试在 Windows 的结果为 755 个文件通过、17 个文件失败、4 个文件跳过；12,663 个用例通过、36 个失败、58 个跳过。失败中 32 个是 Windows 未启用符号链接权限导致的 `EPERM`，另外 4 个计时用例串行复跑通过。Bash 快照执行器在本机没有 WSL/Bash 的条件下按上游设计不可用。这些不是本融合分支引入的回归。

### 5.2 open-cowork 融合回归

- 类型检查通过。
- 新增/变更文件 ESLint 零错误、零警告。
- `git diff --check` 通过。
- 全仓回归：235 个测试文件通过、1 个按设计跳过；1,375 个用例通过、9 个按设计跳过。
- Harness/记忆/打包专项：配置规范化、权限映射、环境变量隔离、路由、记忆注入、诊断脱敏、客户运行时复制和构建前检查全部通过。
- 真实 `kimi-k2.6` 融合测试通过：模型从 open-cowork 记忆资产召回指定短语，助手消息保存正确引用，结束后会话摘要和 chunk 被实际写入 MemoryService。
- 官方源码模式、固定 npm 运行时模式和全新客户 `DSH_HOME` 模式均完成真实模型测试。

## 6. 客户交付边界

可以交给客户：

- `release/` 下文件名以“客户受控安装包.zip”结尾的客户安装压缩包。
- 安装说明、离线授权码和本文件中的使用说明。

不得交给客户：

- `release/license-admin-keys-current/`，其中包含许可证私钥。
- 开发测试使用的 `runtime/dsh-home/.credentials.yaml`。
- 整个源码工作树或 `.build-cache`。
- 用户提供的模型 API Key 明文。

客户首次使用时在设置页自己填写 API Key。这样安装包可以安全复用，也不会把同一把测试密钥扩散给不同客户。

## 7. 已知边界

- DeepSeek-Harness 当前版本是 `0.1.0-rc.7`，属于候选发布版本；升级必须先跑本交付中的真实模型和记忆回归。
- 当前 UI 展示“正在执行/完成/失败”的稳定阶段状态，最终答案一次性返回；尚未把 Harness 内部 reasoning、tool call 和审批事件实时映射成 open-cowork 的逐步卡片。
- 当前一次 open-cowork 消息对应一个新的 Harness headless 执行。上下文由受控最近历史和记忆重建，而不是复用 Harness 内部会话。
- 当前凭据文件受 Windows 用户目录权限保护，但还没有接入 Windows Credential Manager/DPAPI 二次封装。
- 全量 Bash 执行器验收需要在具备 WSL2 或 Linux 的机器上补跑。

## 8. 后续长线规划

### 阶段 A：稳定发布与版本治理（当前版本即可交付）

- 固定 DSH npm 版本和 SHA-256 物料清单。
- 每次构建执行：运行时密钥扫描、全仓测试、真实模型记忆回归、解包 EXE 烟雾测试。
- 为客户包生成 SBOM、版本说明和回滚包。
- 建立 DSH 版本升级矩阵，只有四模型、Windows 客户包和记忆回归全部通过才允许升级。

### 阶段 B：ACP 流式会话

- 用官方 ACP transport 替换一次性 headless 子进程。
- 建立 `open-cowork session id ↔ Harness session id` 持久映射。
- 把 reasoning、tool call、tool result、usage 和错误事件转换为原生 trace step。
- 实现断线重连、会话恢复、取消确认和进程崩溃自动拉起。
- 保留当前 headless 模式作为降级通道和发布回滚开关。

### 阶段 C：统一审批与工具治理

- 把 Harness 工具调用映射到 open-cowork 权限规则和“本次允许/始终允许/拒绝”审批。
- 为文件写入、命令、浏览器、MCP 和外部网络建立细分策略。
- 将 enterprise knowledge、skills、MCP 以 Harness 可识别的正式工具协议接入，不再只注入文字提示。
- 所有跨边界调用写入审计日志：发起身份、会话、工具、参数摘要、决定和结果。

### 阶段 D：用户、租户和远程身份

- 把当前本地 admin/member/viewer ACL 扩展为持久用户和组织模型。
- 将飞书/Slack 配对身份绑定到 open-cowork principal，而不是只做 allowlist。
- 对 Harness 路由、危险权限、模型成本和知识库空间增加角色策略。
- 离线许可证绑定组织、席位、功能包和到期策略；在线模式支持撤销、设备换绑和审计。

### 阶段 E：记忆 2.0

- 为 Harness 任务单独记录执行计划、工具证据、代码变更和验收结论。
- 增加“可被哪个代理/用户/工作区读取”的显式记忆策略和冲突解释。
- 对高风险记忆引入人工确认、版本回滚和来源可信度。
- 建立长周期记忆评测集：召回率、跨工作区泄漏率、过期率、冲突率和引用完整率。
- 把当前真实短语召回测试扩展为多轮任务、跨会话复用、遗忘/恢复和权限变更回归。

### 阶段 F：结果中心和交付自动化

- 将 Harness 生成的代码、文档、安装包和测试报告统一登记为可启动、可预览、可下载的结果资产。
- 对 Web 产物自动做静态启动、浏览器可见性、交互和视觉质量门禁。
- 对桌面产物自动做安装、升级、卸载、离线授权、黑屏检测和崩溃恢复。
- 输出客户版和内部版两个严格物料清单，自动阻止私钥、API Key、调试日志和内部配置进入客户包。

## 9. 故障排查

- 体检提示“运行依赖不完整”：确认客户安装目录下 `resources/deepseek-harness/node_modules/@deepseek-ai/dsh/lib/bin.js` 存在，开发模式则重新执行 `npm run prepare:harness-runtime`。
- 体检提示缺少 settings/credentials：使用设置页“一键初始化模型”。
- 模型返回 401/403：重新填写有效 API Key，不要把 Key 写进 open-cowork API 设置作为替代。
- 任务未进入 Harness：确认已启用，并检查路由是否为“仅代码任务”；通用问题不会被代码路由接管。
- 任务超时：先把单次超时调高；再检查服务地址、网络和模型响应。错误信息会在 trace 中显示脱敏后的诊断。
- 安装包启动异常：先运行客户包内的烟雾测试记录，再检查用户目录日志；不要复制或上传 `.credentials.yaml`。
