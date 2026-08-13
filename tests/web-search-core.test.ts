import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  canonicalizeUrl,
  clearWebSearchCaches,
  createDefaultSearchProviders,
  formatSearchResponse,
  fuseSearchResults,
  isPublicIpAddress,
  parseBingRssResults,
  parseDuckDuckGoResults,
  parseQianfanResults,
  searchWeb,
  validatePublicUrlSyntax,
  type SearchProvider,
} from '../src/main/mcp/web-search-core';

function provider(name: string, results: Awaited<ReturnType<SearchProvider['search']>>): SearchProvider {
  return { name, search: vi.fn(async () => results) };
}

describe('web search provider gateway', () => {
  beforeEach(() => clearWebSearchCaches());

  it('parses DuckDuckGo HTML results', () => {
    const html = `
      <div class="result results_links">
        <h2><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fdocs">Example &amp; Docs</a></h2>
        <a class="result__snippet">Current <b>documentation</b>.</a>
      </div>`;
    expect(parseDuckDuckGoResults(html)).toEqual([
      { title: 'Example & Docs', url: 'https://example.com/docs', snippet: 'Current documentation.' },
    ]);
  });

  it('parses Bing RSS including CDATA fields', () => {
    const xml = `
      <rss><channel><item>
        <title><![CDATA[示例结果]]></title>
        <link>https://example.cn/a?x=1&amp;y=2</link>
        <description><![CDATA[一条<b>中文</b>摘要]]></description>
      </item></channel></rss>`;
    expect(parseBingRssResults(xml)).toEqual([
      { title: '示例结果', url: 'https://example.cn/a?x=1&y=2', snippet: '一条 中文 摘要' },
    ]);
  });

  it('parses the official Qianfan web-search reference shape', () => {
    expect(parseQianfanResults({
      references: [
        { type: 'web', title: '权威来源', url: 'https://gov.example/policy', snippet: '政策摘要', date: '2026-07-01' },
        { type: 'image', title: '图片', url: 'https://img.example/a.jpg' },
      ],
    })).toEqual([
      {
        title: '权威来源',
        url: 'https://gov.example/policy',
        snippet: '政策摘要',
        publishedAt: '2026-07-01',
      },
    ]);
  });

  it('loads authorized providers only when their optional configuration exists', () => {
    expect(createDefaultSearchProviders({}).map((item) => item.name)).toEqual([
      'duckduckgo',
      'bing-rss',
    ]);
    expect(createDefaultSearchProviders({
      QIANFAN_SEARCH_API_KEY: 'qianfan-key',
      BRAVE_SEARCH_API_KEY: 'brave-key',
      SEARXNG_URL: 'https://search.example.com',
    }).map((item) => item.name)).toEqual([
      'baidu-qianfan',
      'brave-api',
      'searxng',
      'duckduckgo',
      'bing-rss',
    ]);
  });

  it('canonicalizes tracking URLs and fuses duplicate results with RRF', () => {
    expect(canonicalizeUrl('HTTPS://Example.COM:443/a/?utm_source=x&b=2&a=1#part')).toBe(
      'https://example.com/a?a=1&b=2'
    );
    const fused = fuseSearchResults(
      [
        { provider: 'one', results: [{ title: 'A', url: 'https://example.com/a?utm_source=x', snippet: 'short' }] },
        { provider: 'two', results: [{ title: 'A2', url: 'https://example.com/a', snippet: 'a much better snippet' }] },
      ],
      10
    );
    expect(fused).toHaveLength(1);
    expect(fused[0]).toMatchObject({
      url: 'https://example.com/a',
      snippet: 'a much better snippet',
      sources: ['one', 'two'],
    });
  });

  it('runs providers concurrently and degrades when one fails', async () => {
    const good = provider('good', [
      { title: 'Good result', url: 'https://example.com/good', snippet: 'works' },
    ]);
    const bad: SearchProvider = {
      name: 'bad',
      search: vi.fn(async () => {
        throw new Error('offline');
      }),
    };
    const response = await searchWeb({ query: 'test' }, [bad, good]);
    expect(response.results).toHaveLength(1);
    expect(response.providers).toEqual([
      expect.objectContaining({ provider: 'bad', ok: false, error: 'offline' }),
      expect.objectContaining({ provider: 'good', ok: true, resultCount: 1 }),
    ]);
    expect(formatSearchResponse(response)).toContain('<untrusted_search_results>');
  });

  it('fails with provider diagnostics only when every provider fails', async () => {
    const first: SearchProvider = { name: 'first', search: async () => { throw new Error('timeout'); } };
    const second: SearchProvider = { name: 'second', search: async () => { throw new Error('rate limited'); } };
    await expect(searchWeb({ query: 'test' }, [first, second])).rejects.toThrow(
      'All search providers failed: first: timeout; second: rate limited'
    );
  });

  it('enforces domain filters, result limits, and short-lived caching', async () => {
    const mock = provider('mock', [
      { title: 'Allowed 1', url: 'https://docs.example.com/1', snippet: '' },
      { title: 'Blocked', url: 'https://blocked.example/2', snippet: '' },
      { title: 'Allowed 2', url: 'https://example.com/3', snippet: '' },
    ]);
    const options = { query: 'docs', includeDomains: ['example.com'], maxResults: 1 };
    const first = await searchWeb(options, [mock]);
    const second = await searchWeb(options, [mock]);
    expect(first.results).toHaveLength(1);
    expect(first.cached).toBe(false);
    expect(second.cached).toBe(true);
    expect(mock.search).toHaveBeenCalledTimes(1);
  });
});

describe('WebFetch SSRF boundary', () => {
  it.each([
    '127.0.0.1',
    '10.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '192.168.1.1',
    '0.0.0.0',
    '::1',
    '::ffff:127.0.0.1',
    '2001:db8::1',
  ])('recognizes %s as non-public', (address) => {
    expect(isPublicIpAddress(address)).toBe(false);
  });

  it.each([
    'http://localhost/',
    'http://api.internal/',
    'http://169.254.169.254/latest/meta-data/',
    'http://2130706433/',
    'http://[::ffff:127.0.0.1]/',
    'http://user:pass@example.com/',
    'https://example.com:8443/',
  ])('blocks unsafe URL %s before a request is made', (rawUrl) => {
    expect(() => validatePublicUrlSyntax(new URL(rawUrl))).toThrow();
  });

  it('allows ordinary public web URLs', () => {
    expect(() => validatePublicUrlSyntax(new URL('https://example.com/docs'))).not.toThrow();
    expect(isPublicIpAddress('8.8.8.8')).toBe(true);
    expect(isPublicIpAddress('2606:4700:4700::1111')).toBe(true);
  });
});
