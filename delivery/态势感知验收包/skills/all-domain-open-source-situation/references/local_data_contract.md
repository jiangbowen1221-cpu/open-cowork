# 本地资料约定与演示说明

## 资料夹使用方式

将用户资料放在一个工作目录中，运行 `scripts/compile_local_situation.py` 生成索引，再让 Skill 读取索引和关键原件。

支持 `.txt`、`.md`、`.csv`、`.json`。建议每一份资料至少含：资料名称、来源单位、报送/采集时间、区域、事实内容、数据状态（实测/估算/演练）。

## 示例资料说明

`assets/demo_input/` 是虚构演练资料，不是实时情报。它刻意包含：天气风险、道路通行、医疗队待命、物资缺口和两条互相补充的报送。Skill 必须把它们写成“本地演练资料”，不能混同 API 实况。

## 示例提问

```text
@全域公开态势与民生应急评估
请遍历 assets/demo_input，先运行 compile_local_situation.py 建立索引，再结合可用天气 API，生成江城南区未来72小时民生应急评估。明确区分演练资料、API事实、判断和待调数据；不要把医院点位或待命人员写成保障充足。
```

## 批量演示

先生成 120 份虚构资料，再索引：

```powershell
python scripts/generate_demo_batch.py bulk_region --count 120
python scripts/compile_local_situation.py bulk_region --output regional_situation_fact_sheet.md
```

## 期望交付特征

- 来源登记含每个本地文件名和 API 调用。
- 资源表同时列已知、未知和待调数据。
- 有重复或矛盾信息时保留并要求复核。
