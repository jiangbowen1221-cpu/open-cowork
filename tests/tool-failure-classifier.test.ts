import { describe, expect, it } from 'vitest';

import { classifyAgentFailure } from '../src/main/claude/tool-failure-classifier';

describe('classifyAgentFailure', () => {
  it('classifies provider protocol/config errors', () => {
    const result = classifyAgentFailure(
      new Error('HTTP 400 Failed to deserialize JSON body: unknown variant image_url')
    );

    expect(result.category).toBe('provider_config');
    expect(result.retryable).toBe(false);
    expect(result.message).toContain('unknown variant image_url');
  });

  it('classifies authentication, throttling, and network failures', () => {
    expect(classifyAgentFailure(new Error('401 Unauthorized')).category).toBe('auth');
    expect(classifyAgentFailure(new Error('429 Too Many Requests')).category).toBe('rate_limit');
    expect(classifyAgentFailure(new Error('fetch failed: ECONNRESET')).category).toBe('network');
  });

  it('classifies local execution failures separately from model failures', () => {
    expect(classifyAgentFailure(new Error('MCP server "web" failed to start')).category).toBe(
      'mcp'
    );
    expect(classifyAgentFailure(new Error('Sandbox sync failed')).category).toBe('sandbox');
    expect(classifyAgentFailure(new Error('Tool execution failed: exit code 1')).category).toBe(
      'tool_runtime'
    );
    expect(classifyAgentFailure(new Error('Permission denied by user')).category).toBe(
      'permission_denied'
    );
  });

  it('marks cancellation and loop guard as non-retryable', () => {
    expect(classifyAgentFailure(new Error('AbortError: user cancelled')).category).toBe(
      'cancelled'
    );
    expect(classifyAgentFailure(new Error('Stopped: tool-call loop detected')).category).toBe(
      'loop_guard'
    );
  });
});
