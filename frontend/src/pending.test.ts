import { describe, expect, it } from "vitest";

import { onPendingChange, pendingSaves, track, whenIdle } from "./pending";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("tracking saves in flight", () => {
  it("counts a save while it runs and forgets it afterwards", async () => {
    const save = deferred<string>();

    const tracked = track(save.promise);
    expect(pendingSaves()).toBe(1);

    save.resolve("done");
    await tracked;

    expect(pendingSaves()).toBe(0);
  });

  it("stops counting a save that failed", async () => {
    const save = deferred<string>();

    const tracked = track(save.promise);
    save.reject(new Error("boom"));

    await expect(tracked).rejects.toThrow("boom");
    expect(pendingSaves()).toBe(0);
  });

  it("passes the value through untouched", async () => {
    await expect(track(Promise.resolve(7))).resolves.toBe(7);
  });

  it("counts several saves at once", async () => {
    const first = deferred<void>();
    const second = deferred<void>();

    const both = Promise.all([track(first.promise), track(second.promise)]);
    expect(pendingSaves()).toBe(2);

    first.resolve();
    second.resolve();
    await both;

    expect(pendingSaves()).toBe(0);
  });
});

describe("waiting for the saves to drain", () => {
  it("returns at once when nothing is in flight", async () => {
    await expect(whenIdle()).resolves.toBeUndefined();
  });

  it("waits for the last save before returning", async () => {
    const save = deferred<void>();
    const tracked = track(save.promise);
    let drained = false;

    const waiting = whenIdle().then(() => {
      drained = true;
    });

    await Promise.resolve();
    expect(drained).toBe(false);

    save.resolve();
    await tracked;
    await waiting;

    expect(drained).toBe(true);
  });

  it("waits for a failed save too, rather than hanging on it", async () => {
    const save = deferred<void>();
    const tracked = track(save.promise).catch(() => {});
    save.reject(new Error("boom"));
    await tracked;

    await expect(whenIdle()).resolves.toBeUndefined();
  });
});

describe("watching the count", () => {
  it("tells a listener when a save starts and when it ends", async () => {
    const seen: number[] = [];
    const stop = onPendingChange((count) => seen.push(count));

    await track(Promise.resolve());
    stop();

    expect(seen).toEqual([1, 0]);
  });

  it("says nothing more after the listener is dropped", async () => {
    const seen: number[] = [];
    onPendingChange((count) => seen.push(count))();

    await track(Promise.resolve());

    expect(seen).toEqual([]);
  });
});
