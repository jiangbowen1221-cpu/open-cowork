import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { MemoryExtension } from '../src/main/memory/memory-extension';
import type { MemoryService } from '../src/main/memory/memory-service';
import type { Session } from '../src/renderer/types';

function readProjectFile(relativePath: string): string {
  return readFileSync(path.resolve(process.cwd(), relativePath), 'utf8');
}

function makeSession(memoryEnabled = true): Session {
  return {
    id: 'session-1',
    title: 'Memory demo',
    status: 'idle',
    cwd: 'D:/demo',
    mountedPaths: [],
    allowedTools: [],
    memoryEnabled,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

describe('visible memory retrieval trace', () => {
  it('wires a trace emitter into runtime extensions before each session run', () => {
    const runner = readProjectFile('src/main/claude/agent-runner.ts');
    const extensionTypes = readProjectFile('src/main/extensions/agent-runtime-extension.ts');

    expect(extensionTypes).toContain('emitTraceStep?:');
    expect(runner).toContain('emitTraceStep: (step) => this.sendTraceStep(session.id, step)');
  });

  it('emits a visible trace step when memory is checked and injected', async () => {
    const memoryService = {
      isEnabled: vi.fn(() => true),
      buildPromptContext: vi.fn(async () => ({
        promptPrefix: [
          '<memory_context>',
          '<core_memory>',
          '- [preferences.demo]: 用户关注演示稳定性',
          '</core_memory>',
          '</memory_context>',
        ].join('\n'),
        citations: [
          {
            id: 'core:preferences.demo',
            kind: 'core' as const,
            title: 'demo',
            summary: '用户关注演示稳定性',
          },
        ],
      })),
    } as unknown as MemoryService;
    const emitTraceStep = vi.fn();

    const result = await new MemoryExtension(memoryService).beforeSessionRun({
      session: makeSession(),
      prompt: '继续做演示',
      existingMessages: [],
      isColdStart: true,
      emitTraceStep,
    });

    expect(result?.promptPrefix).toContain('<memory_context>');
    expect(result?.memoryCitations).toEqual([
      expect.objectContaining({ id: 'core:preferences.demo', kind: 'core' }),
    ]);
    expect(emitTraceStep).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'text',
        status: 'completed',
        title: expect.stringContaining('调用长期记忆'),
        content: expect.stringContaining('已注入模型上下文'),
        toolInput: expect.objectContaining({ kind: 'memory_retrieval', citationCount: 1 }),
      })
    );
  });
});
