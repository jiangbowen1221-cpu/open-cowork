import type { AgentRuntimeExtension } from '../extensions/agent-runtime-extension';

const DEFAULT_ENGINE_HINTS = [
  { taskKind: 'code', preferredEngine: 'opencode', enabled: false },
] as const;

export function createDefaultRuntimeConfigExtension(): AgentRuntimeExtension {
  return {
    name: 'default-runtime-config',
    engineHints: [...DEFAULT_ENGINE_HINTS],
    async beforeSessionRun() {
      return {
        systemPromptSections: [
          `<citation_requirements>
If your answer uses linkable content from MCP tools, include a "Sources:" section and otherwise use standard Markdown links: [Title](https://claude.ai/chat/URL).
</citation_requirements>`,
          `<tool_behavior>
Tool routing:
- If user explicitly asks to use Chrome/browser/web navigation, prioritize bridged Chrome MCP tools (mcp__open_cowork__Chrome__*) over generic search/fetch.
- For current facts, news, prices, public web pages, or explicit "search/look up/latest" requests, use the bridged Web_Search tools (mcp__open_cowork__Web_Search__WebSearch and mcp__open_cowork__Web_Search__WebFetch) before answering.
- Use WebFetch after WebSearch when a result needs page-level details or citations.
- When Context7 tools are available and the task asks about a software library, API, or version-specific configuration, prefer mcp__open_cowork__Context7__resolve-library-id followed by mcp__open_cowork__Context7__query-docs. Context7 is a cloud documentation index, not a general web search; never send confidential code or secrets in its query. Fall back to WebSearch with search_type=docs when Context7 is unavailable.
</tool_behavior>`,
        ],
        providerPatches: [
          {
            id: 'openai-compatible-base-url',
            provider: 'custom',
            protocol: 'openai',
            baseUrlNormalizer: 'openai-compatible',
          },
        ],
        engineHints: [...DEFAULT_ENGINE_HINTS],
      };
    },
  };
}
