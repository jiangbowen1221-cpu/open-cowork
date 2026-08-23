import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const projectRoot = path.resolve(process.cwd());

function source(relativePath: string): string {
  return fs.readFileSync(path.join(projectRoot, relativePath), 'utf8');
}

describe('DeepSeek-Harness single-engine boundary', () => {
  it('registers Harness as the only main session engine with no pi fallback', () => {
    const sessionManager = source('src/main/session/session-manager.ts');
    expect(sessionManager).toContain("this.agentEngines.get('harness')");
    expect(sessionManager).not.toContain("['pi',");
    expect(sessionManager).not.toMatch(/falling back to pi/i);
    expect(sessionManager).not.toContain('chooseAgentEngine');
    expect(sessionManager).not.toContain('ClaudeAgentRunner');
    expect(sessionManager).not.toContain('runPiAiOneShot');
  });

  it('routes business one-shot work through Harness and keeps technical exceptions explicit', () => {
    for (const relativePath of [
      'src/main/goal/goal-role-runtime.ts',
      'src/main/memory/memory-llm-client.ts',
      'src/main/session/session-manager.ts',
    ]) {
      const activeSource = source(relativePath);
      expect(activeSource).not.toContain('runPiAiOneShot');
      expect(activeSource).not.toContain('generateTitleWithClaudeSdk');
    }
    expect(source('src/main/goal/goal-role-runtime.ts')).toContain('runHarnessOneShot');
    expect(source('src/main/memory/memory-llm-client.ts')).toContain('runHarnessOneShot');
    expect(source('src/main/session/session-manager.ts')).toContain('runHarnessOneShot');
  });

  it('connects MCP, memory, skills, and enterprise tools through the authenticated Harness bridge', () => {
    const main = source('src/main/index.ts');
    const bridge = source('src/main/harness/harness-mcp-bridge.ts');
    const engine = source('src/main/harness/harness-agent-engine.ts');
    expect(main).toContain('restartHarnessMcpBridge');
    expect(bridge).toContain("name: '@deepseek-ai/dsh-mcp-client'");
    expect(bridge).toContain('this.deps.memoryService?.getTools()');
    expect(engine).toContain('customTools: extensionResult.customTools');
    expect(engine).not.toContain('SAFE_EXTENSION_NAMES');
  });

  it('keeps legacy enable and routing switches out of the active config and UI', () => {
    const config = source('src/main/config/config-store.ts');
    const settings = source('src/renderer/components/settings/SettingsHarness.tsx');
    expect(config).not.toContain('HarnessRoutingMode');
    expect(config).not.toMatch(/harnessRuntime\.(enabled|routing)/);
    expect(settings).not.toMatch(/draft\.(enabled|routing)/);
    expect(settings).toContain('DeepSeek-Harness 单引擎模式');
  });

  it('does not register the deleted dynamic routing extension', () => {
    const main = source('src/main/index.ts');
    expect(main).not.toContain('HarnessRuntimeExtension');
    expect(main).toContain('DeepSeek-Harness is the sole session execution engine');
  });
});
