/**
 * Built-in Web Search MCP server.
 *
 * The MCP contract stays deliberately small. Provider aggregation, ranking,
 * caching, and network safety live in web-search-core.ts so they can be tested
 * without starting a stdio server.
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { writeMCPLog } from './mcp-logger.js';
import {
  DEFAULT_FETCH_CHARS,
  DEFAULT_SEARCH_RESULTS,
  MAX_FETCH_CHARS,
  MAX_SEARCH_RESULTS,
  fetchWebPage,
  formatSearchResponse,
  searchWeb,
  type SearchType,
  type TimeRange,
} from './web-search-core.js';

function requiredString(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${fieldName} must be a non-empty string`);
  }
  return value.trim();
}

function boundedInteger(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

function stringArray(value: unknown, fieldName: string): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw new Error(`${fieldName} must be an array of strings`);
  }
  return value.map((item) => item.trim()).filter(Boolean);
}

function enumValue<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
  fieldName: string
): T {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !allowed.includes(value as T)) {
    throw new Error(`${fieldName} must be one of: ${allowed.join(', ')}`);
  }
  return value as T;
}

async function handleSearch(input: Record<string, unknown>): Promise<string> {
  const query = requiredString(input.query, 'query');
  writeMCPLog(`Searching web: ${query}`, 'WebSearch');
  const response = await searchWeb({
    query,
    maxResults: boundedInteger(input.max_results, DEFAULT_SEARCH_RESULTS, 1, MAX_SEARCH_RESULTS),
    searchType: enumValue<SearchType>(
      input.search_type,
      ['auto', 'web', 'news', 'docs', 'academic'],
      'auto',
      'search_type'
    ),
    includeDomains: stringArray(input.include_domains, 'include_domains'),
    excludeDomains: stringArray(input.exclude_domains, 'exclude_domains'),
    timeRange: input.time_range === undefined
      ? undefined
      : enumValue<TimeRange>(input.time_range, ['day', 'week', 'month', 'year'], 'week', 'time_range'),
    forceRefresh: input.force_refresh === true,
  });
  return formatSearchResponse(response);
}

async function handleFetch(input: Record<string, unknown>): Promise<string> {
  const url = requiredString(input.url, 'url');
  writeMCPLog(`Fetching web page: ${url}`, 'WebFetch');
  return fetchWebPage(
    url,
    boundedInteger(input.max_chars, DEFAULT_FETCH_CHARS, 1_000, MAX_FETCH_CHARS),
    input.force_refresh === true
  );
}

const server = new Server(
  { name: 'yuma-agent-web-search', version: '2.0.0' },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'WebFetch',
      description:
        'Safely fetch a public http(s) page and return bounded readable text. Local/private networks and unsafe content types are blocked. Use after WebSearch for source details.',
      inputSchema: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'Public http:// or https:// URL.' },
          max_chars: {
            type: 'number',
            description: `Maximum returned characters. Default ${DEFAULT_FETCH_CHARS}, max ${MAX_FETCH_CHARS}.`,
          },
          force_refresh: { type: 'boolean', description: 'Bypass the short-lived page cache.' },
        },
        required: ['url'],
      },
    },
    {
      name: 'WebSearch',
      description:
        'Search the public web through multiple providers, deduplicate and rank results, and report provider health. Supports general web, news, docs, and academic intent.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search query.' },
          max_results: {
            type: 'number',
            description: `Number of results. Default ${DEFAULT_SEARCH_RESULTS}, max ${MAX_SEARCH_RESULTS}.`,
          },
          search_type: {
            type: 'string',
            enum: ['auto', 'web', 'news', 'docs', 'academic'],
            description: 'Search intent. Use docs for library/API documentation.',
          },
          include_domains: {
            type: 'array', items: { type: 'string' }, maxItems: 10,
            description: 'Only return results from these domains.',
          },
          exclude_domains: {
            type: 'array', items: { type: 'string' }, maxItems: 10,
            description: 'Exclude results from these domains.',
          },
          time_range: {
            type: 'string', enum: ['day', 'week', 'month', 'year'],
            description: 'Prefer results from this recent time window.',
          },
          force_refresh: { type: 'boolean', description: 'Bypass the five-minute search cache.' },
        },
        required: ['query'],
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  try {
    const args = (request.params.arguments || {}) as Record<string, unknown>;
    if (request.params.name === 'WebSearch') {
      return { content: [{ type: 'text' as const, text: await handleSearch(args) }] };
    }
    if (request.params.name === 'WebFetch') {
      return { content: [{ type: 'text' as const, text: await handleFetch(args) }] };
    }
    throw new Error(`Unknown tool: ${request.params.name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { isError: true, content: [{ type: 'text' as const, text: `Error: ${message}` }] };
  }
});

async function main(): Promise<void> {
  await server.connect(new StdioServerTransport());
  writeMCPLog('Web Search MCP Server started', 'WebSearch');
}

main().catch((error) => {
  writeMCPLog(`Fatal error: ${error instanceof Error ? error.stack || error.message : String(error)}`, 'WebSearch');
  process.exit(1);
});
