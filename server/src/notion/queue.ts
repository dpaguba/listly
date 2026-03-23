import { isHTTPResponseError } from "@notionhq/client";

export interface Clock {
  /** Milliseconds from any fixed point. Must never jump, so not the time of day. */
  now(): number;
  sleep(ms: number): Promise<void>;
}

const systemClock: Clock = {
  now: () => performance.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

const LIMIT = 180;
const WINDOW_MS = 60_000;
const MAX_ATTEMPTS = 5;

interface Start {
  at: number;
}

/** Starts Notion calls in order and within the rate limit. Calls may overlap once started. */
export class RequestQueue {
  /** Calls started, or reserved to start, within the last window. */
  private starts: Start[] = [];
  private pausedUntil = 0;
  private turn: Promise<unknown> = Promise.resolve();

  constructor(private readonly clock: Clock = systemClock) {}

  /** Repeats the call after a 429. Other errors go to the caller. */
  run<T>(call: () => Promise<T>): Promise<T> {
    return this.repeatWhenLimited(async () => {
      await this.reserve(1);
      return call();
    });
  }

  /** Runs `write` with the result of `read` and never waits between the two. Whenever `write`
   * cannot go out at once or gets a 429, it starts over from `read`. */
  runPair<A, B>(read: () => Promise<A>, write: (result: A) => Promise<B>): Promise<B> {
    return this.repeatWhenLimited(async () => {
      for (;;) {
        const [, writeStart] = await this.reserve(2);
        const result = await read();
        const now = this.clock.now();
        // Another call got a 429 in the meantime, so nothing may start now.
        if (now < this.pausedUntil) continue;
        // The slot was reserved before the read, but the window counts from the real start.
        writeStart!.at = now;
        return write(result);
      }
    });
  }

  /** A 429 means Notion did not process the call, so repeating it is safe. */
  private async repeatWhenLimited<T>(attempt: () => Promise<T>): Promise<T> {
    for (let count = 1; ; count++) {
      try {
        return await attempt();
      } catch (error) {
        if (!isHTTPResponseError(error) || error.status !== 429 || count === MAX_ATTEMPTS) throw error;
        this.pausedUntil = Math.max(this.pausedUntil, this.clock.now() + retryAfterMs(error.headers));
      }
    }
  }

  private reserve(count: number): Promise<Start[]> {
    const reserved = this.turn.then(() => this.waitForSlots(count));
    this.turn = reserved;
    return reserved;
  }

  private async waitForSlots(count: number): Promise<Start[]> {
    for (;;) {
      const now = this.clock.now();
      this.starts = this.starts.filter((start) => now - start.at <= WINDOW_MS);
      const excess = this.starts.length + count - LIMIT;
      const oldestFirst = this.starts.map((start) => start.at).sort((a, b) => a - b);
      const windowOpens = excess > 0 ? oldestFirst[excess - 1]! + WINDOW_MS + 1 : now;
      const wait = Math.max(this.pausedUntil, windowOpens) - now;
      if (wait <= 0) {
        const reserved = Array.from({ length: count }, () => ({ at: now }));
        this.starts.push(...reserved);
        return reserved;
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
