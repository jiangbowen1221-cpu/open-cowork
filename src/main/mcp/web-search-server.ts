/**
 * Web Search MCP Server
 *
 * Provides two built-in tools:
 * - WebSearch: search the public web and return links/snippets.
 * - WebFetch: read a specific web page and return cleaned text.
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { writeMCPLog } from './mcp-logger.js';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 YumaAgentWebSearch/1.0';
const SEARCH_TIMEOUT_MS = 15000;
const FETCH_TIMEOUT_MS = 20000;
const DEFAULT_SEARCH_RESULTS = 5;
const MAX_SEARCH_RESULTS = 10;
const DEFAULT_FETCH_CHARS = 12000;
const MAX_FETCH_CHARS = 50000;

type SearchResult = {
  title: string;
  url: string;
  snippet: string;
};

function asString(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${fieldName} must be a non-empty string`);
  }
  return value.trim();
}

function asBoundedInteger(
  value: unknown,
  defaultValue: number,
  minValue: number,
  maxValue: number
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return defaultValue;
  }
  return Math.max(minValue, Math.min(maxValue, Math.floor(value)));
}

function decodeHtmlEntities(input: string): string {
  const namedEntities: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    ndash: '-',
    mdash: '-',
    hellip: '...',
  };

  return input.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const codePoint = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : match;
    }
    if (entity.startsWith('#')) {
      const codePoint = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : match;
    }
    return namedEntities[entity] || match;
  });
}

function collapseWhitespace(input: string): string {
  return input.replace(/\s+/g, ' ').trim();
}

function stripTags(input: string): string {
  return collapseWhitespace(decodeHtmlEntities(input.replace(/<[^>]*>/g, ' ')));
}

function extractPageTitle(html: string): string {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return titleMatch ? stripTags(titleMatch[1]) : '';
}

function htmlToReadableText(html: string): string {
  const withoutNoise = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|section|article|header|footer|li|h[1-6]|tr|br)>/gi, '\n');

  return decodeHtmlEntities(withoutNoise.replace(/<[^>]*>/g, ' '))
    .split(/\n+/)
    .map(collapseWhitespace)
    .filter((line) => line.length > 0)
    .join('\n');
}

function normalizeDuckDuckGoUrl(rawUrl: string): string {
  const decodedUrl = decodeHtmlEntities(rawUrl);
  try {
    const parsed = new URL(decodedUrl, 'https://duckduckgo.com');
    const redirected = parsed.searchParams.get('uddg');
    if (redirected) {
      return redirected;
    }
    return parsed.href;
  } catch {
    return decodedUrl;
  }
}

function extractDuckDuckGoResults(html: string, maxResults: number): SearchResult[] {
  const blocks = html.split(/<div[^>]+class="[^"]*result[^"]*"[^>]*>/i).slice(1);
  const results: SearchResult[] = [];
  const seenUrls = new Set<string>();

  for (const block of blocks) {
    if (results.length >= maxResults) {
      break;
    }

    const linkMatch = block.match(
      /<a[^>]+class="[^"]*result__a[^"]*"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i
    );
    if (!linkMatch) {
      continue;
    }

    const url = normalizeDuckDuckGoUrl(linkMatch[1]);
    if (!/^https?:\/\//i.test(url) || seenUrls.has(url)) {
      continue;
    }

    const snippetMatch = block.match(
      /<a[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>|<div[^>]+class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/div>/i
    );
    const snippet = snippetMatch ? stripTags(snippetMatch[1] || snippetMatch[2] || '') : '';

    seenUrls.add(url);
    results.push({
      title: stripTags(linkMatch[2]),
      url,
      snippet,
    });
  }

  return results;
}

async function fetchText(url: string, timeoutMs: number): Promise<{ text: string; response: Response }> {
  const response = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml,application/xml,text/plain,application/json;q=0.9,*/*;q=0.8',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });

  const text = await response.text();
  return { text, response };
}

async function searchWeb(input: Record<string, unknown>): Promise<string> {
  const query = asString(input.query, 'query');
  const maxResults = asBoundedInteger(
    input.max_results,
    DEFAULT_SEARCH_RESULTS,
    1,
    MAX_SEARCH_RESULTS
  );
  const searchUrl = `https://duckduckgo.com/html/?q=${encodeURIComponent(query)}`;

  writeMCPLog(`Searching web: ${query}`, 'WebSearch');
  const { text: html, response } = await fetchText(searchUrl, SEARCH_TIMEOUT_MS);
  if (!response.ok) {
    throw new Error(`Search request failed with HTTP ${response.status}`);
  }

  const results = extractDuckDuckGoResults(html, maxResults);
  if (results.length === 0) {
    return [
      `WebSearch query: ${query}`,
      'No normal web results were returned by the search endpoint.',
      'Try a more specific query or use WebFetch with a known URL.',
    ].join('\n');
  }

  return [
    `WebSearch query: ${query}`,
    `Results returned: ${results.length}`,
    '',
    ...results.map((result, index) =>
      [
        `${index + 1}. ${result.title}`,
        `   URL: ${result.url}`,
        result.snippet ? `   Snippet: ${result.snippet}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    ),
  ].join('\n');
}

async function fetchWebPage(input: Record<string, unknown>): Promise<string> {
  const rawUrl = asString(input.url, 'url');
  const maxChars = asBoundedInteger(input.max_chars, DEFAULT_FETCH_CHARS, 1000, MAX_FETCH_CHARS);
  const parsedUrl = new URL(rawUrl);
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('url must start with http:// or https://');
  }

  writeMCPLog(`Fetching web page: ${parsedUrl.href}`, 'WebFetch');
  const { text: body, response } = await fetchText(parsedUrl.href, FETCH_TIMEOUT_MS);
  const contentType = response.headers.get('content-type') || '';
  if (!response.ok) {
    throw new Error(`Fetch request failed with HTTP ${response.status}`);
  }

  const title = contentType.toLowerCase().includes('html') ? extractPageTitle(body) : '';
  const readableText = contentType.toLowerCase().includes('html')
    ? htmlToReadableText(body)
    : collapseWhitespace(body);
  const truncatedText =
    readableText.length > maxChars
      ? `${readableText.slice(0, maxChars)}\n\n[Truncated at ${maxChars} characters]`
      : readableText;

  return [
    `URL: ${response.url || parsedUrl.href}`,
    `Status: ${response.status}`,
    `Content-Type: ${contentType || 'unknown'}`,
    title ? `Title: ${title}` : '',
    '',
    truncatedText || '[No readable text extracted]',
  ]
    .filter((line) => line !== '')
    .join('\n');
}

const server = new Server(
  {
    name: 'yuma-agent-web-search',
    version: '1.0.0',
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'WebFetch',
      description:
        'Fetch a specific public web page URL and return readable text. Use after WebSearch when you need source details.',
      inputSchema: {
        type: 'object',
        properties: {
          url: {
            type: 'string',
            description: 'The http:// or https:// URL to fetch.',
          },
          max_chars: {
            type: 'number',
            description: `Maximum characters to return. Default ${DEFAULT_FETCH_CHARS}, max ${MAX_FETCH_CHARS}.`,
          },
        },
        required: ['url'],
      },
    },
    {
      name: 'WebSearch',
      description:
        'Search the public web and return result titles, URLs, and snippets. Use for current events, external facts, or questions requiring internet search.',
      inputSchema: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Search query.',
          },
          max_results: {
            type: 'number',
            description: `Number of results to return. Default ${DEFAULT_SEARCH_RESULTS}, max ${MAX_SEARCH_RESULTS}.`,
          },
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
      return { content: [{ type: 'text' as const, text: await searchWeb(args) }] };
    }
    if (request.params.name === 'WebFetch') {
      return { content: [{ type: 'text' as const, text: await fetchWebPage(args) }] };
    }
    throw new Error(`Unknown tool: ${request.params.name}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      isError: true,
      content: [{ type: 'text' as const, text: `Error: ${message}` }],
    };
  }
});

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  writeMCPLog('Web Search MCP Server started', 'WebSearch');
}

main().catch((error) => {
  writeMCPLog(`Fatal error: ${error instanceof Error ? error.stack || error.message : String(error)}`, 'WebSearch');
  process.exit(1);
});
