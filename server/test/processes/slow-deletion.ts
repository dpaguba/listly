// A deletion of three ads with fakes, slow enough to be interrupted in the middle of the first one.
// For the processes that stop.test.ts starts. It reports what happens on its output.
import type { Page } from "playwright";
import type { ListlyBrowser } from "../../src/browser/context.js";
import { createDeletion } from "../../src/deletion.js";
import { OneAtATime } from "../../src/one-at-a-time.js";
import { FakeAccount, makeAd } from "../fake-account.js";
import { makeProduct, MemoryStore } from "../memory-store.js";

export const deletion = slowDeletion();

function slowDeletion() {
  const store = new MemoryStore();
  store.add(makeProduct({ title: "Lamp", status: "published" }, { kleinanzeigen: { status: "published" } }));
  store.afterWrite = () => console.log(`saved: ${store.row().status}`);
  const account = new FakeAccount([makeAd("11", "Lamp"), makeAd("22"), makeAd("33")]);
  account.before = async (step) => {
    if (!step.startsWith("remove")) return;
    console.log(`begin: ${step}`);
    // Busy at first: a launcher that expects a quick answer to a signal would kill the process.
    const end = Date.now() + 500;
    while (Date.now() < end);
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    console.log(`end: ${step}`);
  };
  return createDeletion({
    store,
    browser: { openPage: async () => ({}) as Page, close: async () => {} } as unknown as ListlyBrowser,
    work: new OneAtATime(),
    events: { emit: () => {} },
    openAccount: () => account,
    pause: async () => {},
  });
}
