import { createContext, useContext, useState, useSyncExternalStore } from "react";

import { listProducts, messageOf, readSales } from "./api";
import type { Product, SalesReport } from "./types";

/** What a screen shows of something that is read from the server. */
export interface Shown<T> {
  /** The last known state. Null until there is any. */
  data: T | null;
  /** Why it may be out of date. Only a fresh read that succeeds takes it away. */
  error: string | null;
  refreshing: boolean;
  /** When the last fresh read began: nothing shown is older. Null when there was none yet. */
  readAt: number | null;
}

/** What this page has read so far, so that a screen starts with it and is brought up to date behind the
 * scenes. Only for showing: whether something may be done is always decided by the server.
 *
 * "visit" and "refresh" ask the storage. "reload" takes what the server has in memory, which is enough after
 * a change by this computer. */
export interface Cache {
  subscribe(listener: () => void): () => void;
  products(): Shown<Product[]>;
  visitProducts(): void;
  refreshProducts(): void;
  reloadProducts(): void;
  product(id: string): Product | null;
  /** Marks the beginning of a read, for `put`. */
  begin(): number;
  /** A product as it was just saved, or as it was read since `began`. A read that began before a newer
   * list or save is left out. */
  put(product: Product, began?: number): void;
  /** A product that is gone. */
  drop(id: string): void;
  /** Null is the newest year with sales. */
  sales(year: number | null): Shown<SalesReport>;
  visitSales(year: number | null): void;
  refreshSales(year: number | null): void;
  reloadSales(year: number | null): void;
  /** Another year on the same visit. It takes what the server has in memory only if that is fresh. */
  chooseSales(year: number | null): void;
}

const NOTHING = { data: null, error: null, refreshing: false, readAt: null };

export function createCache(): Cache {
  const listeners = new Set<() => void>();
  /** Counts requests and changes, to tell which of two is newer. */
  let moment = 0;

  /** The fresh reads of the resources that the server answers from one list. */
  interface FreshReads {
    /** Whether the last one succeeded and none is running. */
    upToDate: boolean;
    readAt: number | null;
  }

  /** One thing on the server, read by one request or several. */
  function resource<T>(
    read: (fresh: boolean) => Promise<T>,
    take: (answer: T, began: number, fresh: boolean) => T,
    freshReads: FreshReads = { upToDate: false, readAt: null },
  ) {
    let state: Shown<T> = NOTHING;
    let running = 0;
    let freshRunning = false;
    /** Asked for while one was running, which may have missed the reason. */
    let again = false;
    /** The beginning of the newest request that was taken over, of any kind and fresh. */
    let applied = 0;
    let freshApplied = 0;
    /** The newest failure of a request to the server's memory. */
    let failed: { began: number; error: string } | null = null;

    const set = (next: Partial<Shown<T>>) => {
      state = { ...state, ...next };
      for (const listener of [...listeners]) listener();
    };

    const load = async (fresh: boolean) => {
      if (fresh && freshRunning) {
        again = true;
        return;
      }
      const began = ++moment;
      const time = Date.now();
      running += 1;
      if (fresh) {
        freshRunning = true;
        freshReads.upToDate = false;
      }
      set({ refreshing: true });
      let next: Partial<Shown<T>> = {};
      try {
        const answer = await read(fresh);
        if (fresh) {
          freshApplied = began;
          freshReads.upToDate = true;
          freshReads.readAt = time;
          next.error = failed && failed.began > began ? failed.error : null;
        }
        // The server's memory can be older than what a fresh read has brought meanwhile.
        if (fresh || began > applied) {
          applied = Math.max(applied, began);
          next = { ...next, data: take(answer, began, fresh), readAt: freshReads.readAt };
        }
      } catch (error) {
        if (!fresh) failed = { began, error: messageOf(error) };
        // While a fresh read runs, it is the one to tell.
        if (fresh || !freshRunning) next = { error: messageOf(error) };
      }
      running -= 1;
      if (fresh) freshRunning = false;
      const oneMore = fresh && again;
      if (oneMore) again = false;
      set({ ...next, refreshing: running > 0 || oneMore });
      if (oneMore) void load(true);
    };

    return {
      get: () => state,
      set,
      freshSince: () => freshApplied,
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
    (listed, began, fresh) => {
      const all = new Map(listed.map((product) => [product.id, product]));
      for (const [id, { at, product }] of single) {
        if (at < began) {
          // The server's memory knows this product as well, but not when it was read. The time has to
          // stay known, to turn down an older read that is still on its way.
          if (fresh) single.delete(id);
          else single.set(id, { at, product: all.get(id) ?? null });
        } else if (product) all.set(id, product);
        else all.delete(id);
      }
      return newestFirst([...all.values()]);
    },
  );

  function change(id: string, product: Product | null, at = ++moment) {
    if (at < products.freshSince() || at < (single.get(id)?.at ?? 0)) return;
    single.set(id, { at, product });
    const { data } = products.get();
    const others = data?.filter((other) => other.id !== id);
    products.set({ data: others ? newestFirst(product ? [...others, product] : others) : null });
  }

  const salesReads: FreshReads = { upToDate: false, readAt: null };
  const years = new Map<number | null, ReturnType<typeof resource<SalesReport>>>();

  function salesOf(year: number | null) {
    let sales = years.get(year);
    if (!sales) {
      sales = resource<SalesReport>(
        (fresh) => (fresh ? readSales(year ?? undefined, { fresh }) : readSales(year ?? undefined)),
        (report) => {
          if (year === null && report.year !== null) {
            salesOf(report.year).set({ data: report, readAt: salesReads.readAt });
          }
          return report;
        },
        salesReads,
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
    begin: () => ++moment,
    put: (product, began) => change(product.id, product, began),
    drop: (id) => change(id, null),
    sales: (year) => salesOf(year).get(),
    visitSales: (year) => salesOf(year).visit(),
    refreshSales: (year) => salesOf(year).refresh(),
    reloadSales: (year) => salesOf(year).reload(),
    chooseSales(year) {
      const sales = salesOf(year);
      if (salesReads.upToDate && sales.get().error === null) sales.reload();
      else sales.visit();
    },
  };
}

/** As on the server. Several can be created in one minute, which is all Notion keeps, so the id decides
 * then: any order, but always the same. */
function newestFirst(products: Product[]): Product[] {
  return products.sort((a, b) => b.created_at.localeCompare(a.created_at) || (a.id < b.id ? -1 : 1));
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
