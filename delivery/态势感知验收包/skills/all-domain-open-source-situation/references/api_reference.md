# 公开数据端点与使用边界

## 已在阿拉丁智能系统中实际走通

### Open-Meteo MCP

- 连接器名称：`OpenMeteo_Weather`
- 类型：`HTTP（Streamable）`
- URL：`https://open-meteo.caseyjhand.com/mcp`
- 不需要 API Key。
- 实测可发现 11 个工具，并成功调用 `openmeteo_geocode` 与 `openmeteo_get_forecast`。

常用工具：

- `openmeteo_geocode`：地名解析。
- `openmeteo_get_forecast`：天气预报。
- `openmeteo_get_flood`：河流流量/洪涝背景。
- `openmeteo_get_marine`：海况。
- `openmeteo_get_air_quality`：空气质量。
- `openmeteo_get_ensemble`：集合预报与不确定性。

### WebFetch 可直接读取的无密钥端点

以下 URL 可直接复制给 `Web_Search` 的 `WebFetch`。经纬度和包围框应按用户区域替换。

#### 地震

- 最近一小时：`https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_hour.geojson`
- 最近一天：`https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson`

#### 民航公开聚合态势

- 台湾周边示例：`https://opensky-network.org/api/states/all?lamin=20&lomin=117&lamax=30&lomax=125`

只返回聚合数量和数据时间。默认不得展示单架航空器标识、精确坐标、速度和轨迹。匿名访问存在频率限制，结果只能表示 OpenSky 当时收到的公开信号，不等于全部飞行活动。

#### 公开事件

- NASA EONET 当前开放事件：`https://eonet.gsfc.nasa.gov/api/v3/events?status=open&limit=20`
- GDELT 东海新闻线索：`https://api.gdeltproject.org/api/v2/doc/doc?query=%22East%20China%20Sea%22&mode=ArtList&maxrecords=3&format=json&sort=DateDesc`

GDELT 可能返回 429；请求之间至少间隔 5 秒。媒体线索必须二次核实。

2026-07-22 的预检中，GDELT 与 Overpass 在本机网络的 5 秒窗口内超时；因此它们只能作为“预检成功后才启用”的可选来源，不能作为默认演示链路或唯一依据。

#### 医疗公共设施

- 武汉中心 5 公里医院示例：`https://overpass-api.de/api/interpreter?data=%5Bout%3Ajson%5D%5Btimeout%3A10%5D%3Bnwr%5B%22amenity%22%3D%22hospital%22%5D%28around%3A5000%2C30.5928%2C114.3055%29%3Bout%20center%205%3B`

Overpass 是共享公共服务，应串行、低频调用。地图收录数量不代表床位、药品、人员或当前接诊能力。

#### 空间环境目录

- CelesTrak 空间站组目录：`https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=json`

只用于公开目录级背景，不用于精确跟踪、规避或对抗性分析。

## 可用但不是“复制即用”的源

- 船舶 AIS：AISHub 需要共享 AIS 数据并获得用户名；商业源通常需要合同或令牌。
- NASA FIRMS 火点：需要 MAP_KEY。
- Global Fishing Watch：API 需要令牌。
- 高德地图交通/路径：需要开发者 Key。
- ReliefWeb API：`appname` 需要预先批准。
- Copernicus 数据：需要账号和 OAuth2 配置。

这些源不要写成“已经接通”。只有取得账号/授权并实测后，才能加入正式报告链路。

## 调用纪律

1. 对大体量 JSON 先要求聚合字段，不要把全部原始记录塞入对话。
2. 对每个来源记录：URL、查询范围、调用时间、HTTP 状态、数据自带时间戳。
3. 请求失败时换源或缩小范围，但保留失败记录。
4. 不把单一公开源描述为“全域、全量、权威实时”。
