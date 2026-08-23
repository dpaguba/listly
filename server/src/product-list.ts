// The product list as the page shows it, kept in memory because reading it from Notion takes a second.
// Only what is shown comes from here. Whatever decides (claims, publishing, sales, deleting, the recovery
// at the start) uses `store`, whose reads always go to Notion.
import type { Product, ProductStore } from "./model.js";

/** Only the first look at a page may be this old. The page asks for a fresh list right away. */
const MAX_AGE_MS = 5 * 60_000;

export interface ProductList {
  /** Newest first. With `fresh` as it is in Notion now, which is also what the next one gets. */
  read(options?: { fresh?: boolean }): Promise<Product[]>;
  /** The same store, every read from Notion. The list learns from what passes through. */
  store: ProductStore;
}

export function createProductList(source: ProductStore, now: () => number = () => performance.now()): ProductList {
  let kept: { products: Map<string, Product>; readAt: number } | null = null;
  let running: Promise<Product[]> | null = null;
  /** Counts beginnings and ends of calls, to tell which answer is the newer one. */
  let moment = 0;
  /** What was learned about single products since the last list. Null when it was deleted. */
  const learned = new Map<string, { at: number; product: Product | null }>();

  function learn(id: string, product: Product | null): void {
    learned.set(id, { at: ++moment, product });
    if (product) kept?.products.set(id, product);
    else kept?.products.delete(id);
  }

  const learnedSince = (id: string, began: number) => (learned.get(id)?.at ?? 0) > began;

  /** The next read has to begin anew, also when one is running. */
  function forget(): void {
    kept = null;
    running = null;
  }

  function readAll(): Promise<Product[]> {
    const began = ++moment;
    const reading: Promise<Product[]> = source.list().then(
      (listed) => {
        const products = new Map(listed.map((product) => [product.id, product]));
        for (const [id, { at, product }] of learned) {
          if (at < began) continue;
          if (product) products.set(id, product);
          else products.delete(id);
        }
        if (running === reading) {
          running = null;
          kept = { products, readAt: now() };
          for (const [id, { at }] of learned) if (at < began) learned.delete(id);
        }
        return newestFirst(products);
      },
      (error) => {
        if (running === reading) running = null;
        throw error;
      },
    );
    return (running = reading);
  }

  async function write<T>(call: () => Promise<T>, id: string | null, resultOf: (answer: T) => Product | null): Promise<T> {
    const began = ++moment;
    let answer: T;
    try {
      answer = await call();
    } catch (error) {
      // It may have been saved all the same.
      forget();
      throw error;
    }
    const product = resultOf(answer);
    const changed = id ?? product!.id;
    // Two answers about one product at the same time do not tell which one Notion has now.
    if (learnedSince(changed, began)) forget();
    learn(changed, product);
    return answer;
  }

  const saved = (product: Product) => product;

  return {
    read({ fresh = false } = {}) {
      if (!fresh && kept && now() - kept.readAt <= MAX_AGE_MS) return Promise.resolve(newestFirst(kept.products));
      return running ?? readAll();
    },

    store: {
      list: (status) => source.list(status),
      async get(id) {
        const began = ++moment;
        const product = await source.get(id);
        if (!learnedSince(id, began)) learn(id, product);
        return product;
      },
      create: (input) => write(() => source.create(input), null, saved),
      patch: (id, patch) => write(() => source.patch(id, patch), id, saved),
      patchListing: (id, platform, patch) => write(() => source.patchListing(id, platform, patch), id, saved),
      patchWithListings: (id, fields, listings) =>
        write(() => source.patchWithListings(id, fields, listings), id, saved),
      addPhotos: (id, photos) => write(() => source.addPhotos(id, photos), id, saved),
      setSale: (id, sale) => write(() => source.setSale(id, sale), id, saved),
      setClaim: (id, claim) => write(() => source.setClaim(id, claim), id, saved),
      trash: (id) => write(() => source.trash(id), id, () => null),
    },
  };
}

function newestFirst(products: Map<string, Product>): Product[] {
  return [...products.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
}
