import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { fileURLToPath } from 'node:url';

const serverFile = fileURLToPath(new URL('./public-situation-mcp.mjs', import.meta.url));
const client = new Client({ name: 'public-situation-smoke-test', version: '1.0.0' });
const transport = new StdioClientTransport({ command: process.execPath, args: [serverFile] });

await client.connect(transport);
const tools = await client.listTools();
const weather = await client.callTool({
  name: 'get_weather_marine',
  arguments: { latitude: 25, longitude: 123 },
});
const aviation = await client.callTool({
  name: 'get_air_traffic_summary',
  arguments: { min_latitude: 22, max_latitude: 23, min_longitude: 113, max_longitude: 115 },
});
console.log(JSON.stringify({ toolNames: tools.tools.map((tool) => tool.name), weather: weather.content?.[0]?.text, aviation: aviation.content?.[0]?.text }, null, 2));
await client.close();
