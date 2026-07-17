# Apache-2.0 与第三方参考说明

本功能研究了 Grok Build 固定版本中目标跟踪、计划、验收、停滞策略、压缩和恢复的机制。实现代码按阿拉丁既有 TypeScript、SQLite、Electron 和 Pi Agent 架构重新编写，没有复制 Rust 模块、模板原文、TUI、品牌资产、认证、计费、上传、遥测或自动更新实现。

参考项目许可证为 Apache License 2.0。固定版本和上游信息记录在 `THIRD-PARTY-NOTICES.md`，便于审计。阿拉丁自身许可证仍以仓库根目录 `LICENSE` 为准。

法律 NOTICE 中出现参考项目名称是许可证审计信息，不得用于产品界面、营销文案或客户功能命名。

构建时会把阿拉丁 `LICENSE` 与 `THIRD-PARTY-NOTICES.md` 放入 Windows 解压目录的 `resources`，并把两份文本放在客户 ZIP 根目录，用户无需解包 ASAR 即可查看。产品身份审计明确排除这两类法定许可文件，但会检查源码、当前 `dist`/`dist-electron` 和实际 `app.asar`，防止参考项目名称或模型标识进入客户可运行产品。

本实现是独立的 TypeScript/Electron 适配：参考的是目标状态、证据门槛、独立验收、停滞恢复等思想；会话接线、SQLite 表、IPC、UI 和测试均按阿拉丁现有架构编写。第三方 Skills 如自行带有上游来源和许可证，仍由各 Skill 自身目录负责，不等同于阿拉丁产品来源。
