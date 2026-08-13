/**
 * Public Situation MCP - standalone, no npm install required.
 * Run with: node public-situation-mcp.mjs
 */
import readline from 'node:readline';

const tools = [
  { name: 'get_weather_marine', description: '查询指定经纬度的当前天气、风、降水和海浪信息。公开环境数据，不用于安全关键决策。', inputSchema: { type: 'object', properties: { latitude: { type: 'number' }, longitude: { type: 'number' } }, required: ['latitude', 'longitude'] } },
  { name: 'get_recent_earthquakes', description: '查询 USGS 发布的全球近期地震目录。', inputSchema: { type: 'object', properties: { min_magnitude: { type: 'number', default: 4.5 }, hours: { type: 'integer', default: 24 } } } },
  { name: 'get_natural_hazards', description: '查询 NASA EONET 汇集的公开自然灾害事件。', inputSchema: { type: 'object', properties: { category: { type: 'string' }, days: { type: 'integer', default: 14 } } } },
  { name: 'search_public_event_news', description: '通过 GDELT 查询公开新闻线索；新闻线索不等于已证实事实。', inputSchema: { type: 'object', properties: { keyword: { type: 'string' }, max_records: { type: 'integer', default: 15 } }, required: ['keyword'] } },
  { name: 'get_air_traffic_summary', description: '查询 OpenSky 公开民航数据的区域汇总；不返回单架位置或识别信息。', inputSchema: { type: 'object', properties: { min_latitude: { type: 'number' }, max_latitude: { type: 'number' }, min_longitude: { type: 'number' }, max_longitude: { type: 'number' } }, required: ['min_latitude', 'max_latitude', 'min_longitude', 'max_longitude'] } },
];

const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
const result = (id, value) => send({ jsonrpc: '2.0', id, result: value });
const toolText = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] });
async function getJson(url) {
  const response = await fetch(url, { headers: { 'User-Agent': 'Public-Situation-MCP/1.0 (civil-situation-demo)' } });
  if (!response.ok) throw new Error(`数据源请求失败：HTTP ${response.status}`);
  return response.json();
}
const number = (value, label, min, max) => {
  if (typeof value !== 'number' || value < min || value > max) throw new Error(`${label} 必须在 ${min} 到 ${max} 之间`);
  return value;
};

async function callTool(name, args = {}) {
  if (name === 'get_weather_marine') {
    const latitude = number(args.latitude, 'latitude', -90, 90); const longitude = number(args.longitude, 'longitude', -180, 180);
    const q = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude), current: 'temperature_2m,precipitation,wind_speed_10m,wind_direction_10m,weather_code', timezone: 'auto' });
    const m = new URLSearchParams({ latitude: String(latitude), longitude: String(longitude), current: 'wave_height,wave_direction,wave_period', timezone: 'auto' });
    const [weather, marine] = await Promise.all([getJson(`https://api.open-meteo.com/v1/forecast?${q}`), getJson(`https://marine-api.open-meteo.com/v1/marine?${m}`)]);
    return { source: ['Open-Meteo weather', 'Open-Meteo marine'], coordinates: { latitude, longitude }, weather: weather.current, marine: marine.current, note: '公开环境数据；请以主管部门正式预警为准。' };
  }
  if (name === 'get_recent_earthquakes') {
    const min_magnitude = args.min_magnitude ?? 4.5; const hours = args.hours ?? 24; number(min_magnitude, 'min_magnitude', 0, 10); number(hours, 'hours', 1, 720);
    const q = new URLSearchParams({ format: 'geojson', starttime: new Date(Date.now() - hours * 3600_000).toISOString(), minmagnitude: String(min_magnitude), orderby: 'time' });
    const data = await getJson(`https://earthquake.usgs.gov/fdsnws/event/1/query?${q}`);
    return { source: 'USGS Earthquake Hazards Program', query: { min_magnitude, hours }, count: data.metadata.count, events: data.features.slice(0, 30).map((f) => ({ time_utc: new Date(f.properties.time).toISOString(), magnitude: f.properties.mag, place: f.properties.place, coordinates: { longitude: f.geometry.coordinates[0], latitude: f.geometry.coordinates[1], depth_km: f.geometry.coordinates[2] }, detail: f.properties.url })) };
  }
  if (name === 'get_natural_hazards') {
    const days = args.days ?? 14; number(days, 'days', 1, 365); const q = new URLSearchParams({ status: 'open', days: String(days), limit: '100', ...(args.category ? { category: args.category } : {}) });
    const data = await getJson(`https://eonet.gsfc.nasa.gov/api/v3/events?${q}`);
    return { source: 'NASA EONET', query: { category: args.category || 'all', days }, count: data.events.length, events: data.events.map((e) => ({ title: e.title, categories: e.categories.map((c) => c.title), updated: e.geometry.at(-1)?.date, coordinates: e.geometry.at(-1)?.coordinates, source_links: e.sources.map((s) => s.url).slice(0, 3) })) };
  }
  if (name === 'search_public_event_news') {
    if (typeof args.keyword !== 'string' || args.keyword.trim().length < 2) throw new Error('keyword 至少输入两个字符'); const max_records = Math.min(Math.max(args.max_records ?? 15, 1), 50);
    const q = new URLSearchParams({ query: args.keyword, mode: 'artlist', format: 'json', maxrecords: String(max_records), sort: 'hybridrel' }); const data = await getJson(`https://api.gdeltproject.org/api/v2/doc/doc?${q}`);
    return { source: 'GDELT 2.1 public news index', keyword: args.keyword, count: (data.articles || []).length, articles: (data.articles || []).map((a) => ({ title: a.title, time_utc: a.seendate, source: a.domain, url: a.url, language: a.language, tone: a.tone })), note: '新闻线索不等于事实结论；分析时应交叉核验。' };
  }
  if (name === 'get_air_traffic_summary') {
    const min_latitude = number(args.min_latitude, 'min_latitude', -90, 90), max_latitude = number(args.max_latitude, 'max_latitude', -90, 90), min_longitude = number(args.min_longitude, 'min_longitude', -180, 180), max_longitude = number(args.max_longitude, 'max_longitude', -180, 180);
    if (min_latitude >= max_latitude || min_longitude >= max_longitude) throw new Error('最小经纬度必须小于最大经纬度'); const q = new URLSearchParams({ lamin: min_latitude, lomin: min_longitude, lamax: max_latitude, lomax: max_longitude }); const data = await getJson(`https://opensky-network.org/api/states/all?${q}`); const states = (data.states || []).filter((s) => s[8] !== true); const avg = (items) => items.length ? Math.round(items.reduce((a, b) => a + b, 0) / items.length * 10) / 10 : null;
    return { source: 'OpenSky Network public API', query_bbox: { min_latitude, max_latitude, min_longitude, max_longitude }, observation_time_utc: data.time ? new Date(data.time * 1000).toISOString() : null, airborne_aircraft_count: states.length, average_barometric_altitude_m: avg(states.map((s) => s[7]).filter(Number.isFinite)), average_ground_speed_mps: avg(states.map((s) => s[9]).filter(Number.isFinite)), limitations: '仅为公开民航数据演示；可能不完整、延迟或受服务限流影响；不应用于安全关键或行动决策。' };
  }
  throw new Error(`未知工具：${name}`);
}

const input = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
input.on('line', async (line) => {
  let request; try { request = JSON.parse(line); } catch { return; }
  if (request.id === undefined || request.id === null) return;
  try {
    if (request.method === 'initialize') result(request.id, { protocolVersion: request.params?.protocolVersion || '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'public-situation', version: '1.0.0' } });
    else if (request.method === 'tools/list') result(request.id, { tools });
    else if (request.method === 'tools/call') result(request.id, toolText(await callTool(request.params?.name, request.params?.arguments)));
    else result(request.id, {});
  } catch (error) { result(request.id, { content: [{ type: 'text', text: `错误：${error.message}` }], isError: true }); }
});
