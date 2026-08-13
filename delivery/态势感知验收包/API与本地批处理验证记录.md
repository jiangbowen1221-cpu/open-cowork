# API 与本地批处理验证记录

验证日期：2026-07-22（Asia/Shanghai）

## 已在桌面软件中走通的 MCP

| 配置 | 结果 |
|---|---|
| 名称 `OpenMeteo_Weather` | 已保存并显示“已连接” |
| 类型 `HTTP（Streamable）` | 已连接 |
| URL `https://open-meteo.caseyjhand.com/mcp` | 已发现 11 个工具 |
| 实际调用 | `openmeteo_geocode`、`openmeteo_get_forecast` 成功；右侧显示 2 次调用 |

2026-07-22 又在当前工程启动的 `阿拉丁智能系统 3.3.1` 中复核：`GUI_Operate` 17 工具、`Web_Search` 2 工具、`OpenMeteo_Weather` 11 工具均显示“已连接”，合计 30 个可用工具。设置→技能页面也实际显示“技能存储目录 / 打开目录 / 刷新技能列表 / SOP 生成技能”，可承载完整文件夹安装路线。

## 本次公开 API 预检

以下是脚本实测，不是资料页声明。完整机器记录在 `verification/all_domain_api_preflight_retry.json` 与 `verification/unexpected_context_source_check_retry.json`。

| API | 用途 | 结果 |
|---|---|---|
| Open-Meteo forecast | 天气/风/降水背景 | HTTP 200；本机 Python TLS 超时后由 Windows `curl` 只读回退成功 |
| USGS all_hour GeoJSON | 近一小时公开地震 | HTTP 200，JSON 字段有效 |
| NASA EONET | 开放自然事件线索 | HTTP 200，返回事件列表 |
| OpenSky 区域接口 | 公开航空聚合态势 | HTTP 200，返回 `time` 与 `states`；只可作聚合使用 |
| CelesTrak stations | 公开空间目录背景 | HTTP 200，返回 JSON 列表；仅目录级背景 |
| Overpass 医院接口 | 公共设施目录 | 本次 5 秒预检超时，不能列为默认演示源 |
| GDELT DOC API | 公开新闻线索 | 本次 5 秒预检超时，不能列为默认演示源 |

## 本地批处理实测

| Skill | 演示资料量 | 脚本实测输出 | 发现的演示问题 |
|---|---:|---|---|
| 全域公开态势 | 6 个文件 | `regional_situation_fact_sheet.md` | 医疗车辆/药品/床位未报，不能下“保障充足”结论 |
| 突发情况处置 | 6 个文件 | `incident_evidence_index.md` | 一条目击为单源待核；另一条为未知，不能判断目标属性 |
| 早交班晚汇报 | 7 条 CSV 报送 + 3 个附件 | `handover_fact_sheet.md` | 南湖路状态冲突；值班席位C未报 |

## 批量遍历压力演示

三个离线生成器及其解析脚本也已实跑：

| Skill | 生成量 | 再次遍历结果 |
|---|---:|---|
| 全域公开态势 | 120 份 JSON | `bulk_region_fact_sheet.md` 索引 120 个文件 |
| 突发情况处置 | 80 份 TXT | `bulk_incident_evidence_index.md` 索引 80 个证据文件 |
| 早交班晚汇报 | 12 个 CSV、144 条记录 | `bulk_handover_fact_sheet.md` 汇总 144 条结构化报送 |

这些都是脚本现场生成的虚构资料，用于演示批量遍历能力；真实业务目录应沿用相同字段约定，但只能使用受权数据。

## 使用边界

- API 预检通过仅代表该时刻网络可达，不代表长期服务等级、数据完整性或业务授权。
- OpenSky、GDELT、Overpass 等公开源可能限流；失败必须作为报告的来源异常记录。
- AIS、内部库存、人员、车辆、床位和装备状态尚未拥有零配置公开接口。需要真实演示时，可先按本地样例的数据合同接一个单位内部模拟 API，再替换为真实受权 API。
