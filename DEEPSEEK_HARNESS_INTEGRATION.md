# open-cowork × DeepSeek-Harness 单引擎交付说明

## 1. 交付结论

本分支只替换 open-cowork 的主会话执行引擎，不改写产品控制面。普通任务、代码任务、CAD 任务、目标工作轮次及其修复重试全部统一进入官方 DeepSeek-Harness `headless` profile；原来的启停开关、任务分流器和 `pi` 会话回退已经删除。

open-cowork 继续负责桌面界面、会话与运行记录、长期目标、记忆、Skills、MCP、知识库、远程入口、用户权限和许可证。DeepSeek-Harness 只负责实际智能体执行。

交付包含两个入口：

- C/S：原有 open-cowork Electron 桌面端，主会话由 Harness Headless 执行。
- B/S：设置页按需启动官方 `dsh web`，与桌面端共用同一套 Harness 运行时和 `DSH_HOME`。

## 2. 最小改造边界

```text
用户 / 远程渠道
        │
        ▼
open-cowork SessionManager
  ├─ 会话、目标、记忆、Skills、权限、许可证（保持原职责）
  └─ 唯一主执行引擎：HarnessAgentEngine
                  │
                  ▼
        官方 dsh --profile headless

设置页 ──启动/停止──> 官方 dsh web（仅 127.0.0.1）
                         │
                         └─ 共用 DSH_HOME
```

明确没有引入：ACP、JSON-RPC、自定义 Web 前端、局域网监听、远程匿名访问、第二套用户系统或无关架构重构。

## 3. 运行和配置

打开“设置 → DeepSeek-Harness”：

1. 开发环境可填写官方源码仓库目录；客户安装版留空时自动使用安装包内置运行时。
2. 指定 `DSH_HOME`，或使用 Windows 用户目录下默认的 `.dsh`。
3. 在“一键初始化模型”中填写兼容接口地址、默认模型、模型清单和 API Key。
4. 确认仓库入口、依赖、`settings.yaml` 和隔离凭据四项体检全部通过。
5. 选择权限映射和单任务超时，保存配置。
6. 桌面端可以直接创建会话；需要 B/S 时，在同页点击“启动 Web 端”和“浏览器打开”。

默认模型清单：

- `kimi-k2.6`
- `deepseek-v4-pro`
- `deepseek-v4-flash`
- `glm-5.2`

## 4. C/S 与 B/S 生命周期

桌面端不复制或改造官方 Web。点击“启动 Web 端”后，主进程执行官方 `dsh web --host 127.0.0.1 --port 0`，由操作系统选择空闲端口；服务打印地址后，主进程还会实际请求首页并验证 HTML，成功后才把状态标记为“运行中”。

安全和稳定约束：

- 只接受 `http://127.0.0.1:<port>/`，不会打开子进程宣告的非回环地址。
- 重复点击启动复用同一进程，不会产生多个 Web 实例。
- 启动过程中可以停止。
- Harness 配置变更时自动停止旧 Web 进程，避免继续使用旧 `DSH_HOME`。
- 关闭桌面应用时先发送终止信号，超时后强制停止，防止遗留后台进程。
- Web 启动失败、意外退出和超时都返回脱敏诊断。

## 5. 凭据与权限边界

- 模型密钥只写入 `DSH_HOME/.credentials.yaml`。
- `settings.yaml` 不包含密钥。
- Harness 子进程使用环境变量白名单，不继承父进程中的 API Key、token、secret 或 password。
- 健康检查只返回凭据文件是否存在，不读取或返回密钥内容。
- 打包脚本拒绝复制 `.credentials.yaml`、`.env` 和 `settings.yaml`。
- `open-cowork-runtime.json` 固定记录 `credentialsIncluded: false`。
- 进程诊断进入 UI 前会脱敏常见 API Key、Bearer token 和密码格式。
- “继承主应用”把 `guided` 映射为 `workspace-write`，把 `full_access` 映射为 `danger-full-access`；也可以在 Harness 设置中固定覆盖值。

## 6. 记忆结合

Harness 执行前只读取受治理的 `agent-profile` 和 `memory` 扩展，把最近会话历史、长期记忆和来源引用构造成安全上下文。企业知识库等依赖 open-cowork 专用工具的扩展不会伪装成 Harness 原生工具。

执行后：

- 最终答案回写 open-cowork 会话数据库。
- 召回的 memory citation 随助手消息保存。
- 原有会话结束、摘要、chunk、目标证据和记忆沉淀流程继续工作。
- 最近历史最多取 16 条消息和 32,000 字符；进程输出最多保留 1,000,000 字符，避免无界增长。

## 7. 版本门禁

交付运行时继续固定为 `@deepseek-ai/dsh@0.1.0-rc.7`。

`0.1.1-rc.2` 已在独立目录按客户打包相同方式执行标准 npm 安装门禁。该安装持续超过 10 分钟、私有内存增长到约 3.3 GB，目标目录仍未生成文件，因此在进入四模型和运行时矩阵前就被拒绝。产品没有为了追新版本绕过标准安装流程。

任何后续升级都必须依次通过：

1. 标准无脚本生产依赖安装。
2. 四个指定模型真实精确响应。
3. Headless 实际工具调用。
4. 持久会话 Zstd 日志创建和恢复。
5. 官方 Web 连续两次冷启动。
6. open-cowork 记忆注入、引用保存和任务后沉淀。
7. 全仓回归、类型检查、Lint、密钥扫描和客户安装包烟雾测试。

任意一步失败即保持当前固定版本。

## 8. 本次验收结果

截至 2026-08-24，本分支已得到以下结果：

- TypeScript 类型检查通过。
- 全仓 Vitest：236 个测试文件通过、1 个按设计跳过；1,378 个用例通过、10 个按设计跳过。
- 单引擎边界、配置迁移、权限映射、环境隔离、诊断脱敏、Web 生命周期和运行时打包专项通过。
- 官方 rc.7 真实验收 6/6 通过：配置/密钥边界、模型目录、四模型精确响应、Headless 工具任务、持久会话日志、Web 双冷启动及恢复。
- open-cowork 真实记忆桥通过：Harness 召回指定记忆，助手消息保存引用，后续沉淀写入 MemoryService。
- 新增 Web 生命周期代码对官方 rc.7 做了真实启动、首页健康检查、停止和端口关闭验证。
- Windows 客户构建通过：打包前检查 9/9，解包应用烟雾测试通过，`better-sqlite3` 原生模块正常，应用身份审计通过 54 个文件。
- 最终客户包为 `release/阿拉丁智能系统-3.3.1-win-x64-20260823-1726-客户受控安装包.zip`，大小 237,562,806 字节，SHA-256 为 `5C67848B240070B270A113ED429AFF8B4C39CB8E7EF01907F0DF6D90E03597E8`。
- 客户包结构预检通过：8 个条目，无许可证管理员私钥、无管理员启动器、无 Node 可执行文件；内置 Harness 固定为 rc.7，`credentialsIncluded` 为 `false`，凭据、`.env` 和 `settings.yaml` 命中数为 0。
- 已直接启动最终 `release/win-unpacked` 应用做可视化验收：主界面和 DeepSeek-Harness 设置页正常渲染，无黑屏；页面明确显示单引擎模式和官方 Web（B/S），旧“可选执行引擎”文案、启用开关和路由开关均不存在。

## 9. 客户交付边界

可以交付：

- `release/` 下本次生成的“客户受控安装包.zip”。
- 安装说明、离线授权材料和本说明。

禁止交付：

- 许可证管理员私钥目录。
- `runtime/dsh-home/.credentials.yaml`。
- 开发环境 `.env`、日志、缓存和源码工作树。
- 任何测试 API Key 明文。

客户首次使用时自行在设置页初始化 `DSH_HOME`。源码可以推送 GitHub；安装包和密钥不进入 Git 仓库。

## 10. 已知边界

- rc.7 仍是候选发布版本，必须保持固定版本和回归门禁。
- 一条 open-cowork 消息对应一次新的 Harness Headless 执行；上下文由受控历史和记忆重建，不复用 Harness 内部会话。
- open-cowork 当前展示稳定的执行开始、完成和失败轨迹，最终文本一次性回传；没有把 Harness 内部每个 reasoning/tool 事件映射成自定义流式卡片。
- 官方 Web 没有远程认证层，因此本交付有意只允许本机回环访问。
- 凭据文件依赖 Windows 用户目录权限，尚未二次接入 Credential Manager/DPAPI。
- 完整 Bash/符号链接平台矩阵仍需要在具备 WSL2 或 Linux 权限的交付机补跑；Windows 客户主路径使用 PowerShell 工具已经真实通过。

## 11. 故障排查

- 体检提示“运行依赖不完整”：开发环境重新安装官方仓库依赖；客户版确认 `resources/deepseek-harness/node_modules/@deepseek-ai/dsh/lib/bin.js` 存在。
- 体检提示缺少设置或凭据：使用“一键初始化模型”，不要把 Key 填进源码或提交到 Git。
- 模型返回 401/403：重新初始化有效 API Key，并检查接口地址和模型权限。
- 会话无法开始：先修复 Harness 四项体检；旧 API 配置不再作为主会话回退。
- Web 无法启动：先确认体检通过，再查看设置页脱敏诊断；服务只能绑定 `127.0.0.1`。
- 任务超时：调整单任务超时，并检查网络与模型响应；不要通过恢复旧引擎回退来掩盖故障。
