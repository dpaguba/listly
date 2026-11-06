import { APIErrorCode } from "@notionhq/client";
import { describe, expect, it, vi } from "vitest";
import { RequestQueue, type Clock } from "../src/notion/queue.js";
import { apiError } from "./fake-notion.js";

/** Sleeping moves the time forward, so nothing really waits. */
function fakeClock(): Clock {
  let time = 1_000_000;
  return {
    now: () => time,
    sleep: async (ms) => {
      time += ms;
    },
  };
}

/** Sleeps until the test calls wake(). */
function manualClock(): Clock & { wake(): void } {
  let time = 0;
  let wake = () => {};
  return {
    now: () => time,
    sleep: (ms) =>
      new Promise((resolve) => {
        wake = () => {
          time += ms;
          resolve();
        };
      }),
    wake: () => wake(),
  };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

const rateLimited = (headers?: Record<string, string>) => apiError(429, APIErrorCode.RateLimited, headers);

describe("RequestQueue", () => {
  it("never starts more than 180 calls in any 60 s window", async () => {
    const clock = fakeClock();
    const queue = new RequestQueue(clock);
    const starts: number[] = [];
    await Promise.all(
      Array.from({ length: 500 }, () =>
        queue.run(async () => {
          starts.push(clock.now());
          // Uneven traffic, so the window has to slide instead of resetting.
          if (starts.length % 7 === 0) await clock.sleep(900);
        }),
      ),
    );
    expect(starts).toHaveLength(500);
    for (const start of starts) {
      expect(starts.filter((t) => t >= start && t <= start + 60_000).length).toBeLessThanOrEqual(180);
    }
  });

  it("does not wait below the limit", async () => {
    const clock = fakeClock();
    const queue = new RequestQueue(clock);
    const before = clock.now();
    await Promise.all(Array.from({ length: 180 }, () => queue.run(async () => {})));
    expect(clock.now()).toBe(before);
  });

  it("waits for Retry-After on 429, then repeats the call and holds back the others", async () => {
    const clock = manualClock();
    const queue = new RequestQueue(clock);
    const log: [string, number][] = [];

    const first = queue.run(async () => {
      log.push(["first", clock.now()]);
      if (log.length === 1) throw rateLimited({ "retry-after": "7" });
      return "done";
    });
    await settle();
    const second = queue.run(async () => void log.push(["second", clock.now()]));
    await settle();
    expect(log).toEqual([["first", 0]]);

    clock.wake();
    expect(await first).toBe("done");
    await second;
    expect(log).toEqual([
      ["first", 0],
      ["first", 7_000],
      ["second", 7_000],
    ]);
  });

  it("starts both calls of a pair without a wait between them, within the limit", async () => {
    const clock = fakeClock();
    const queue = new RequestQueue(clock);
    const starts: number[] = [];
    const call = async () => void starts.push(clock.now());
    await Promise.all(Array.from({ length: 179 }, () => queue.run(call)));
    // The first call takes a while, so the second one starts later than its slot was reserved.
    const slowCall = async () => {
      await call();
      await clock.sleep(5_000);
    };
    await queue.runPair(slowCall, call);
    expect(starts[180]! - starts[179]!).toBe(5_000);
    await Promise.all(Array.from({ length: 200 }, () => queue.run(call)));
    for (const start of starts) {
      expect(starts.filter((t) => t >= start && t <= start + 60_000).length).toBeLessThanOrEqual(180);
    }
  });

  it("repeats a pair from its first call after a 429 on the second", async () => {
    const queue = new RequestQueue(fakeClock());
    const log: string[] = [];
    const result = await queue.runPair(
      async () => log.push("read"),
      async (read) => {
        log.push("write");
        if (log.length === 2) throw rateLimited({ "retry-after": "7" });
        return read;
      },
    );
    expect(log).toEqual(["read", "write", "read", "write"]);
    expect(result).toBe(3);
  });

  it("reads again when another call got a 429 while the pair was reading", async () => {
    const clock = manualClock();
    const queue = new RequestQueue(clock);
    const log: [string, number][] = [];
    let limited = false;
    const other = async () => {
      if (limited) return;
      limited = true;
      throw rateLimited({ "retry-after": "7" });
    };
    const pair = queue.runPair(
      async () => {
        log.push(["read", clock.now()]);
        if (!limited) void queue.run(other);
        await settle();
      },
      async () => void log.push(["write", clock.now()]),
    );
    await settle();
    await settle();
    expect(log).toEqual([["read", 0]]);
    clock.wake();
    await pair;
    expect(log).toEqual([
      ["read", 0],
      ["read", 7_000],
      ["write", 7_000],
    ]);
  });

  it("gives up with the original error when Notion keeps answering 429", async () => {
    const queue = new RequestQueue(fakeClock());
    let attempts = 0;
    const call = queue.run(async () => {
      attempts++;
      throw rateLimited({ "retry-after": "1" });
    });
    await expect(call).rejects.toMatchObject({ status: 429 });
    expect(attempts).toBe(5);
  });

  it("treats an overloaded Notion like a 429", async () => {
    const clock = fakeClock();
    const queue = new RequestQueue(clock);
    const before = clock.now();
    let attempts = 0;
    const result = await queue.run(async () => {
      if (++attempts === 1) throw apiError(529, APIErrorCode.ServiceOverload, { "retry-after": "7" });
      return "done";
    });
    expect(result).toBe("done");
    expect(clock.now() - before).toBe(7_000);
  });

  describe.each([500, 502, 503, 504])("after a %i", (status) => {
    const broken = () => apiError(status, APIErrorCode.InternalServerError);

    it("repeats a read, but not for ever", async () => {
      const queue = new RequestQueue(fakeClock());
      let attempts = 0;
      const answers = queue.read(async () => {
        if (++attempts < 3) throw broken();
        return "done";
      });
      expect(await answers).toBe("done");

      attempts = 0;
      const fails = queue.read(async () => {
        attempts++;
        throw broken();
      });
      await expect(fails).rejects.toMatchObject({ status });
      expect(attempts).toBe(5);
    });

    it("never repeats a write, which may have happened", async () => {
      const queue = new RequestQueue(fakeClock());
      const write = vi.fn(async () => {
        throw broken();
      });
      await expect(queue.run(write)).rejects.toMatchObject({ status });
      expect(write).toHaveBeenCalledOnce();
      const read = vi.fn(async () => {});
      await expect(queue.runPair(read, write)).rejects.toMatchObject({ status });
      expect(read).toHaveBeenCalledOnce();
      expect(write).toHaveBeenCalledTimes(2);
    });

    it("repeats the read of a pair and writes once", async () => {
      const read = vi.fn(async () => "read").mockRejectedValueOnce(broken());
      const write = vi.fn(async (result: string) => result);
      expect(await new RequestQueue(fakeClock()).runPair(read, write)).toBe("read");
      expect(read).toHaveBeenCalledTimes(2);
      expect(write).toHaveBeenCalledOnce();
    });
  });

  it("passes other errors on without repeating the call, and keeps working", async () => {
    const queue = new RequestQueue(fakeClock());
    let attempts = 0;
    const call = queue.run(async () => {
      attempts++;
      throw apiError(400, APIErrorCode.ValidationError);
    });
    await expect(call).rejects.toMatchObject({ status: 400 });
    expect(attempts).toBe(1);
    expect(await queue.run(async () => "next")).toBe("next");
  });
});
