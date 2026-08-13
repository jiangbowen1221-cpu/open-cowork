# 安全背景 API 参考

这些来源只能辅助回答天气、自然灾害和公开事件背景，不能用于精确识别、追踪或处置任何具体目标。

| 来源 | URL | 用法 |
|---|---|---|
| Open-Meteo | `https://api.open-meteo.com/v1/forecast?...` | 风、降水等环境背景；也可优先用已连接 MCP |
| USGS | `https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.geojson` | 排除同期显著地震扰动线索 |
| NASA EONET | `https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=5` | 开放自然事件线索 |

先执行 `scripts/check_context_sources.py`。任何失败、延迟、限流或范围不匹配都必须写入日志。API 背景不能替代属地监测、民航通告、法定报告和人工确认。
