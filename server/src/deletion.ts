// Deleting all Kleinanzeigen ads as the page and the terminal see it: first the list, then the
// typed number, then the run. The state is kept here, so that a reloaded page finds it again.
import type { Page } from "playwright";
import type { ListlyBrowser } from "./browser/context.js";
import {
  areSameAds,
  deletable,
  deleteAll,
  matchProducts,
  refuseWrongCount,
  whatWentWrong,
  type AccountAd,
  type OpenAccount,
} from "./browser/delete-all.js";
import { openAccountOn } from "./browser/kleinanzeigen-account.js";
import { jitter } from "./browser/page-actions.js";
import { ClaimedError, RefusedError } from "./claim.js";
import type { ProductEvents } from "./events.js";
import { adDeleted } from "./listing-status.js";
import type { Product, ProductStore } from "./model.js";
import type { OneAtATime } from "./one-at-a-time.js";

export interface ShownAd extends AccountAd {
  /** The product that will be marked as not listed after the deletion, unless it is sold. */
  product: Pick<Product, "id" | "title" | "status"> | null;
}

export type DeletionState =
  /** With an error: the list could not be read. */
  | { phase: "idle"; error: string | null }
  | { phase: "listing" }
  /** `changed`: this list replaces one that was confirmed but no longer right. */
  | { phase: "listed"; ads: ShownAd[]; changed: boolean }
  | { phase: "running"; total: number; deleted: number; stopping: boolean }
  | {
      phase: "finished";
      total: number;
      deleted: ShownAd[];
      failed: { ad: ShownAd; error: string } | null;
      stopped: boolean;
      /** Why it ended before the first ad. */
      error: string | null;
    };

export interface Deletion {
  state(): DeletionState;
  /** Returns the function that ends the subscription. */
  subscribe(listener: (state: DeletionState) => void): () => void;
  /** Reads the list. Resolves once that has begun, the rest shows in the state. */
  load(): Promise<void>;
  /** Deletes the ads of the shown list that can be deleted. `typedCount` is their number, `adIds` is
   * the whole list. Resolves once that has begun. */
  start(typedCount: number, adIds: string[]): Promise<void>;
  /** Ends the run before the next ad. */
  stop(): void;
  /** Forgets the list or the result. */
  dismiss(): void;
  /** Resolves when nothing is going on. */
  finished(): Promise<void>;
  /** For the end of the process: the ad being deleted is finished and saved first. */
  shutdown(): Promise<void>;
}

export interface DeletionDeps {
  store: ProductStore;
  browser: Pick<ListlyBrowser, "openPage" | "close">;
  work: OneAtATime;
  events: Pick<ProductEvents, "emit">;
  openAccount?: (page: Page) => OpenAccount;
  pause?: () => Promise<void>;
}

export function createDeletion(deps: DeletionDeps): Deletion {
  const { store, browser, work, events, openAccount = openAccountOn, pause = () => jitter(4_000, 9_000) } = deps;
  const listeners = new Set<(state: DeletionState) => void>();
  let state: DeletionState = { phase: "idle", error: null };
  let running: Promise<void> = Promise.resolve();
  let busy = false;
  let stopping = false;
  /** Listly itself ends, so nothing new begins. */
  let closing = false;

  function show(next: DeletionState): void {
    state = next;
    for (const listener of listeners) listener(state);
  }

  /** Does the job in the background and shows what it returns. If it is refused, the state stays. */
  async function begin(what: string, during: DeletionState, job: () => Promise<DeletionState>): Promise<void> {
    const end = work.begin(what);
    busy = true;
    try {
      await refuseWhilePublishing(store);
      if (closing) throw new RefusedError("Listly is stopping");
    } catch (error) {
      busy = false;
      end();
      throw error;
    }
    stopping = false;
    show(during);
    running = job().then(async (result) => {
      await browser.close().catch(() => {});
      busy = false;
      end();
      show(result);
    });
  }

  async function withProducts(ads: AccountAd[]): Promise<ShownAd[]> {
    const products = await store.list();
    const { matched } = matchProducts(ads, products);
    return ads.map((ad) => {
      const productId = matched.find((match) => match.ad === ad)?.productId;
      const product = products.find(({ id }) => id === productId);
      return { ...ad, product: product ? { id: product.id, title: product.title, status: product.status } : null };
    });
  }

  async function readList(): Promise<DeletionState> {
    try {
      const account = openAccount(await browser.openPage("kleinanzeigen"));
      return { phase: "listed", ads: await withProducts(await account.list()), changed: false };
    } catch (error) {
      return { phase: "idle", error: whatWentWrong(error) };
    }
  }

  async function run(shown: ShownAd[], typedCount: number): Promise<DeletionState> {
    const total = deletable(shown).length;
    const shownAd = ({ adId }: AccountAd) => shown.find((ad) => ad.adId === adId)!;
    let done = 0;
    try {
      const account = openAccount(await browser.openPage("kleinanzeigen"));
      const { deleted, failed, changed, stopped } = await deleteAll(account, shown, typedCount, {
        pause,
        shouldStop: () => stopping || !account.isOpen(),
        async onDeleted(ad) {
          const { product } = shownAd(ad);
          if (product) {
            // Also after an error: a part of it may be saved.
            await adDeleted(store, product.id, ad.adId).finally(() => events.emit(product.id));
          }
          done += 1;
          show({ phase: "running", total, deleted: done, stopping });
        },
      });
      if (changed) return { phase: "listed", ads: await withProducts(changed), changed: true };
      return {
        phase: "finished",
        total,
        deleted: deleted.map(shownAd),
        failed: failed && { ...failed, ad: shownAd(failed.ad) },
        stopped,
        error: null,
      };
    } catch (error) {
      // Only what comes before the first ad can throw.
      return { phase: "finished", total, deleted: [], failed: null, stopped: false, error: whatWentWrong(error) };
    }
  }

  return {
    state: () => state,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    load: () => begin("reading the ads on Kleinanzeigen", { phase: "listing" }, readList),

    async start(typedCount, adIds) {
      if (state.phase === "running") throw new RefusedError("Listly is already deleting the ads.");
      if (state.phase !== "listed" || !areSameAds(state.ads, adIds)) {
        throw new RefusedError("This is not the latest list of ads. Load the list again.");
      }
      const { ads } = state;
      const total = deletable(ads).length;
      if (total === 0) throw new RefusedError("There is nothing to delete.");
      refuseWrongCount(ads, typedCount);
      const during: DeletionState = { phase: "running", total, deleted: 0, stopping: false };
      await begin("deleting the Kleinanzeigen ads", during, () => run(ads, typedCount));
    },

    stop() {
      if (state.phase !== "running") throw new RefusedError("Nothing is being deleted right now.");
      stopping = true;
      show({ ...state, stopping });
    },

    dismiss() {
      if (busy) {
        throw new RefusedError("Listly is still busy with the ads. Wait until that is finished, or stop it.");
      }
      show({ phase: "idle", error: null });
    },

    finished: () => running,

    async shutdown() {
      closing = stopping = true;
      if (state.phase === "listing") await browser.close();
      await running;
    },
  };
}

/** The other person may be putting a new ad online at this moment. */
async function refuseWhilePublishing(store: ProductStore): Promise<void> {
  for (const { claim } of await store.list()) {
    if (claim && claim.platform !== "vinted") throw new ClaimedError(claim);
  }
}
