import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

import { AgentRuntimeExtensionManager } from '../src/main/extensions/agent-runtime-extension-manager';
import { createDefaultRuntimeConfigExtension } from '../src/main/runtime/runtime-config-extension';
import type { AgentRuntimeExtension } from '../src/main/extensions/agent-runtime-extension';

const session = {
  id: 's1',
  title: 'session',
  status: 'idle' as const,
  mountedPaths: [],
  allowedTools: [],
  memoryEnabled: true,
  createdAt: 1,
  updatedAt: 1,
};

describe('runtime config extension contributions', () => {
  it('merges system prompt sections, provider patches, and engine hints from extensions', async () => {
    const extensionA: AgentRuntimeExtension = {
      name: 'product-knowledge',
      async beforeSessionRun() {
        return {
          systemPromptSections: ['product knowledge section'],
          providerPatches: [
            {
              id: 'openai-compatible-base-url',
              provider: 'custom',
              protocol: 'openai',
              baseUrlNormalizer: 'openai-compatible',
            },
          ],
        };
      },
    };
    const extensionB: AgentRuntimeExtension = {
      name: 'engine-hints',
      async beforeSessionRun() {
        return {
          systemPromptSections: ['docs search section'],
          engineHints: [{ taskKind: 'code', preferredEngine: 'opencode', enabled: false }],
        };
      },
    };
    const manager = new AgentRuntimeExtensionManager([extensionA, extensionB]);

    const result = await manager.beforeSessionRun({
      session,
      prompt: 'fix code',
      existingMessages: [],
      isColdStart: true,
    });

    expect(result.systemPromptSections).toEqual([
      'product knowledge section',
      'docs search section',
    ]);
    expect(result.providerPatches).toEqual([
      {
        id: 'openai-compatible-base-url',
        provider: 'custom',
        protocol: 'openai',
        baseUrlNormalizer: 'openai-compatible',
      },
    ]);
    expect(result.engineHints).toEqual([
      { taskKind: 'code', preferredEngine: 'opencode', enabled: false },
    ]);
  });

  it('ships default runtime sections outside agent-runner', async () => {
    const manager = new AgentRuntimeExtensionManager([createDefaultRuntimeConfigExtension()]);
    const result = await manager.beforeSessionRun({
      session,
      prompt: '联网搜索一下最近新闻',
      existingMessages: [],
      isColdStart: true,
    });

    expect(result.systemPromptSections?.join('\n')).toContain('citation_requirements');
    expect(result.systemPromptSections?.join('\n')).toContain('tool_behavior');
    expect(result.providerPatches).toContainEqual({
      id: 'openai-compatible-base-url',
      provider: 'custom',
      protocol: 'openai',
      baseUrlNormalizer: 'openai-compatible',
    });
    expect(manager.getEngineHints()).toContainEqual({
      taskKind: 'code',
      preferredEngine: 'opencode',
      enabled: false,
    });
  });

  it('registers default runtime extension and keeps runtime prompt sections out of agent-runner', () => {
    const main = fs.readFileSync(path.resolve(process.cwd(), 'src/main/index.ts'), 'utf8');
    const runner = fs.readFileSync(
      path.resolve(process.cwd(), 'src/main/claude/agent-runner.ts'),
      'utf8'
    );

    expect(main).toContain('createDefaultRuntimeConfigExtension()');
    expect(runner).toContain('...(extensionResult.systemPromptSections || [])');
    expect(runner).not.toContain('<citation_requirements>');
    expect(runner).not.toContain('<tool_behavior>');
  });
});
