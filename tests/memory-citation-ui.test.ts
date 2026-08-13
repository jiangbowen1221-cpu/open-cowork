import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

function readProjectFile(relativePath: string): string {
  return readFileSync(path.resolve(process.cwd(), relativePath), 'utf8');
}

describe('memory citation message UI', () => {
  it('persists retrieved memory references with the final assistant message', () => {
    const runner = readProjectFile('src/main/claude/agent-runner.ts');

    expect(runner).toContain("type: 'memory_citation'");
    expect(runner).toContain('citations: extensionResult.memoryCitations');
    expect(runner).toContain("!contentBlocks.some((block) => block.type === 'tool_use')");
  });

  it('renders a compact expandable citation row below the answer', () => {
    const view = readProjectFile('src/renderer/components/message/ContentBlockView.tsx');
    const zh = readProjectFile('src/renderer/i18n/locales/zh.json');

    expect(view).toContain("case 'memory_citation'");
    expect(view).toContain('<details');
    expect(view).toContain("t('messageCard.memoryCitations'");
    expect(zh).toContain('本次参考了 {{count}} 条记忆');
  });
});
