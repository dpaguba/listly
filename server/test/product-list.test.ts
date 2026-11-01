import { describe, expect, it, vi } from "vitest";
import { acquire } from "../src/claim.js";
import type { Product, ProductStore } from "../src/model.js";
import { createProductList } from "../src/product-list.js";
import { makeProduct, MemoryStore } from "./memory-store.js";

/** Lets the test decide when a call to Notion is answered, and with what was stored at which moment. */
function gate<T>() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return { open, after: (value: Promise<T>) => value.then(async (result) => (await opened, result)) };
}

function setup() {
  const source = new MemoryStore();
  source.add(makeProduct({ id: "p1", title: "Lamp", created_at: "2026-12-01T10:00:00.000Z" }));
  source.add(makeProduct({ id: "p2", title: "Chair", created_at: "2026-12-02T10:00:00.000Z" }));
  const list = vi.spyOn(source, "list");
  const get = vi.spyOn(source, "get");
  let time = 0;
  const products = createProductList(source, () => time);
  return { source, list, get, products, store: products.store, wait: (ms: number) => void (time += ms) };
}

const titles = (products: Product[]) => products.map(({ title }) => title);

describe("the kept product list", () => {
  it("reads Notion once and answers the next time from memory, newest first", async () => {
    const { products, list } = setup();
    expect(titles(await products.read())).toEqual(["Chair", "Lamp"]);
    expect(titles(await products.read())).toEqual(["Chair", "Lamp"]);
    expect(list).toHaveBeenCalledOnce();
  });

  it("keeps one order for products of the same minute, however Notion returns them", async () => {
    const { products, source, list } = setup();
    const twins = ["b", "c", "a"].map((id) => makeProduct({ id, title: id, created_at: "2026-12-03T10:00:00.000Z" }));
    for (const twin of twins) source.add(twin);
    const first = titles(await products.read());
    list.mockResolvedValueOnce([...(await source.list())].reverse());
    expect(titles(await products.read({ fresh: true }))).toEqual(first);
    expect(first).toEqual(["a", "b", "c", "Chair", "Lamp"]);
  });

  it("shares a read that is running with somebody who takes any list", async () => {
    const { products, list } = setup();
    await Promise.all([products.read(), products.read(), products.read()]);
    expect(list).toHaveBeenCalledOnce();
  });

  it("reads once more for all who want it fresh while a read is running, as that one may have missed a change", async () => {
    const { products, source, list } = setup();
    const answer = gate<Product[]>();
    list.mockReturnValueOnce(answer.after(source.list()));
    const first = products.read({ fresh: true });
    source.row("p1").title = "From the other computer";
    const later = Promise.all([products.read({ fresh: true }), products.read({ fresh: true })]);
    answer.open();
    expect(titles(await first)).toContain("Lamp");
    for (const fresh of await later) expect(titles(fresh)).toContain("From the other computer");
    // One by `source.list()` above, then the two of the list.
    expect(list).toHaveBeenCalledTimes(3);
    expect(titles(await products.read())).toContain("From the other computer");
  });

  it("still reads for those who wait when the read before them fails", async () => {
    const { products, list } = setup();
    list.mockRejectedValueOnce(new Error("offline"));
    const first = products.read({ fresh: true });
    const second = products.read({ fresh: true });
    await expect(first).rejects.toThrow("offline");
    expect(await second).toHaveLength(2);
  });

  it("shows changes from the other computer after a fresh read", async () => {
    const { products, source } = setup();
    await products.read();
    source.row("p1").title = "From the other computer";
    expect(titles(await products.read())).toContain("Lamp");
    expect(titles(await products.read({ fresh: true }))).toContain("From the other computer");
    expect(titles(await products.read())).toContain("From the other computer");
  });

  it("is not kept for long", async () => {
    const { products, list, wait } = setup();
    await products.read();
    wait(5 * 60_000 + 1);
    await products.read();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("does not keep a failure", async () => {
    const { products, list } = setup();
    list.mockRejectedValueOnce(new Error("offline"));
    await expect(products.read()).rejects.toThrow("offline");
    expect(await products.read()).toHaveLength(2);
  });

  it("keeps the old list when a fresh read fails", async () => {
    const { products, list } = setup();
    await products.read();
    list.mockRejectedValueOnce(new Error("offline"));
    await expect(products.read({ fresh: true })).rejects.toThrow("offline");
    expect(await products.read()).toHaveLength(2);
  });
});

describe("own writes", () => {
  it("show at once, without another read", async () => {
    const { products, store, list } = setup();
    await products.read();
    await store.patch("p1", { title: "Lampe" });
    await store.setClaim("p2", { by: "Ben", since: "2026-12-24T10:00:00.000Z", platform: "vinted" });
    const now = await products.read();
    expect(titles(now)).toEqual(["Chair", "Lampe"]);
    expect(now[0]!.claim?.by).toBe("Ben");
    expect(list).toHaveBeenCalledOnce();
  });

  it("add a new product and drop a deleted one", async () => {
    const { products, source } = setup();
    const created = makeProduct({ id: "p3", title: "New", created_at: "2026-12-03T10:00:00.000Z" });
    source.create = (async () => created) as never;
    source.trash = (async () => {}) as never;
    await products.read();
    await products.store.create({ notes: null, photos: [] });
    await products.store.trash("p1");
    expect(titles(await products.read())).toEqual(["New", "Chair"]);
  });

  it("are not undone by a list that was read before them", async () => {
    const { products, store, source, list } = setup();
    source.trash = (async () => {}) as never;
    const answer = gate<Product[]>();
    const old = source.list();
    list.mockReturnValueOnce(answer.after(old));
    const reading = products.read();
    await store.patch("p1", { title: "Lampe" });
    await store.trash("p2");
    answer.open();
    expect(titles(await reading)).toEqual(["Lampe"]);
    expect(titles(await products.read())).toEqual(["Lampe"]);
  });

  it("are not undone by a product that was read before them", async () => {
    const { products, store, source, get } = setup();
    await products.read();
    const answer = gate<Product | null>();
    get.mockReturnValueOnce(answer.after(Promise.resolve(structuredClone(source.row("p1")))));
    const reading = store.get("p1");
    await store.patch("p1", { title: "Lampe" });
    answer.open();
    await reading;
    expect(titles(await products.read())).toContain("Lampe");
  });

  it("are not undone by a slow old read of the product after a whole list was read", async () => {
    const { products, store, source, get } = setup();
    await products.read();
    const answer = gate<Product | null>();
    get.mockReturnValueOnce(answer.after(Promise.resolve(structuredClone(source.row("p1")))));
    const reading = store.get("p1");
    await store.patch("p1", { title: "Lampe" });
    await products.read({ fresh: true });
    answer.open();
    await reading;
    expect(titles(await products.read())).toContain("Lampe");
  });

  it("that failed keep a list read before them from being answered", async () => {
    const { products, store, source, list } = setup();
    const answer = gate<Product[]>();
    const old = structuredClone(await source.list());
    list.mockReturnValueOnce(answer.after(Promise.resolve(old)));
    const reading = products.read({ fresh: true });
    source.afterWrite = () => {
      throw new Error("the connection broke");
    };
    await expect(store.patch("p1", { title: "Lampe" })).rejects.toThrow("the connection broke");
    await products.read();
    answer.open();
    expect(titles(await reading)).toContain("Lampe");
    expect(titles(await products.read())).toContain("Lampe");
  });

  it("make the list be read again when two of them overlapped, as their order is not known", async () => {
    const { products, store, source, list } = setup();
    await products.read();
    const answer = gate<Product>();
    const patch = source.patch.bind(source);
    vi.spyOn(source, "patch").mockImplementationOnce((id, change) => answer.after(patch(id, change)));
    const first = store.patch("p1", { title: "Lampe" });
    await store.patch("p1", { brand: "Ikea" });
    answer.open();
    await first;
    expect((await products.read()).find(({ id }) => id === "p1")).toMatchObject({ title: "Lampe", brand: "Ikea" });
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("make the list be read again when one failed, as it may have been saved all the same", async () => {
    const { products, store, source } = setup();
    await products.read();
    source.afterWrite = () => {
      throw new Error("the connection broke");
    };
    await expect(store.patch("p1", { title: "Lampe" })).rejects.toThrow("the connection broke");
    expect(titles(await products.read())).toContain("Lampe");
  });
});

describe("a list of Notion that lags behind", () => {
  const minute = (at: number) => `2026-12-24T10:0${at}:00.000Z`;

  /** The list answers with what is stored now, however much is written after this. */
  async function lagging() {
    const kept = setup();
    const { source, list } = kept;
    source.trash = (async (id: string) => void source.products.delete(id)) as never;
    source.afterWrite = () => (source.row("p1").updated_at = minute(1));
    const old = structuredClone(await source.list());
    list.mockImplementation(async () => structuredClone(old));
    return { ...kept, catchUp: () => list.mockImplementation(async () => structuredClone([...source.products.values()])) };
  }

  it("does not undo a write, not even one of the same minute", async () => {
    const { products, store, source } = await lagging();
    source.row("p1").updated_at = minute(1);
    await store.patch("p1", { title: "Lampe" });
    expect(titles(await products.read({ fresh: true }))).toEqual(["Chair", "Lampe"]);
    expect(titles(await products.read({ fresh: true }))).toEqual(["Chair", "Lampe"]);
  });

  it("neither hides a new product nor brings a deleted one back", async () => {
    const { products, store, source } = await lagging();
    source.create = (async () => makeProduct({ id: "p3", title: "New", created_at: "2026-12-03T10:00:00.000Z" })) as never;
    await store.create({ notes: null, photos: [] });
    await store.trash("p1");
    expect(titles(await products.read({ fresh: true }))).toEqual(["New", "Chair"]);
  });

  it("gives way to a newer change of the other person at once", async () => {
    const { products, store, source, catchUp } = await lagging();
    await store.patch("p1", { title: "Lampe" });
    Object.assign(source.row("p1"), { title: "From the other computer", updated_at: minute(2) });
    catchUp();
    expect(titles(await products.read({ fresh: true }))).toContain("From the other computer");
  });

  it("is believed again a minute after the write", async () => {
    const { products, store, source, catchUp, wait } = await lagging();
    await store.patch("p1", { title: "Lampe" });
    await store.patch("p2", { title: "Stuhl" });
    source.row("p1").title = "From the other computer in the same minute";
    source.products.delete("p2");
    catchUp();
    wait(60_001);
    expect(titles(await products.read({ fresh: true }))).toEqual(["From the other computer in the same minute"]);
  });

  it("is believed about a product whose last write failed, as that may have been saved", async () => {
    const { products, store, source, catchUp } = await lagging();
    await store.patch("p1", { title: "Lampe" });
    source.afterWrite = () => {
      throw new Error("the connection broke");
    };
    await expect(store.patch("p1", { title: "Leuchte" })).rejects.toThrow("the connection broke");
    catchUp();
    expect(titles(await products.read({ fresh: true }))).toContain("Leuchte");
  });
});

describe("decisions", () => {
  it("get every product and every list from Notion itself", async () => {
    const { products, store, source, list, get } = setup();
    await products.read();
    source.row("p1").claim = { by: "Mia", since: "2026-12-24T10:00:00.000Z", platform: "vinted" };
    source.row("p2").status = "sold";
    expect((await store.get("p1"))?.claim?.by).toBe("Mia");
    expect((await store.list()).find(({ id }) => id === "p2")?.status).toBe("sold");
    expect(list).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenCalledOnce();
  });

  it("refuse a claim that only Notion knows about", async () => {
    const { products, store, source } = setup();
    expect((await products.read()).every(({ claim }) => claim === null)).toBe(true);
    source.row("p1").claim = { by: "Mia", since: "2026-12-24T10:00:00.000Z", platform: "vinted" };
    await expect(acquire(store, "p1", "vinted", "Ben")).rejects.toThrow("published on Vinted by Mia");
    expect(source.writes).toEqual([]);
  });

  it("teach the list what they read", async () => {
    const { products, store, source, list } = setup();
    await products.read();
    source.row("p1").title = "From the other computer";
    await store.get("p1");
    expect(titles(await products.read())).toContain("From the other computer");
    expect(list).toHaveBeenCalledOnce();
  });
});

describe("the store", () => {
  it("passes every call on", async () => {
    const calls: [keyof ProductStore, unknown[]][] = [
      ["list", ["sold"]],
      ["get", ["p1"]],
      ["create", [{ notes: null, photos: [] }]],
      ["patch", ["p1", { title: "x" }]],
      ["patchListing", ["p1", "vinted", { title: "x" }]],
      ["patchWithListings", ["p1", {}, {}]],
      ["addPhotos", ["p1", []]],
      ["setSale", ["p1", { price_cents: 1 }]],
      ["setClaim", ["p1", null]],
      ["trash", ["p1"]],
    ];
    const answer = makeProduct();
    const source = Object.fromEntries(calls.map(([name]) => [name, vi.fn(async () => answer)])) as never as ProductStore;
    const { store } = createProductList(source);
    for (const [name, args] of calls) {
      await (store[name] as (...args: unknown[]) => Promise<unknown>)(...args);
      expect(source[name]).toHaveBeenCalledExactlyOnceWith(...args);
    }
  });
});
