# 公开态势演示：直接可用版

这是一个把公开 REST API 转为 MCP 工具的小桥接程序。原因很简单：阿拉丁的“MCP 连接器”接的是 **MCP 服务**，不能把任意 REST API 的 URL/API Key 直接变成工具。这个文件是独立版，不需要安装 npm 包，也不要把它放进阿拉丁的安装目录。

本目录的 `public-situation-mcp.mjs` 已经替你把 5 个真实公开数据源接好：天气海况、近期地震、自然灾害事件、公开新闻事件、区域民航数量汇总。它们均不需要 API Key。

## 先由你自己放好文件

1. 在 D 盘新建一个固定目录：`D:\AladdinManualDemo`。
2. 将整个 `public-situation-mcp` 文件夹复制进去，最终必须有这个文件：

```text
D:\AladdinManualDemo\public-situation-mcp\public-situation-mcp.mjs
```

3. 不要移动或改名；后续 MCP 配置就指向这个文件。你可以先双击或在终端执行一次 `node public-situation-mcp.mjs` 验证 Node 可运行；程序安静等待是正常的，按 Ctrl+C 结束。

## 再由你在阿拉丁里添加

1. 打开 **设置** → **MCP 连接器** → **添加自定义连接器**。
2. 名称填写：`公开态势数据`。
3. 类型选择：`本地 stdio`。
4. 命令填写：`node`。
5. 参数填写为下面这一整行：

```text
D:\AladdinManualDemo\public-situation-mcp\public-situation-mcp.mjs
```

6. 不填环境变量，不填 URL；勾选“启用此连接器”，保存。
7. 看到状态为“已连接”、工具数为 5，即连接成功。

如果状态失败，先检查两项：

1. 文件路径是否就是上面的路径；
2. 命令 `node` 是否可用。若系统提示找不到 node，把“命令”改为阿拉丁安装目录中 `resources\node\node.exe` 的完整路径，再保存重试。

不要把普通 REST URL（例如 Open-Meteo 的 URL）填到 MCP 的“URL”框；那不是 MCP 服务地址。

## 你可以直接这样问

```text
请调用“get_weather_marine（天气与海况）”，查询北纬 25、东经 123 一带当前天气和海况；用不超过 6 条的中文要点说明，并标出数据时间和来源。
```

```text
请调用“get_recent_earthquakes（近期地震）”，查过去 24 小时内震级 5.0 及以上地震；按“时间—地点—震级—深度—来源链接”列出，不要推测影响。
```

```text
请调用“get_natural_hazards（自然灾害事件）”，查近 14 天开放状态的洪水、风暴和野火事件；按区域汇总，并说明信息来自 NASA EONET。
```

```text
请调用“search_public_event_news（公开事件新闻）”，关键词是“West Pacific typhoon”；列出 10 条新闻线索，区分“公开报道”与“已证实事实”，附原文链接。
```

```text
请调用“get_air_traffic_summary（区域民航数量汇总）”，查询北纬 22 至 23、东经 113 至 115 范围的公开民航数量汇总；只说明覆盖范围、观察时间、数量和限制，不要输出单架航空器位置或识别信息。
```

## 关于船舶 AIS 与航空航迹

公开、合法、稳定的全球实时 AIS/航迹数据通常是商业授权数据，不能拿一个“免费万能 URL”就长期合法使用。可选服务例如 Datalastic、VesselFinder、Aviation Edge、OpenSky；它们需要你自己的账号/API Key，并有速率和再分发限制。

本演示先用不需要 Key 的公共环境与灾害源把“连接器—工具—提问—结果”全链路跑通。之后如果你提供已经创建的商业 API Key，我可以在同一个桥接程序中按服务商条款增加对应工具；不要把 Key 发在聊天记录或提交到仓库。
