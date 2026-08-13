import { describe, expect, it, afterEach } from 'vitest';
import {
  decidePermission,
  getPermissionMode,
  setPermissionMode,
  setPermissionRules,
} from '../src/main/config/permission-rules-store';

describe('permission rules store', () => {
  afterEach(() => {
    setPermissionMode('full_access');
    setPermissionRules([]);
  });

  it('defaults to full access mode', () => {
    expect(getPermissionMode()).toBe('full_access');
  });

  it('allows every tool call in full access mode', () => {
    setPermissionRules([{ tool: 'bash', action: 'ask' }]);
    setPermissionMode('full_access');

    expect(getPermissionMode()).toBe('full_access');
    expect(decidePermission('s1', 'bash', { command: 'del important.txt' })).toBe('allow');
    expect(decidePermission('s1', 'unknown_mcp_tool', { destructive: true })).toBe('allow');
  });

  it('falls back to guided mode for unknown mode values', () => {
    setPermissionMode('full_access');
    setPermissionMode('invalid');

    expect(getPermissionMode()).toBe('guided');
  });
});
