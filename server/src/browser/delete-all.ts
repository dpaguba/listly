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
}

/** The list "Meine Anzeigen". */
export interface AccountPage {
  /** Loads the list again, all pages of it. Throws unless it is certainly complete. */
  list(): Promise<AccountAd[]>;
  /** Removes one ad. Throws when that is not certain. */
  remove(adId: string): Promise<void>;
}

export interface OpenAccount extends AccountPage {
  /** Whether its browser tab is still there. */
  isOpen(): boolean;
}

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

/** Deletes the expected ads one by one, if `typedCount` is their number and they are exactly the
 * ones in the account right now. */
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
  if (!areSameAds(ads, expected.map(({ adId }) => adId))) return { ...result, changed: ads };

  for (const [index, ad] of ads.entries()) {
    if (index > 0) await pause?.();
    if (shouldStop?.()) return { ...result, stopped: true };
    try {
      await page.remove(ad.adId);
      if ((await page.list()).some(({ adId }) => adId === ad.adId)) throw new Error("Kleinanzeigen still shows this ad.");
    } catch (error) {
      const text = `${whatWentWrong(error)} Check this ad by hand on Kleinanzeigen, it may or may not be deleted.`;
      return { ...result, failed: { ad, error: text } };
    }
    deleted.push(ad);
    try {
      await onDeleted?.(ad);
    } catch (error) {
      const text = `This ad is deleted, but its product could not be updated: ${whatWentWrong(error)} Mark it as taken down on its page.`;
      return { ...result, failed: { ad, error: text } };
    }
  }
  return result;
}

export function refuseWrongCount(ads: AccountAd[], typedCount: number): void {
  if (typedCount !== ads.length) throw new RefusedError("This is not the number of ads in the list. Nothing was deleted.");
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
  const linked = products.map((product) => ({ product, adId: adIdOf(kleinanzeigenUrl(product)) }));

  for (const ad of ads) {
    let found = linked.filter(({ adId }) => adId === ad.adId);
    if (found.length === 0) {
      const title = comparable(ad.title);
      const isOnlyAd = ads.filter((other) => comparable(other.title) === title).length === 1;
      found = title && isOnlyAd ? linked.filter(({ product }) => comparable(product.title) === title) : [];
      // Its link says that it belongs to another ad.
      if (found.some(({ adId }) => adId)) found = [];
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
