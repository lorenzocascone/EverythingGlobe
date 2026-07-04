/**
 * Repeating fetch loop with exponential backoff on failure. Pauses while the
 * tab is hidden to conserve public-API quotas.
 */
export class Poller {
  private timer: number | undefined;
  private stopped = true;
  private failures = 0;

  constructor(
    private readonly baseIntervalMs: number,
    private readonly run: () => Promise<void>,
    private readonly onError?: (err: unknown) => void,
  ) {}

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.failures = 0;
    void this.loop();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer !== undefined) window.clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** Run one iteration now (e.g. after a region change), resetting the timer. */
  kick(): void {
    if (this.stopped) return;
    if (this.timer !== undefined) window.clearTimeout(this.timer);
    void this.loop();
  }

  private async loop(): Promise<void> {
    if (this.stopped) return;
    let delay = this.baseIntervalMs;
    if (document.hidden) {
      // Check back soon without spending a request.
      delay = Math.max(this.baseIntervalMs, 5000);
    } else {
      try {
        await this.run();
        this.failures = 0;
      } catch (err) {
        this.failures++;
        this.onError?.(err);
        delay = Math.min(this.baseIntervalMs * 2 ** this.failures, 5 * 60_000);
      }
    }
    if (this.stopped) return;
    this.timer = window.setTimeout(() => void this.loop(), delay);
  }
}
