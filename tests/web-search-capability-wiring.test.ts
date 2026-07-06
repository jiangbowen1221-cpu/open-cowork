import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

function readProjectFile(relativePath: string): string {
  return readFileSync(path.resolve(process.cwd(), relativePath), 'utf8');
}

describe('built-in web search capability', () => {
  it('ships and enables WebSearch/WebFetch as built-in MCP tools', () => {
    const configStore = readProjectFile('src/main/mcp/mcp-config-store.ts');
    const runner = readProjectFile('src/main/claude/agent-runner.ts');
    const runtimeConfig = readProjectFile('src/main/runtime/runtime-config-extension.ts');
    const bundleScript = readProjectFile('scripts/bundle-mcp.js');
    const server = readProjectFile('src/main/mcp/web-search-server.ts');

    expect(configStore).toContain("BUILTIN_WEB_SEARCH_SERVER_ID = 'builtin-web-search'");
    expect(configStore).toContain('ensureBuiltinWebSearchServer()');
    expect(configStore).toContain('enabled: true');
    expect(bundleScript).toContain("entry: 'web-search-server.ts'");
    expect(server).toContain("name: 'WebSearch'");
    expect(server).toContain("name: 'WebFetch'");
    expect(runner).toContain('...(extensionResult.systemPromptSections || [])');
    expect(runtimeConfig).toContain('use the built-in Web_Search tools');
    expect(runtimeConfig).toContain('mcp__Web_Search__WebSearch');
    expect(runtimeConfig).toContain('mcp__Web_Search__WebFetch');
  });
});
