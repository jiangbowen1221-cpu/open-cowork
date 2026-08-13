---
name: "custom-sop-skill-c293ff8d9b"
description: "读取工作文件夹内各席位报送、告警、通告、工单和模板，生成早交班或晚会商汇报。"
category: "值班管理"
---

# Purpose

读取工作文件夹内各席位报送、告警、通告、工单和模板，生成早交班或晚会商汇报。

# When to Use

Use this skill when the user asks for work related to custom-sop-skill-c293ff8d9b.

# Workflow

当用户要求早交班、晚会商、值班汇报或态势汇总时，按以下流程执行：

一、遍历当前工作文件夹内全部文件。优先读取 CSV、TXT、Markdown 和 JSON 文件；记录每份资料的名称、内容时间、报送单位和主要信息。

二、区分四类信息：
1. 已报事实：资料明确写明且有来源的事项；
2. 待核线索：出现“可能、疑似、待确认”等表述的事项；
3. 冲突或过期信息：同一事项前后说法不一致，或明确标记为旧版的资料；
4. 未报和无法判断：应报单位未报，或资源虽有名称但缺少可用量、位置、人员、车辆等关键数据。

三、生成正式汇报，固定包含：
1. 资料接收与质量清单；
2. 领导摘要；
3. 重点事项；
4. 各席位状态；
5. 资源与保障；
6. 未报、冲突、待核和过期资料清单；
7. 待决事项和下一班任务；
8. 来源索引（每项注明来自哪个文件）。

四、不得补造数字、时间、人员、资源或处置结论。资料不充分时，直接写“无法判断”，并说明缺什么、建议向哪个席位核实。

五、正式汇报必须同时生成 Word（.docx）文件，保存到当前工作文件夹。文件名使用“YYYY年MM月DD日防汛防台值班情况晚汇报.docx”。

六、Word 文件使用政务汇报文稿版式，而不是满篇表格：
1. 页首居中；
2. 标题居中；
3. 正文用连续段落，依次写“总体情况、重点处置、保障情况、存在问题、下一步建议”；
4. “待核事项、资料接收与质量情况、来源索引”放在文末附件，可使用简洁表格；
5. 文末右下角写落款和成文时间；
6. 不得虚构真实文号、真实印章、签发人或真实政府机关名称；所有文件均标注“演练样本”。

# Output Requirements

- Follow the SOP above before answering.
- Ask only for missing information that is required to complete the task.
- Keep outputs structured, auditable, and easy for a business user to review.
