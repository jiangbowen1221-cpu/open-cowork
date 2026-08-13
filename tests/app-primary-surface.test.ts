import { describe, expect, it } from 'vitest';
import { resolvePrimarySurface } from '../src/renderer/app-primary-surface';

describe('resolvePrimarySurface', () => {
  it('keeps settings modal priority and lets an explicit memory workspace replace chat', () => {
    expect(
      resolvePrimarySurface({
        showSettings: true,
        activeSessionId: 'session-1',
        mainView: 'memory-center',
      })
    ).toBe('settings');
    expect(
      resolvePrimarySurface({
        showSettings: false,
        activeSessionId: 'session-1',
        mainView: 'memory-center',
      })
    ).toBe('memory-center');
  });

  it('returns chat, specialized applications, and welcome for existing flows', () => {
    expect(
      resolvePrimarySurface({
        showSettings: false,
        activeSessionId: 'session-1',
        mainView: 'welcome',
      })
    ).toBe('chat');
    expect(
      resolvePrimarySurface({
        showSettings: false,
        activeSessionId: null,
        mainView: 'specialized-apps',
      })
    ).toBe('specialized-apps');
    expect(
      resolvePrimarySurface({
        showSettings: false,
        activeSessionId: null,
        mainView: 'welcome',
      })
    ).toBe('welcome');
  });
});
