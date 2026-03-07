import { isHTTPResponseError } from "@notionhq/client";

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

const LIMIT = 180;
const WINDOW_MS = 60_000;
const MAX_ATTEMPTS = 5;

/** Starts Notion calls in order and within the rate limit. Calls may overlap once started. */
export class RequestQueue {
  /** Start times of the latest calls, oldest first. */
  private starts: number[] = [];
  private pausedUntil = 0;
  private turn: Promise<void> = Promise.resolve();

  constructor(private readonly clock: Clock = systemClock) {}

  /** A 429 means Notion did not process the call, so repeating it is safe. Other errors go to the caller. */
  async run<T>(call: () => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      this.turn = this.turn.then(() => this.waitForSlot());
      await this.turn;
      try {
        return await call();
      } catch (error) {
        if (!isHTTPResponseError(error) || error.status !== 429 || attempt === MAX_ATTEMPTS) throw error;
        this.pausedUntil = Math.max(this.pausedUntil, this.clock.now() + retryAfterMs(error.headers));
      }
    }
  }

  private async waitForSlot(): Promise<void> {
    for (;;) {
      const now = this.clock.now();
      const oldest = this.starts.length < LIMIT ? undefined : this.starts[0]!;
      const windowOpens = oldest === undefined ? now : oldest + WINDOW_MS + 1;
      const wait = Math.max(this.pausedUntil, windowOpens) - now;
      if (wait <= 0) {
        this.starts = [...this.starts, now].slice(-LIMIT);
        return;
      }
      await this.clock.sleep(wait);
    }
  }
}

/** Notion sends whole seconds. Without a usable header, wait out a full window. */
function retryAfterMs(headers: unknown): number {
  const seconds = headers instanceof Headers ? Number.parseInt(headers.get("retry-after") ?? "", 10) : NaN;
  return Number.isNaN(seconds) ? WINDOW_MS : seconds * 1000;
}
