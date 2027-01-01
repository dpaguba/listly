// Deleting Kleinanzeigen ads as the page and the terminal see it: first the list, then the choice
// with the typed number, then the run. Or only the ad of one product, without a list to confirm.
// The state is kept here, so that a reloaded page finds it again.
import type { Page } from "playwright";
import type { ListlyBrowser } from "./browser/context.js";
import {
  adIdOf,
  areSameAds,
  deleteAll,
  matchProducts,
  refuseWrongChoice,
  whatWentWrong,
  type AccountAd,
  type OpenAccount,
} from "./browser/delete-all.js";
import { openAccountOn } from "./browser/kleinanzeigen-account.js";
import { jitter } from "./browser/page-actions.js";
import { ClaimedError, listingOf, RefusedError } from "./claim.js";
import type { ProductEvents } from "./events.js";
import { adDeleted } from "./listing-status.js";
import type { ListingStatus, Product, ProductStore } from "./model.js";
import type { OneAtATime } from "./one-at-a-time.js";

export interface ShownAd extends AccountAd {
  /** The product that will be marked as not listed after the deletion. */
  product: Pick<Product, "id" | "title" | "status"> | null;
}

type RemovedProduct = Pick<Product, "id" | "title">;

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
    }
  | { phase: "removing"; product: RemovedProduct }
  | {
      phase: "removed";
      product: RemovedProduct;
      /** Null: not deleted, or not certain. */
      outcome: "deleted" | null;
      /** With an outcome: the ad is deleted, but its product needs a look. */
      error: string | null;
    };

export interface Deletion {
  state(): DeletionState;
  /** Returns the function that ends the subscription. */
  subscribe(listener: (state: DeletionState) => void): () => void;
  /** Reads the list. Resolves once that has begun, the rest shows in the state. */
  load(): Promise<void>;
  /** Deletes the chosen ads of the shown list. `typedCount` is their number, `adIds` is the whole
   * list. Resolves once that has begun. */
  start(typedCount: number, adIds: string[], chosenIds: string[]): Promise<void>;
  /** Deletes the ad that the link of this product leads to. Resolves once that has begun. */
  removeFor(productId: string): Promise<void>;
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

  async function markNotListed(productId: string, adId: string): Promise<void> {
    // Also after an error: a part of it may be saved.
    await adDeleted(store, productId, adId).finally(() => events.emit(productId));
  }

  async function run(shown: ShownAd[], chosenIds: string[], typedCount: number): Promise<DeletionState> {
    const total = chosenIds.length;
    const shownAd = ({ adId }: AccountAd) => shown.find((ad) => ad.adId === adId)!;
    let done = 0;
    try {
      const account = openAccount(await browser.openPage("kleinanzeigen"));
      const { deleted, failed, changed, stopped } = await deleteAll(account, shown, chosenIds, typedCount, {
        pause,
        beforeFirst: () => refuseWhilePublishing(store),
        shouldStop: () => stopping || !account.isOpen(),
        async onDeleted(ad) {
          const { product } = shownAd(ad);
          if (product) await markNotListed(product.id, ad.adId);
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

  async function removeAd(product: RemovedProduct, adId: string): Promise<DeletionState> {
    const removed = (outcome: "deleted" | null, error: string | null): DeletionState => ({
      phase: "removed",
      product,
      outcome,
      error,
    });
    const confirmLink = async () => {
      const linked = linkedAd(await store.get(product.id));
      if (linked.adId !== adId) throw new RefusedError("The link of this product changed meanwhile.");
      return linked;
    };
    try {
      const account = openAccount(await browser.openPage("kleinanzeigen"));
      const ads = await account.list();
      const ad = ads.find((each) => each.adId === adId);
      if (!ad) {
        // No proof that it is offline: the other person may have listed it in their own account.
        const { status } = await confirmLink();
        const button = status === "check" ? "It is not online" : "Taken down";
        return removed(
          null,
          "Listly did not find it in the Kleinanzeigen account signed in on this computer. It may still be online, " +
            `so look at the listing. If it is offline, press "${button}" on the product's page.`,
        );
      }
      if (!ad.deletable) {
        return removed(null, "This ad is marked as sold on Kleinanzeigen, so Listly cannot delete it. Remove it there yourself.");
      }
      const { deleted, failed, changed } = await deleteAll(account, ads, [adId], 1, {
        shouldStop: () => stopping || !account.isOpen(),
        async beforeFirst() {
          await refuseWhilePublishing(store);
          await confirmLink();
        },
        onDeleted: () => markNotListed(product.id, adId),
      });
      if (changed) return removed(null, "The list of ads changed while Listly was reading it. Nothing was deleted. Try again.");
      if (failed) return removed(deleted.length > 0 ? "deleted" : null, failed.error);
      return deleted.length > 0 ? removed("deleted", null) : removed(null, "Listly was stopped before it deleted the ad.");
    } catch (error) {
      // Only what comes before the deletion can throw.
      return removed(null, `${whatWentWrong(error)} Nothing was deleted.`);
    }
  }

  return {
    state: () => state,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    load: () => begin("reading the ads on Kleinanzeigen", { phase: "listing" }, readList),

    async start(typedCount, adIds, chosenIds) {
      if (state.phase === "running" || state.phase === "removing") throw new RefusedError("Listly is already deleting the ads.");
      if (state.phase !== "listed" || !areSameAds(state.ads, adIds)) {
        throw new RefusedError("This is not the latest list of ads. Load the list again.");
      }
      const { ads } = state;
      refuseWrongChoice(ads, chosenIds, typedCount);
      const during: DeletionState = { phase: "running", total: chosenIds.length, deleted: 0, stopping: false };
      await begin("deleting the Kleinanzeigen ads", during, () => run(ads, chosenIds, typedCount));
    },

    async removeFor(productId) {
      const { adId, title } = linkedAd(await store.get(productId));
      const product = { id: productId, title };
      await begin("deleting a Kleinanzeigen ad", { phase: "removing", product }, () => removeAd(product, adId));
    },

    stop() {
      if (state.phase === "removing") throw new RefusedError("Deleting a single ad cannot be stopped. Wait until it is finished.");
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

/** The ad to delete for this product. Only its link tells that, as a title can belong to another ad. */
function linkedAd(product: Product | null): { adId: string; title: string; status: ListingStatus } {
  if (!product) throw new RefusedError("This product no longer exists.");
  refuseClaimed(product);
  const { status, external_url } = listingOf(product, "kleinanzeigen");
  if (status !== "published" && status !== "check") {
    throw new RefusedError("This product is not listed on Kleinanzeigen. If its ad is still there, delete it on the Ads page.");
  }
  const adId = adIdOf(external_url);
  if (!adId) throw new RefusedError("The link of this product does not tell which ad is its own. Delete the ad on the Ads page.");
  return { adId, title: product.title, status };
}

/** The other person may be putting a new ad online at this moment. */
async function refuseWhilePublishing(store: ProductStore): Promise<void> {
  (await store.list()).forEach(refuseClaimed);
}

function refuseClaimed({ claim }: Product): void {
  if (claim && claim.platform !== "vinted") throw new ClaimedError(claim);
}
