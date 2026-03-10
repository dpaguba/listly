import { APIErrorCode } from "@notionhq/client";
import { describe, expect, it } from "vitest";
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
    let time = 0;
    let wake = () => {};
    const queue = new RequestQueue({
      now: () => time,
      sleep: (ms) =>
        new Promise((resolve) => {
          wake = () => {
            time += ms;
            resolve();
          };
        }),
    });
    const settle = () => new Promise((resolve) => setImmediate(resolve));
    const log: [string, number][] = [];

    const first = queue.run(async () => {
      log.push(["first", time]);
      if (log.length === 1) throw rateLimited({ "retry-after": "7" });
      return "done";
    });
    await settle();
    const second = queue.run(async () => void log.push(["second", time]));
    await settle();
    expect(log).toEqual([["first", 0]]);

    wake();
    expect(await first).toBe("done");
    await second;
    expect(log).toEqual([
      ["first", 0],
      ["first", 7_000],
      ["second", 7_000],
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
