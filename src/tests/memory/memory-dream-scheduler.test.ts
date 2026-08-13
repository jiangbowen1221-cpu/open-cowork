import { describe, expect, it, vi } from 'vitest';
import { MemoryDreamScheduler } from '../../main/memory/memory-dream-scheduler';

describe('MemoryDreamScheduler', () => {
  it('runs only after the configured idle and interval windows', async () => {
    let now = 10_000;
    const runDream = vi.fn().mockResolvedValue({ status: 'completed' });
    const scheduler = new MemoryDreamScheduler(
      { runDream },
      {
        now: () => now,
        getPolicy: () => ({ enabled: true, idleMs: 1_000, intervalMs: 5_000 }),
        canRun: () => true,
      }
    );

    scheduler.notifyActivity();
    now += 999;
    expect(await scheduler.runIfDue()).toBe(false);
    now += 1;
    expect(await scheduler.runIfDue()).toBe(true);
    expect(runDream).toHaveBeenCalledWith({ trigger: 'idle', autoApplyLowRisk: true });

    now += 4_999;
    expect(await scheduler.runIfDue()).toBe(false);
    now += 1;
    expect(await scheduler.runIfDue()).toBe(true);
    expect(runDream).toHaveBeenCalledTimes(2);
  });

  it('does not run while work is active, disabled, or already running', async () => {
    let now = 20_000;
    let enabled = true;
    let canRun = false;
    let release: (() => void) | undefined;
    const runDream = vi.fn(
      () =>
        new Promise<{ status: string }>((resolve) => {
          release = () => resolve({ status: 'completed' });
        })
    );
    const scheduler = new MemoryDreamScheduler(
      { runDream },
      {
        now: () => now,
        getPolicy: () => ({ enabled, idleMs: 100, intervalMs: 100 }),
        canRun: () => canRun,
      }
    );

    now += 100;
    expect(await scheduler.runIfDue()).toBe(false);
    canRun = true;
    enabled = false;
    expect(await scheduler.runIfDue()).toBe(false);
    enabled = true;
    const first = scheduler.runIfDue();
    expect(await scheduler.runIfDue()).toBe(false);
    release?.();
    expect(await first).toBe(true);
    expect(runDream).toHaveBeenCalledTimes(1);
  });
});
