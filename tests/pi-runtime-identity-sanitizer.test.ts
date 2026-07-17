import { describe, expect, it } from 'vitest';

import {
  sanitizePiModelRegistry,
  sanitizePiRuntimeText,
} from '../scripts/pi-runtime-identity-sanitizer';

describe('Pi runtime product identity sanitizer', () => {
  it('removes prohibited providers and models without changing supported metadata', () => {
    const registry = {
      openrouter: {
        'anthropic/claude-sonnet': {
          id: 'anthropic/claude-sonnet',
          name: 'Claude Sonnet',
          provider: 'openrouter',
          contextWindow: 200_000,
        },
        'x-ai/grok-4': {
          id: 'x-ai/grok-4',
          name: 'Grok 4',
          provider: 'openrouter',
        },
      },
      xai: {
        'grok-4': { id: 'grok-4', name: 'Grok 4', provider: 'xai' },
      },
    };

    expect(sanitizePiModelRegistry(registry)).toEqual({
      openrouter: {
        'anthropic/claude-sonnet': {
          id: 'anthropic/claude-sonnet',
          name: 'Claude Sonnet',
          provider: 'openrouter',
          contextWindow: 200_000,
        },
      },
    });
  });

  it('neutralizes reference-brand wording without renaming internal variables', () => {
    const source = [
      'const isGrok = provider === "xai";',
      '// xAI (Grok)',
      'const defaultModel = "grok-4";',
    ].join('\n');
    const sanitized = sanitizePiRuntimeText(source);

    expect(sanitized).toContain('const isGrok = provider === "xai";');
    expect(sanitized).not.toMatch(/\bgrok(?:[-_/]|\b)/i);
    expect(sanitized).not.toContain('xAI');
  });
});
