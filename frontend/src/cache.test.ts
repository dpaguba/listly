import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Product, SalesReport } from "./types";

type Fresh = { fresh?: boolean };
const api = {
  listProducts: vi.fn<(options?: Fresh) => Promise<Product[]>>(),
  readSales: vi.fn<(year?: number, options?: Fresh) => Promise<SalesReport>>(),
  messageOf: (error: unknown) => (error as Error).message,
};
vi.mock("./api", () => api);

const { createCache } = await import("./cache");

const product = (id: string, title = id, created_at = `2026-12-0${id.slice(1)}T10:00:00.000Z`) => ({ id, title, created_at }) as Product;
const report = (year: number | null, total = 0) => ({ years: [2026, 2025], year, year_total_cents: total }) as SalesReport;

/** Requests the test answers one by one. */
function answers<T>() {
  const open: { succeed: (value: T) => void; fail: (error: Error) => void }[] = [];
  const request = () => new Promise<T>((succeed, fail) => open.push({ succeed, fail }));
  return { open, request };
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
  api.listProducts.mockReset().mockResolvedValue([product("p2"), product("p1")]);
  api.readSales.mockReset().mockImplementation(async (year) => report(year ?? 2026));
});

describe("the products", () => {
  it("come from the server's memory first, with a fresh list right behind", async () => {
    const { open, request } = answers<Product[]>();
    api.listProducts.mockImplementation(request);
    const cache = createCache();
    expect(cache.products()).toEqual({ data: null, error: null, refreshing: false });
    cache.visitProducts();
    expect(api.listProducts.mock.calls).toEqual([[{ fresh: false }], [{ fresh: true }]]);

    open[0]!.succeed([product("p1", "old")]);
    await settle();
    expect(cache.products()).toMatchObject({ data: [{ title: "old" }], refreshing: true });
    open[1]!.succeed([product("p1", "new")]);
    await settle();
    expect(cache.products()).toMatchObject({ data: [{ title: "new" }], refreshing: false });
  });

  it("are shown from memory on the next visit, and only the fresh list is asked for", async () => {
    const cache = createCache();
    cache.visitProducts();
    await settle();
    api.listProducts.mockClear();
    cache.visitProducts();
    expect(cache.products().data).toHaveLength(2);
    expect(api.listProducts.mock.calls).toEqual([[{ fresh: true }]]);
  });

  it("are asked for once when several things want them fresh at the same time", () => {
    api.listProducts.mockImplementation(answers<Product[]>().request);
    const cache = createCache();
    cache.refreshProducts();
    cache.refreshProducts();
    expect(api.listProducts).toHaveBeenCalledOnce();
  });

  it("tell their readers, and give them the same object until something changes", async () => {
    const cache = createCache();
    const listener = vi.fn();
    const stop = cache.subscribe(listener);
    cache.reloadProducts();
    await settle();
    expect(listener).toHaveBeenCalled();
    expect(cache.products()).toBe(cache.products());
    stop();
    listener.mockClear();
    cache.put(product("p1", "x"));
    expect(listener).not.toHaveBeenCalled();
  });

  it("keep a saved product against a list that was asked for before", async () => {
    const { open, request } = answers<Product[]>();
    const cache = createCache();
    cache.reloadProducts();
    await settle();
    api.listProducts.mockImplementation(request);
    cache.refreshProducts();
    cache.put(product("p1", "saved"));
    cache.drop("p2");
    open[0]!.succeed([product("p3"), product("p2"), product("p1", "old")]);
    await settle();
    expect(cache.products().data!.map(({ title }) => title)).toEqual(["p3", "saved"]);
    expect(cache.product("p2")).toBeNull();

    // A list asked for afterwards knows better.
    cache.refreshProducts();
    open[1]!.succeed([product("p1", "from the other computer")]);
    await settle();
    expect(cache.product("p1")?.title).toBe("from the other computer");
  });

  it("take in a new product at its place", async () => {
    const cache = createCache();
    cache.reloadProducts();
    await settle();
    cache.put(product("p3"));
    expect(cache.products().data!.map(({ id }) => id)).toEqual(["p3", "p2", "p1"]);
  });

  it("do not pass off a single product as the whole list", () => {
    const cache = createCache();
    cache.put(product("p1"));
    expect(cache.product("p1")?.id).toBe("p1");
    expect(cache.products().data).toBeNull();
  });

  it("stay when a refresh fails, and say why until one succeeds", async () => {
    const cache = createCache();
    cache.reloadProducts();
    await settle();
    api.listProducts.mockRejectedValueOnce(new Error("offline"));
    cache.refreshProducts();
    await settle();
    expect(cache.products()).toMatchObject({ data: [{}, {}], error: "offline", refreshing: false });
    cache.refreshProducts();
    await settle();
    expect(cache.products().error).toBeNull();
  });

  it("report no failure while a newer request may still succeed", async () => {
    const { open, request } = answers<Product[]>();
    api.listProducts.mockImplementation(request);
    const cache = createCache();
    cache.visitProducts();
    open[0]!.fail(new Error("offline"));
    await settle();
    expect(cache.products().error).toBeNull();
    open[1]!.succeed([]);
    await settle();
    expect(cache.products()).toEqual({ data: [], error: null, refreshing: false });
  });

  it("ignore an answer from memory that arrives after a fresh one", async () => {
    const { open, request } = answers<Product[]>();
    api.listProducts.mockImplementation(request);
    const cache = createCache();
    cache.visitProducts();
    open[1]!.succeed([product("p1", "new")]);
    await settle();
    open[0]!.succeed([product("p1", "old")]);
    await settle();
    expect(cache.products().data![0]!.title).toBe("new");
  });
});

describe("the sales", () => {
  it("are kept per year, and the newest year is known under its number too", async () => {
    const cache = createCache();
    cache.visitSales(null);
    await settle();
    expect(cache.sales(null).data?.year).toBe(2026);
    expect(cache.sales(2026).data?.year).toBe(2026);
    expect(cache.sales(2025).data).toBeNull();
    api.readSales.mockClear();
    cache.reloadSales(2025);
    await settle();
    expect(api.readSales.mock.calls).toEqual([[2025]]);
    expect(cache.sales(2025).data?.year).toBe(2025);
  });

  it("ask for a fresh report on a visit", async () => {
    const cache = createCache();
    cache.visitSales(2025);
    await settle();
    expect(api.readSales.mock.calls).toEqual([[2025], [2025, { fresh: true }]]);
  });
});
