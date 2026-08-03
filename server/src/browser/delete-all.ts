// Deleting every ad of the shared Kleinanzeigen account. Deleted ads cannot be restored, so
// whatever is in doubt stops the run.
import { RefusedError } from "../claim.js";
import { firstLine } from "../messages.js";
import type { Product } from "../model.js";

export interface AccountAd {
  adId: string;
  title: string;
  /** As a person reads it, for example "online". */
  state: string;
  /** False for an ad that is marked as sold: the site shows no delete button for it. */
  deletable: boolean;
}

/** The list "Meine Anzeigen". */
export interface AccountPage {
  /** Loads the list again, all pages of it. Throws unless it is certainly complete. */
  list(): Promise<AccountAd[]>;
  /** Removes one ad. Throws when that is not certain, and a NotDeletedError when nothing was clicked. */
  remove(adId: string): Promise<void>;
}

export interface OpenAccount extends AccountPage {
  /** Whether its browser tab is still there. */
  isOpen(): boolean;
}

/** The ad was not touched. */
export class NotDeletedError extends Error {}

/** What was to be saved is saved, and only the look at the product after it failed. */
export class SavedError extends Error {}

export interface DeleteAllOptions {
  /** Runs right after an ad is certainly gone and before the next one. */
  onDeleted?(ad: AccountAd): Promise<void>;
  /** Asked before each ad. */
  shouldStop?(): boolean;
  /** Runs between two ads. */
  pause?(): Promise<void>;
}

export interface DeleteAllResult {
  deleted: AccountAd[];
  /** Where it stopped. The ad is also in `deleted` when only its product could not be saved. */
  failed: { ad: AccountAd; error: string } | null;
  /** The list as it is now, when it is not the expected one. Nothing was deleted then. */
  changed: AccountAd[] | null;
  stopped: boolean;
}

/** Deletes the expected ads one by one, if they are exactly the ones in the account right now and
 * `typedCount` is the number of those that can be deleted. */
export async function deleteAll(
  page: AccountPage,
  expected: AccountAd[],
  typedCount: number,
  { onDeleted, shouldStop, pause }: DeleteAllOptions = {},
): Promise<DeleteAllResult> {
  refuseWrongCount(expected, typedCount);
  const ads = await page.list();
  const deleted: AccountAd[] = [];
  const result = { deleted, failed: null, changed: null, stopped: false };
  if (!areSameAds(ads, idsOf(expected)) || !areSameAds(deletable(ads), idsOf(deletable(expected)))) {
    return { ...result, changed: ads };
  }

  const left = new Set(idsOf(ads));
  for (const [index, ad] of deletable(ads).entries()) {
    if (index > 0) await pause?.();
    if (shouldStop?.()) return { ...result, stopped: true };
    try {
      await page.remove(ad.adId);
      const now = new Set(idsOf(await page.list()));
      if (now.has(ad.adId)) throw new Error("Kleinanzeigen still shows this ad.");
      left.delete(ad.adId);
      // Such a list proves nothing about this ad either.
      if ([...left].some((adId) => !now.has(adId))) throw new Error("In the new list other ads are missing too.");
    } catch (error) {
      const advice =
        error instanceof NotDeletedError
          ? "Listly did not delete this ad."
          : `Check this ad by hand on Kleinanzeigen, it may or may not be deleted. If it is gone, press "Taken down" on the product's page.`;
      return { ...result, failed: { ad, error: `${whatWentWrong(error)} ${advice}` } };
    }
    deleted.push(ad);
    try {
      await onDeleted?.(ad);
    } catch (error) {
      const text =
        error instanceof SavedError
          ? `This ad is deleted. ${error.message}`
          : `This ad is deleted, but its product could not be updated: ${whatWentWrong(error)} Mark it as taken down on its page.`;
      return { ...result, failed: { ad, error: text } };
    }
  }
  return result;
}

export function refuseWrongCount(ads: AccountAd[], typedCount: number): void {
  if (typedCount !== deletable(ads).length) throw new RefusedError("This is not the number of ads in the list. Nothing was deleted.");
}

export function deletable<Ad extends AccountAd>(ads: Ad[]): Ad[] {
  return ads.filter((ad) => ad.deletable);
}

function idsOf(ads: AccountAd[]): string[] {
  return ads.map(({ adId }) => adId);
}

export function areSameAds(ads: AccountAd[], adIds: string[]): boolean {
  const wanted = new Set(adIds);
  return ads.length === adIds.length && wanted.size === adIds.length && ads.every(({ adId }) => wanted.has(adId));
}

/** An error as a sentence for the person. */
export function whatWentWrong(error: unknown): string {
  const text = firstLine(error as Error);
  if (/has been closed/i.test(text)) return "The browser window was closed.";
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

/** Finds the product of each ad: by the ad ID in its link, then by a title that only one ad and one
 * product have. What is not certain stays unmatched. */
export function matchProducts(
  ads: AccountAd[],
  products: Product[],
): { matched: { ad: AccountAd; productId: string }[]; unmatched: AccountAd[] } {
  const matched: { ad: AccountAd; productId: string }[] = [];
  const unmatched: AccountAd[] = [];
  const linked = products.map((product) => {
    const url = kleinanzeigenUrl(product);
    return { product, hasLink: Boolean(url?.trim()), adId: adIdOf(url) };
  });

  for (const ad of ads) {
    let found = linked.filter(({ adId }) => adId === ad.adId);
    if (found.length === 0) {
      const title = comparable(ad.title);
      const isOnlyAd = ads.filter((other) => comparable(other.title) === title).length === 1;
      found = title && isOnlyAd ? linked.filter(({ product }) => comparable(product.title) === title) : [];
      // Its link leads to another ad, or to something that only a person can tell.
      if (found.some(({ hasLink }) => hasLink)) found = [];
    }
    if (found.length === 1) matched.push({ ad, productId: found[0]!.product.id });
    else unmatched.push(ad);
  }
  return { matched, unmatched };
}

/** The ID of the ad a Kleinanzeigen link leads to. */
export function adIdOf(url: string | null): string | null {
  if (!url || !URL.canParse(url)) return null;
  const { hostname, pathname, searchParams } = new URL(url);
  if (!/(^|\.)kleinanzeigen\.de$/.test(hostname)) return null;
  // The last part is "<ad>" or "<ad>-<category>-<place>".
  const inPath = /^\/s-anzeige\/(?:[^/]*\/)?(\d+)(?:-\d+)*\/?$/.exec(pathname)?.[1];
  return inPath ?? /^\d+$/.exec(searchParams.get("adId") ?? "")?.[0] ?? null;
}

function kleinanzeigenUrl({ listings }: Product): string | null {
  return listings.find(({ platform }) => platform === "kleinanzeigen")?.external_url ?? null;
}

function comparable(title: string): string {
  return title.trim().toLowerCase();
}
