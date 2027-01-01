// Deleting ads of the shared Kleinanzeigen account. Deleted ads cannot be restored, so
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
  /** Runs once after the list was read and before the first ad. If it throws, nothing is deleted. */
  beforeFirst?(): Promise<void>;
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

/** Deletes the chosen ads one by one, if the expected ads are exactly the ones in the account right
 * now and `typedCount` is the number of the chosen ones. */
export async function deleteAll(
  page: AccountPage,
  expected: AccountAd[],
  chosenIds: string[],
  typedCount: number,
  { beforeFirst, onDeleted, shouldStop, pause }: DeleteAllOptions = {},
): Promise<DeleteAllResult> {
  refuseWrongChoice(expected, chosenIds, typedCount);
  const ads = await page.list();
  const deleted: AccountAd[] = [];
  const result = { deleted, failed: null, changed: null, stopped: false };
  if (!areSameAds(ads, idsOf(expected)) || !areSameAds(deletable(ads), idsOf(deletable(expected)))) {
    return { ...result, changed: ads };
  }

  await beforeFirst?.();
  const left = new Set(idsOf(ads));
  const chosen = ads.filter(({ adId }) => chosenIds.includes(adId));
  for (const [index, ad] of chosen.entries()) {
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
      return { ...result, failed: { ad, error: whyNotSaved("This ad is deleted", error) } };
    }
  }
  return result;
}

export function refuseWrongChoice(ads: AccountAd[], chosenIds: string[], typedCount: number): void {
  const refuse = (reason: string) => new RefusedError(`${reason} Nothing was deleted.`);
  if (chosenIds.length === 0) throw new RefusedError("No ad is chosen, so there is nothing to delete.");
  if (new Set(chosenIds).size !== chosenIds.length) throw refuse("An ad is chosen twice.");
  for (const chosenId of chosenIds) {
    const ad = ads.find(({ adId }) => adId === chosenId);
    if (!ad) throw refuse("A chosen ad is not in the list.");
    if (!ad.deletable) throw refuse(`"${ad.title}" cannot be deleted by Listly.`);
  }
  if (typedCount !== chosenIds.length) throw refuse("This is not the number of chosen ads.");
}

/** What is certain about the ad, and what became of its product. */
export function whyNotSaved(certain: string, error: unknown): string {
  if (error instanceof SavedError) return `${certain}. ${error.message}`;
  return `${certain}, but its product could not be updated: ${whatWentWrong(error)} Mark it as taken down on its page.`;
}

export function deletable<Ad extends AccountAd>(ads: Ad[]): Ad[] {
  return ads.filter((ad) => ad.deletable);
}

export function idsOf(ads: AccountAd[]): string[] {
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
      // Its link leads to another ad, or to something that only a person can tell. And once the ad of
      // a sold product is gone, one with the same title is for another item.
      if (found.some(({ product, hasLink }) => hasLink || isSoldAndOffline(product))) found = [];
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

function kleinanzeigenUrl(product: Product): string | null {
  return kleinanzeigenListing(product)?.external_url ?? null;
}

function isSoldAndOffline(product: Product): boolean {
  const status = kleinanzeigenListing(product)?.status;
  return product.status === "sold" && status !== "published" && status !== "check";
}

function kleinanzeigenListing({ listings }: Product) {
  return listings.find(({ platform }) => platform === "kleinanzeigen");
}

function comparable(title: string): string {
  return title.trim().toLowerCase();
}
