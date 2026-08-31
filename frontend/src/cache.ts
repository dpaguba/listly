import { createContext, useContext, useState, useSyncExternalStore } from "react";

import { listProducts, messageOf, readSales } from "./api";
import type { Product, SalesReport } from "./types";

/** What a screen shows of something that is read from the server. */
export interface Shown<T> {
  /** The last known state. Null until there is any. */
  data: T | null;
  /** Why the last attempt to read it failed. */
  error: string | null;
  refreshing: boolean;
}

/** What this page has read so far, so that a screen starts with it and is brought up to date behind the
 * scenes. Only for showing: whether something may be done is always decided by the server.
 *
 * "visit" and "refresh" ask Notion. "reload" takes what the server has in memory, which is enough after
 * a change by this computer. */
export interface Cache {
  subscribe(listener: () => void): () => void;
  products(): Shown<Product[]>;
  visitProducts(): void;
  refreshProducts(): void;
  reloadProducts(): void;
  product(id: string): Product | null;
  /** A product as it was just saved or read. */
  put(product: Product): void;
  /** A product that is gone. */
  drop(id: string): void;
  /** Null is the newest year with sales. */
  sales(year: number | null): Shown<SalesReport>;
  visitSales(year: number | null): void;
  refreshSales(year: number | null): void;
  reloadSales(year: number | null): void;
}

const NOTHING = { data: null, error: null, refreshing: false };

export function createCache(): Cache {
  const listeners = new Set<() => void>();
  /** Counts requests and changes, to tell which of two is newer. */
  let moment = 0;

  /** One thing on the server, read by one request or several. */
  function resource<T>(read: (fresh: boolean) => Promise<T>, take: (answer: T, began: number) => T) {
    let state: Shown<T> = NOTHING;
    let running = 0;
    let freshRunning = false;
    let latest = 0;
    let applied = 0;

    const set = (next: Partial<Shown<T>>) => {
      state = { ...state, ...next };
      for (const listener of [...listeners]) listener();
    };

    const load = async (fresh: boolean) => {
      if (fresh && freshRunning) return;
      const began = (latest = ++moment);
      running += 1;
      if (fresh) freshRunning = true;
      set({ refreshing: true });
      let next: Partial<Shown<T>> = {};
      try {
        const answer = await read(fresh);
        // The server's memory can be older than what a fresh read has brought meanwhile.
        if (fresh || began > applied) {
          applied = began;
          next = { data: take(answer, began), error: null };
        }
      } catch (error) {
        if (began === latest) next = { error: messageOf(error) };
      }
      running -= 1;
      if (fresh) freshRunning = false;
      set({ ...next, refreshing: running > 0 });
    };

    return {
      get: () => state,
      set,
      reload: () => void load(false),
      refresh: () => void load(true),
      visit() {
        if (state.data === null) void load(false);
        void load(true);
      },
    };
  }

  /** Single products as saved or read, and when. Null when it was deleted. */
  const single = new Map<string, { at: number; product: Product | null }>();

  const products = resource<Product[]>(
    (fresh) => listProducts({ fresh }),
    (listed, began) => {
      const all = new Map(listed.map((product) => [product.id, product]));
      for (const [id, { at, product }] of single) {
        if (at < began) single.delete(id);
        else if (product) all.set(id, product);
        else all.delete(id);
      }
      return newestFirst([...all.values()]);
    },
  );

  function change(id: string, product: Product | null) {
    single.set(id, { at: ++moment, product });
    const { data } = products.get();
    const others = data?.filter((other) => other.id !== id);
    products.set({ data: others ? newestFirst(product ? [...others, product] : others) : null });
  }

  const years = new Map<number | null, ReturnType<typeof resource<SalesReport>>>();

  function salesOf(year: number | null) {
    let sales = years.get(year);
    if (!sales) {
      sales = resource<SalesReport>(
        (fresh) => (fresh ? readSales(year ?? undefined, { fresh }) : readSales(year ?? undefined)),
        (report) => {
          if (year === null && report.year !== null) salesOf(report.year).set({ data: report });
          return report;
        },
      );
      years.set(year, sales);
    }
    return sales;
  }

  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    products: products.get,
    visitProducts: products.visit,
    refreshProducts: products.refresh,
    reloadProducts: products.reload,
    product(id) {
      const known = single.get(id);
      return known ? known.product : (products.get().data?.find((product) => product.id === id) ?? null);
    },
    put: (product) => change(product.id, product),
    drop: (id) => change(id, null),
    sales: (year) => salesOf(year).get(),
    visitSales: (year) => salesOf(year).visit(),
    refreshSales: (year) => salesOf(year).refresh(),
    reloadSales: (year) => salesOf(year).reload(),
  };
}

function newestFirst(products: Product[]): Product[] {
  return products.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

const CacheContext = createContext<Cache | null>(null);
export const CacheProvider = CacheContext.Provider;

/** The cache of the page. A screen on its own gets one of its own. */
export function useCache(): Cache {
  const [own] = useState(createCache);
  return useContext(CacheContext) ?? own;
}

export function useProducts(cache: Cache): Shown<Product[]> {
  return useSyncExternalStore(cache.subscribe, cache.products);
}

export function useSales(cache: Cache, year: number | null): Shown<SalesReport> {
  return useSyncExternalStore(cache.subscribe, () => cache.sales(year));
}
