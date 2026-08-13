# 本地报送资料约定

## 结构化 CSV

脚本读取目录内所有 CSV。每个 CSV 必须包含以下表头：

```text
unit,report_time,event_time,area,status,item,impact,action,request,source
```

所有字段可以是中文内容；空字段会在输出中显示“未报”。同一“区域+事件时间+事项”有多个不同 `status` 时，脚本会标为冲突待核。

## 自由文本附件

`.txt`、`.md`、`.json` 会列入附件索引，必须由 Skill 逐件阅读后才可写入正式文书。不要因为文件在目录中就假定内容已经核实。

## 演示提问

```text
@早交班晚汇报固定文书
请遍历 assets/demo_input，先运行 compile_handover.py，预计单位为值班席位A 值班席位B 值班席位C 后勤保障席位 医疗保障席位。再根据底稿和自由文本附件生成早交班，保留未报、冲突和资料不足项。
```

## 期望结果

- 结构化事项可追溯到 CSV 的 `source` 字段。
- 同一事项两种状态并列写为“冲突待核”。
- 未报单位出现在第八部分，不可隐去。
- 医疗、物资等只有明确台账时才能判断可用量。

## 批量演示

```powershell
python scripts/generate_report_batch.py bulk_handover --units 12 --records-per-unit 12
python scripts/compile_handover.py bulk_handover --expected-units 演练席位01 演练席位02 演练席位03 --output handover_fact_sheet.md
```
