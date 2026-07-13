---
name: 'aisheng-operational-plan-json'
description: '将作战文书、想定、情报态势、装备池和人工补充信息结构化为可校验的作战计划、作战任务、任务模板 JSON 草案。'
category: '智能决策'
---

# 西安爱生作战计划 JSON 生成

## 适用场景

当用户提到以下需求时使用本技能：

- 西安爱生、智能决策、作战计划、想定、天驭、任务规划、任务执行。
- 根据 Word/PDF/图片/文本资料生成作战计划 JSON。
- 根据装备池选择无人机、载荷、部队装备。
- 把情报态势、作战区域、目标区域、攻防目标、航线、链路结构化。
- 生成可给后端、仿真系统、AI_server 或天驭适配层使用的 JSON 草案。

## 重要边界

- 本技能生成的是“结构化草案”和“系统对接数据”，不是自动化最终决策。
- 不得编造输入中不存在的战场事实、坐标、目标、装备编号或攻击结论。
- 涉及真实任务、真实外部系统下发、真实设备控制时，必须要求人工复核。
- 第一阶段只输出 JSON，不直接向 MQTT、UDP、HTTP 或天驭系统发送数据。
- 不得把推断写成输入事实；所有推断都必须进入 `assumptions` 或 `missing_fields`，并说明依据。

## 证据优先规则

1. 用户提供了附件时，先用适合该格式的读取工具解析附件，不要把 Word、PDF 或压缩包当普通文本猜测。
2. 当前企业知识库可能含有作战文书、情报态势、装备池或接口说明时，必须先调用 `enterprise_knowledge_search`：
   - 第一次查询任务名称、场景、区域和目标等总体信息；
   - 第二次查询候选装备的型号、载荷、航程、续航和通信约束；
   - 第三次查询缺失或冲突字段，不要用常识补齐项目事实。
3. 仅使用检索结果中的正文和来源信息。把文档名、版本、来源、chunk id、行号写入 `source_summary` 或相应对象的 `extensions.evidence`。
4. 搜不到证据时保留为空或写入 `missing_fields`，不得换一种问法后把模型常识当成知识库证据。
5. 装备选择必须能够追溯到装备池中的真实记录；不能确认唯一标识时标记为待人工确认。

## 工作流

1. 识别输入资料类型：
   - 作战文书/想定：任务背景、作战目的、区域、阶段、目标、规则。
   - 情报态势：敌我态势、目标、威胁、气象、电磁、战场环境。
   - 装备池：空中/地面/海上装备、型号、载荷、机构、性能指标。
   - 人工补充：用户在对话中追加的规则、字段、协议、口径。

2. 抽取和归一化：
   - 按 `references/json-generation-rules.md` 的字段规则抽取。
   - 枚举字段必须从规则给定范围中选择。
   - 时间统一输出 ISO-like 字符串或原文时间，并保留 `source_text`。
   - 经纬度、高度、速度、半径、范围等数值必须拆出单位。
   - 不确定字段写入 `missing_fields` 或 `needs_human_review`。

3. 装备筛选：
   - 优先根据任务类型、作战区域、航程/半径、续航、载荷、通信距离匹配装备。
   - 装备必须引用装备池中存在的装备名称、编码或系统唯一标识。
   - 不能只输出“选择无人机”，要说明选择依据和未满足条件。

4. 输出 JSON 文件：
   - 使用 `schemas/aisheng-operational-output.schema.json` 作为顶层结构。
   - 至少包含 `operation_plan`、`operation_tasks`、`task_templates`、`missing_fields`、`validation_report`。
   - 如果用户只要求其中一类，也仍要保留 `missing_fields` 和 `validation_report`。
   - 必须将最终结果保存为当前工作目录根部的 `aisheng-operational-output.json`。
   - 聊天回复只给结论、证据摘要和文件路径；不得只在聊天中粘贴 JSON 而不创建文件。

5. 自检：
   - JSON 必须可解析。
   - 必填字段必须存在；未知字段可以放入 `extensions`。
   - 枚举值不得越界。
   - 推断字段必须有 `reason`。
   - 缺失字段不得被空想补齐。

## 输出格式要求

默认生成并保存 `aisheng-operational-output.json`。聊天中说明证据覆盖、缺失项、Schema 校验结果和文件路径。

顶层格式：

```json
{
  "schema_version": "aisheng-operational-json/v1",
  "source_summary": {},
  "operation_plan": {},
  "operation_tasks": [],
  "task_templates": [],
  "missing_fields": [],
  "validation_report": {}
}
```

详细规则见：

- `references/json-generation-rules.md`
- `schemas/aisheng-operational-output.schema.json`
- `examples/minimal-input.json`
- `examples/sample-output.json`
