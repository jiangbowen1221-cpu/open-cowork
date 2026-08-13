/**
 * 演练用 MCP 服务：一个进程同时提供 SSE 和 Streamable HTTP。
 * 无 npm 依赖。默认端口 18881，可用 PORT=18881 node emergency-mcp-server.mjs 修改。
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const root = path.dirname(fileURLToPath(import.meta.url));
const data = (name) => JSON.parse(fs.readFileSync(path.join(root, 'data', name), 'utf8'));
const port = Number(process.env.PORT || 18881);
const sessions = new Map();
const tools = [
  { name: 'list_emergency_events', description: '读取演练事件清单；每条均为演练样本。', inputSchema: { type: 'object', properties: { area: { type: 'string', description: '可选：按区域筛选' } } } },
  { name: 'check_resource_status', description: '读取演练资源台账；可用量缺失时必须标识无法判断。', inputSchema: { type: 'object', properties: { category: { type: 'string', description: '可选：按资源类别筛选' } } } },
  { name: 'get_reporting_rules', description: '读取演练报送规则、应报单位和数据质量约束。', inputSchema: { type: 'object', properties: {} } },
  { name: 'build_demo_brief', description: '根据演练事件和资源台账生成演示用态势摘要，不作真实业务结论。', inputSchema: { type: 'object', properties: {} } }
];
const mcpResult = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value, null, 2) }] });
function call(name, args = {}) {
  const events = data('events.json'); const resources = data('resources.json'); const rules = data('reporting-rules.json');
  if (name === 'list_emergency_events') return { ...events, events: args.area ? events.events.filter((x) => x.area.includes(args.area)) : events.events };
  if (name === 'check_resource_status') return { ...resources, resources: args.category ? resources.resources.filter((x) => x.category.includes(args.category)) : resources.resources };
  if (name === 'get_reporting_rules') return rules;
  if (name === 'build_demo_brief') return { notice: '演练样本，非实时业务事实。', data_cutoff: events.data_cutoff, confirmed_or_reported: events.events.filter((x) => x.status !== '待核'), to_verify: events.events.filter((x) => x.status === '待核'), resource_judgement: resources.resources.map((x) => ({ category: x.category, available_quantity: x.available_quantity, conclusion: x.available_quantity === null ? '资料不足，无法判断' : '已报可用量，仍需结合需求量判断' })), sources: ['data/events.json', 'data/resources.json', 'data/reporting-rules.json'] };
  throw new Error(`未知工具：${name}`);
}
function rpc(request) {
  if (request.method === 'initialize') return { protocolVersion: request.params?.protocolVersion || '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'emergency-demo-mcp', version: '1.0.0' } };
  if (request.method === 'tools/list') return { tools };
  if (request.method === 'tools/call') return mcpResult(call(request.params?.name, request.params?.arguments));
  return {};
}
function readJson(req) { return new Promise((resolve, reject) => { let body = ''; req.on('data', (chunk) => body += chunk); req.on('end', () => { try { resolve(JSON.parse(body || '{}')); } catch { reject(new Error('请求不是 JSON')); } }); }); }
function sseSend(res, payload) { res.write(`event: message\ndata: ${JSON.stringify(payload)}\n\n`); }
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (req.method === 'GET' && url.pathname === '/health') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ok: true, port })); }
  if (req.method === 'GET' && url.pathname === '/sse') {
    const id = crypto.randomUUID(); res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'access-control-allow-origin': '*' }); sessions.set(id, res); res.write(`event: endpoint\ndata: /messages?sessionId=${id}\n\n`); req.on('close', () => sessions.delete(id)); return;
  }
  if (req.method === 'POST' && url.pathname === '/messages') {
    try { const request = await readJson(req); const response = { jsonrpc: '2.0', id: request.id, result: rpc(request) }; const stream = sessions.get(url.searchParams.get('sessionId')); if (request.id !== undefined && stream) sseSend(stream, response); res.writeHead(202); return res.end(); } catch (error) { res.writeHead(400); return res.end(error.message); }
  }
  if (req.method === 'POST' && url.pathname === '/mcp') {
    try { const request = await readJson(req); const response = request.id === undefined ? null : { jsonrpc: '2.0', id: request.id, result: rpc(request) }; res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*', ...(request.method === 'initialize' ? { 'mcp-session-id': crypto.randomUUID() } : {}) }); return res.end(response ? JSON.stringify(response) : ''); } catch (error) { res.writeHead(400, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: error.message })); }
  }
  res.writeHead(404); res.end('Not found. Use /sse, /messages, /mcp, or /health.');
});
server.listen(port, '0.0.0.0', () => console.log(`演练 MCP 服务已启动：SSE=http://127.0.0.1:${port}/sse；HTTP=http://127.0.0.1:${port}/mcp`));
