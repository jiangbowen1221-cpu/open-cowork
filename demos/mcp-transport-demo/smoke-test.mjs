import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const mode = process.argv[2];
const url = process.argv[3];
if (!['sse', 'http'].includes(mode) || !url) throw new Error('Usage: node smoke-test.mjs <sse|http> <URL>');
const client = new Client({ name: 'transport-smoke-test', version: '1.0.0' });
const transport = mode === 'sse' ? new SSEClientTransport(new URL(url)) : new StreamableHTTPClientTransport(new URL(url));
await client.connect(transport);
const list = await client.listTools();
const brief = await client.callTool({ name: 'build_demo_brief', arguments: {} });
console.log(JSON.stringify({ mode, url, tools: list.tools.map((x) => x.name), brief: brief.content?.[0]?.text }, null, 2));
await client.close();
