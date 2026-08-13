import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const endpoint = process.argv[2];
if (!endpoint) throw new Error('Usage: node remote-mcp-smoke.mjs <MCP_URL>');
const client = new Client({ name: 'aladdin-remote-mcp-smoke-test', version: '1.0.0' });
const transport = new StreamableHTTPClientTransport(new URL(endpoint));
await client.connect(transport);
const tools = await client.listTools();
console.log(JSON.stringify({ endpoint, tools: tools.tools.map((tool) => ({ name: tool.name, description: tool.description })) }, null, 2));
await client.close();
