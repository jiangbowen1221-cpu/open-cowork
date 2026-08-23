import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

function readProjectFile(relativePath: string): string {
  return readFileSync(path.resolve(process.cwd(), relativePath), 'utf8');
}

describe('built-in web search capability', () => {
  it('ships and enables WebSearch/WebFetch as built-in MCP tools', () => {
    const configStore = readProjectFile('src/main/mcp/mcp-config-store.ts');
    const runner = readProjectFile('src/main/harness/harness-agent-engine.ts');
    const runtimeConfig = readProjectFile('src/main/runtime/runtime-config-extension.ts');
    const bundleScript = readProjectFile('scripts/bundle-mcp.js');
    const prebuildCheck = readProjectFile('scripts/pre-build-check.js');
    const server = readProjectFile('src/main/mcp/web-search-server.ts');
    const core = readProjectFile('src/main/mcp/web-search-core.ts');

    expect(configStore).toContain("BUILTIN_WEB_SEARCH_SERVER_ID = 'builtin-web-search'");
    expect(configStore).toContain('ensureBuiltinWebSearchServer()');
    expect(configStore).toContain('enabled: true');
    expect(bundleScript).toContain("entry: 'web-search-server.ts'");
    expect(prebuildCheck).toContain('.bundle-resources/mcp/web-search-server.js');
    expect(server).toContain("name: 'WebSearch'");
    expect(server).toContain("name: 'WebFetch'");
    expect(core).toContain('fuseSearchResults');
    expect(core).toContain('duckDuckGoProvider()');
    expect(core).toContain('bingRssProvider()');
    expect(core).toContain('validatePublicUrlSyntax');
    expect(runner).toContain('systemPromptSections: extensionResult.systemPromptSections');
    expect(runtimeConfig).toContain('use the bridged Web_Search tools');
    expect(runtimeConfig).toContain('mcp__open_cowork__Web_Search__WebSearch');
    expect(runtimeConfig).toContain('mcp__open_cowork__Web_Search__WebFetch');
    expect(configStore).toContain("'@upstash/context7-mcp@3.2.4'");
    expect(runtimeConfig).toContain('mcp__open_cowork__Context7__query-docs');
  });
});
