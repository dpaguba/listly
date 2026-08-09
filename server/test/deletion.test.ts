import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Page } from "playwright";
import type { ListlyBrowser } from "../src/browser/context.js";
import { createDeletion, type Deletion, type DeletionState } from "../src/deletion.js";
import type { Listing, Product } from "../src/model.js";
import { OneAtATime } from "../src/one-at-a-time.js";
import { FakeAccount, makeAd } from "./fake-account.js";
import { makeProduct, MemoryStore } from "./memory-store.js";

const link = (adId: string) => `https://www.kleinanzeigen.de/s-anzeige/${adId}`;
const ONLINE: Partial<Listing> = { status: "published", external_url: link("11"), posted_at: "2026-12-01T10:00:00.000Z" };

let store: MemoryStore;
let account: FakeAccount;
let work: OneAtATime;
let deletion: Deletion;
let states: DeletionState[];
let duringPause: () => void | Promise<void>;
const emit = vi.fn();
const browser = { openPage: vi.fn(async () => ({}) as Page), openForm: vi.fn(), whenClosed: vi.fn(), close: vi.fn(async () => {}) };

beforeEach(() => {
  vi.clearAllMocks();
  store = new MemoryStore();
  store.add(makeProduct({ id: "p1", title: "Lamp", status: "published" }, { kleinanzeigen: ONLINE }));
  account = new FakeAccount([makeAd("11", "Lamp"), makeAd("22", "Chair", "reserved or paused"), makeAd("33", "Table")]);
  work = new OneAtATime();
  duringPause = () => {};
  deletion = createDeletion({
    store,
    browser: browser as unknown as ListlyBrowser,
    work,
    events: { emit },
    openAccount: () => account,
    pause: async () => duringPause(),
  });
  states = [];
  deletion.subscribe((state) => states.push(state));
});

async function load() {
  await deletion.load();
  await deletion.finished();
  return deletion.state();
}
const ids = () => account.ads.map(({ adId }) => adId);
async function run(count = account.ads.length, adIds = ids()) {
  await deletion.start(count, adIds);
  await deletion.finished();
  return deletion.state();
}

describe("showing the list", () => {
  it("shows every ad with its state and its product, and deletes nothing", async () => {
    expect(await load()).toEqual({
      phase: "listed",
      changed: false,
      ads: [
        { ...makeAd("11", "Lamp"), product: { id: "p1", title: "Lamp", status: "published" } },
        { ...makeAd("22", "Chair", "reserved or paused"), product: null },
        { ...makeAd("33", "Table"), product: null },
      ],
    });
    expect(states.map(({ phase }) => phase)).toEqual(["listing", "listed"]);
    expect(account.steps).toEqual(["list"]);
    expect(browser.close).toHaveBeenCalled();
    expect(work.isBusy()).toBe(false);
  });

  it("says why the list could not be read", async () => {
    account.before = () => {
      throw new Error("Sign in to Kleinanzeigen in Settings first");
    };
    expect(await load()).toEqual({ phase: "idle", error: "Sign in to Kleinanzeigen in Settings first." });
    expect(work.isBusy()).toBe(false);
  });
});

describe("what is refused", () => {
  const refused = async (action: () => Promise<void>, reason: RegExp) => {
    const before = deletion.state();
    await expect(action()).rejects.toThrow(reason);
    expect(deletion.state()).toEqual(before);
    expect(account.removed()).toEqual([]);
  };

  it("anything while a product is being published here", async () => {
    await load();
    const end = work.begin("publishing a product");
    await refused(() => deletion.load(), /publishing a product/);
    await refused(() => deletion.start(3, ids()), /publishing a product/);
    end();
    expect((await run()).phase).toBe("finished");
  });

  it.each(["kleinanzeigen", null] as const)("anything while somebody has a claim on %s", async (platform) => {
    await load();
    store.row().claim = { by: "Mia", since: null, platform };
    await refused(() => deletion.load(), /Mia/);
    await refused(() => deletion.start(3, ids()), /Mia/);
    expect(work.isBusy()).toBe(false);
  });

  it("closing the dialog while the start is being checked", async () => {
    await load();
    const starting = deletion.start(3, ids());
    expect(() => deletion.dismiss()).toThrow(/still busy/);
    await starting;
    await deletion.finished();
    expect(deletion.state()).toMatchObject({ phase: "finished", total: 3 });
  });

  it("nothing because of a claim on Vinted", async () => {
    store.row().claim = { by: "Mia", since: null, platform: "vinted" };
    expect((await load()).phase).toBe("listed");
  });

  it("the wrong number, another list, and a start without a list", async () => {
    await refused(() => deletion.start(3, ids()), /list/);
    await load();
    await refused(() => deletion.start(2, ids()), /number/);
    await refused(() => deletion.start(2, ["11", "22"]), /list/);
    await refused(() => deletion.start(3, ["11", "22", "99"]), /list/);
  });

  it("an empty account", async () => {
    account.ads = [];
    await load();
    await refused(() => deletion.start(0, []), /nothing to delete/i);
  });

  it("an account that has only sold ads", async () => {
    account.ads = [makeAd("11", "Lamp", "sold")];
    expect(await load()).toMatchObject({ phase: "listed", ads: [{ adId: "11", deletable: false }] });
    await refused(() => deletion.start(0, ["11"]), /nothing to delete/i);
    await refused(() => deletion.start(1, ["11"]), /nothing to delete/i);
  });

  it("publishing, a second start and closing the dialog while it runs", async () => {
    await load();
    duringPause = async () => {
      expect(() => work.begin("publishing a product")).toThrow(/deleting/);
      await expect(deletion.start(3, ids())).rejects.toThrow();
      await expect(deletion.load()).rejects.toThrow(/deleting/);
      expect(() => deletion.dismiss()).toThrow(/still/);
      duringPause = () => {};
    };
    expect(await run()).toMatchObject({ phase: "finished", failed: null });
    expect(account.ads).toEqual([]);
  });
});

describe("the run", () => {
  it("counts up and keeps the result until it is dismissed", async () => {
    await load();
    states.length = 0;
    const result = await run();
    expect(states.filter((state) => state.phase === "running").map(({ deleted }) => deleted)).toEqual([0, 1, 2, 3]);
    expect(result).toMatchObject({ phase: "finished", total: 3, stopped: false, failed: null, error: null });
    expect(result.phase === "finished" && result.deleted.map(({ adId }) => adId)).toEqual(["11", "22", "33"]);
    expect(browser.close).toHaveBeenCalledTimes(2);
    expect(work.isBusy()).toBe(false);
    deletion.dismiss();
    expect(deletion.state()).toEqual({ phase: "idle", error: null });
  });

  it("counts and deletes only what can be deleted, but expects the whole list", async () => {
    account.ads.push(makeAd("44", "Sofa", "sold"));
    await load();
    await expect(deletion.start(3, ["11", "22", "33"])).rejects.toThrow(/list/);
    await expect(deletion.start(4, ids())).rejects.toThrow(/number/);
    expect(await run(3)).toMatchObject({ phase: "finished", total: 3, failed: null, stopped: false });
    expect(ids()).toEqual(["44"]);
  });

  it("shows the new list when it changed, and deletes nothing", async () => {
    await load();
    const shown = ids();
    account.ads.push(makeAd("44", "New"));
    const state = await run(3, shown);
    expect(state).toMatchObject({ phase: "listed", changed: true });
    expect(state.phase === "listed" && state.ads).toHaveLength(4);
    expect(account.removed()).toEqual([]);
    expect(store.writes).toEqual([]);
  });

  it("reports what is deleted when it fails", async () => {
    await load();
    account.sticky.add("22");
    const state = await run();
    expect(state).toMatchObject({ phase: "finished", total: 3, failed: { ad: { adId: "22" }, error: expect.stringMatching(/by hand/) } });
    expect(state.phase === "finished" && state.deleted.map(({ adId }) => adId)).toEqual(["11"]);
    expect(ids()).toEqual(["22", "33"]);
  });

  it("deletes nothing when the list cannot be read again", async () => {
    await load();
    account.before = () => {
      throw new Error("page.goto: Target page, context or browser has been closed");
    };
    expect(await run()).toMatchObject({ phase: "finished", deleted: [], failed: null, error: "The browser window was closed." });
  });

  it("stops between two ads when asked", async () => {
    await load();
    duringPause = () => {
      deletion.stop();
      expect(deletion.state()).toMatchObject({ phase: "running", stopping: true });
    };
    expect(await run()).toMatchObject({ phase: "finished", stopped: true, failed: null, deleted: [{ adId: "11" }] });
    expect(ids()).toEqual(["22", "33"]);
  });

  it("stops when the person closes the window", async () => {
    await load();
    duringPause = () => void (account.open = false);
    expect(await run()).toMatchObject({ phase: "finished", stopped: true, deleted: [{ adId: "11" }] });
  });

  it("does not begin when Listly is stopped while the start is being checked", async () => {
    await load();
    const starting = deletion.start(3, ids());
    await deletion.shutdown();
    await expect(starting).rejects.toThrow(/stopping/);
    await deletion.finished();
    expect(account.removed()).toEqual([]);
  });

  it("finishes the current ad when Listly is stopped", async () => {
    await load();
    let stopped!: Promise<void>;
    account.before = (step) => {
      if (step === "remove 11") stopped = deletion.shutdown();
    };
    expect(await run()).toMatchObject({ phase: "finished", stopped: true, deleted: [{ adId: "11" }] });
    await stopped;
    expect(store.listing("kleinanzeigen").status).toBe("pending");
  });
});

describe("the products", () => {
  const NOT_LISTED = { status: "pending", external_url: null, posted_at: null, error: null };

  it("are updated right after their ad is gone", async () => {
    await load();
    duringPause = () => {
      expect(store.listing("kleinanzeigen")).toMatchObject(NOT_LISTED);
      expect(store.row().status).toBe("ready");
      expect(emit).toHaveBeenCalledWith("p1");
    };
    await run();
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it("stay published while they are on Vinted", async () => {
    Object.assign(store.listing("vinted"), { status: "published" });
    await load();
    await run();
    expect(store.listing("kleinanzeigen")).toMatchObject(NOT_LISTED);
    expect(store.row().status).toBe("published");
    expect(store.listing("vinted").status).toBe("published");
  });

  it("are not changed when they are sold", async () => {
    store.row().status = "sold";
    expect(await load()).toMatchObject({ ads: [{ product: { status: "sold" } }, {}, {}] });
    await run();
    expect(store.writes).toEqual([]);
  });

  it("are not changed when they were sold or linked to another ad meanwhile", async () => {
    store.add(makeProduct({ id: "p2", title: "Chair", status: "published" }, { kleinanzeigen: { status: "published" } }));
    await load();
    const change = (product: Product) => {
      if (product.id === "p1") product.status = "sold";
      else product.listings[0]!.external_url = link("99");
    };
    account.before = (step) => {
      if (step === "remove 11") [...store.products.values()].forEach(change);
    };
    await run();
    expect(store.writes).toEqual([]);
  });

  it("are published when they went online on Vinted while they were being saved", async () => {
    await load();
    store.beforeWrite = (write) => {
      if (!("product" in write) || write.product.status !== "ready") return;
      Object.assign(store.listing("vinted"), { status: "published" });
    };
    await run();
    expect(store.listing("kleinanzeigen")).toMatchObject(NOT_LISTED);
    expect(store.row().status).toBe("published");
  });

  it("stay ready while it is open whether they are on Vinted", async () => {
    store.row().status = "ready";
    Object.assign(store.listing("vinted"), { status: "check" });
    await load();
    await run();
    expect(store.listing("kleinanzeigen")).toMatchObject(NOT_LISTED);
    expect(store.row().status).toBe("ready");
  });

  it("are not changed when they got a link that Listly cannot read meanwhile", async () => {
    await load();
    account.before = (step) => {
      if (step === "remove 11") store.listing("kleinanzeigen").external_url = "https://www.kleinanzeigen.de/s-anzeige/lamp";
    };
    await run();
    expect(store.writes).toEqual([]);
  });

  it("do not have to be marked by hand when they are saved and only the check after it fails", async () => {
    await load();
    const { get } = store;
    store.afterWrite = (write) => {
      if ("product" in write) store.get = () => Promise.reject(new Error("fetch failed"));
    };
    const state = await run();
    store.get = get;
    expect(state).toMatchObject({ phase: "finished", deleted: [{ adId: "11" }], failed: { ad: { adId: "11" } } });
    const { error } = (state as { failed: { error: string } }).failed;
    expect(error).toMatch(/^This ad is deleted\. The product was saved, but .*is on Vinted/);
    expect(error).not.toMatch(/taken down/i);
    expect(emit).toHaveBeenCalledWith("p1");
    expect(ids()).toEqual(["22", "33"]);
  });

  it("stop the run when they cannot be saved", async () => {
    await load();
    store.beforeWrite = () => {
      throw new Error("fetch failed");
    };
    expect(await run()).toMatchObject({
      phase: "finished",
      deleted: [{ adId: "11" }],
      failed: { ad: { adId: "11" }, error: expect.stringMatching(/is deleted, but/) },
    });
    expect(ids()).toEqual(["22", "33"]);
  });
});
