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
