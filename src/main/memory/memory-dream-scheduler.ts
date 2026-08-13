import type { MemoryDreamRun, MemoryDreamRunInput } from '../../shared/memory-contracts';

interface DreamRunner {
  runDream(input: MemoryDreamRunInput): Promise<MemoryDreamRun | unknown>;
}

export interface MemoryDreamSchedulePolicy {
  enabled: boolean;
  idleMs: number;
  intervalMs: number;
}

export interface MemoryDreamSchedulerOptions {
  now?: () => number;
  getPolicy: () => MemoryDreamSchedulePolicy;
  canRun: () => boolean;
  pollMs?: number;
}

export class MemoryDreamScheduler {
  private readonly now: () => number;
  private readonly pollMs: number;
  private lastActivityAt: number;
  private lastRunAt: number;
  private running = false;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly runner: DreamRunner,
    private readonly options: MemoryDreamSchedulerOptions
  ) {
    this.now = options.now || Date.now;
    this.pollMs = Math.max(10_000, options.pollMs || 60_000);
    const initializedAt = this.now();
    this.lastActivityAt = initializedAt;
    this.lastRunAt = 0;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.runIfDue();
    }, this.pollMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
  }

  notifyActivity(at = this.now()): void {
    this.lastActivityAt = at;
  }

  async runIfDue(): Promise<boolean> {
    if (this.running) return false;
    const policy = this.options.getPolicy();
    if (!policy.enabled || !this.options.canRun()) return false;

    const now = this.now();
    const idleMs = Math.max(0, policy.idleMs);
    const intervalMs = Math.max(1, policy.intervalMs);
    if (now - this.lastActivityAt < idleMs || now - this.lastRunAt < intervalMs) return false;

    this.running = true;
    this.lastRunAt = now;
    try {
      await this.runner.runDream({ trigger: 'idle', autoApplyLowRisk: true });
      return true;
    } finally {
      this.running = false;
    }
  }
}
