// What becomes of a listing outside of publishing: a person looked at the platform, or its ad was deleted.
import { isDeepStrictEqual } from "node:util";
import { adIdOf, SavedError, whatWentWrong } from "./browser/delete-all.js";
import { isOffline, listingOf, RefusedError } from "./claim.js";
import { PLATFORM_LABELS } from "./labels.js";
import type { ListingPatch, ListingPlatform, Product, ProductStore } from "./model.js";

const NOT_LISTED: ListingPatch = { status: "pending", external_url: null, posted_at: null, error: null };

/** Answers the question of a listing with the status "check". */
export function resolveCheck(
  store: ProductStore,
  product: Product,
  platform: ListingPlatform,
  online: boolean,
): Promise<Product> {
  const { status, posted_at } = listingOf(product, platform);
  if (status !== "check") throw new RefusedError(`There is nothing to check about ${PLATFORM_LABELS[platform]}`);
  refuseClaimed(product, platform);
  if (!online) return notListed(store, product, platform);
  const listing: ListingPatch = { status: "published", posted_at: posted_at ?? new Date().toISOString(), error: null };
  return save(store, product, platform, isOffline(product) ? "published" : null, listing);
}

/** The person removed the listing from the platform, so it can be published again. */
export function takenDown(store: ProductStore, product: Product, platform: ListingPlatform): Promise<Product> {
  if (listingOf(product, platform).status !== "published") {
    throw new RefusedError(`This product is not published on ${PLATFORM_LABELS[platform]}`);
  }
  refuseClaimed(product, platform);
  return notListed(store, product, platform);
}

/** Listly deleted this Kleinanzeigen ad. The product may have changed since it was matched. */
export async function adDeleted(store: ProductStore, productId: string, adId: string): Promise<void> {
  const product = await store.get(productId);
  if (!product || product.status === "sold") return;
  const url = listingOf(product, "kleinanzeigen").external_url;
  if (url?.trim() && adIdOf(url) !== adId) return;
  refuseClaimed(product, "kleinanzeigen");
  await notListed(store, product, "kleinanzeigen");
}

function notListed(store: ProductStore, product: Product, platform: ListingPlatform): Promise<Product> {
  const status = product.status === "published" && !isOnlineBeside(product, platform) ? "ready" : null;
  return save(store, product, platform, status, NOT_LISTED);
}

/** Saves the listing and, unless it is null, the product status. The other person may have changed
 * the product since it was read, and that status has then replaced theirs. So it is read again. */
async function save(
  store: ProductStore,
  before: Product,
  platform: ListingPlatform,
  status: "ready" | "published" | null,
  listing: ListingPatch,
): Promise<Product> {
  const saved = await store.patchWithListings(before.id, status ? { status } : {}, { [platform]: listing });
  if (!status) return saved;
  try {
    const now = await store.get(before.id);
    if (now?.status !== status) return now ?? saved;
    // The sale itself is still there. An old one says nothing, so only a new one counts.
    if (!isDeepStrictEqual(now.sale, before.sale)) return await store.patch(before.id, { status: "sold" });
    if (status === "ready" && isOnlineBeside(now, platform)) return await store.patch(before.id, { status: "published" });
    return now;
  } catch (error) {
    const other = PLATFORM_LABELS[platform === "vinted" ? "kleinanzeigen" : "vinted"];
    throw new SavedError(
      `The product was saved, but Listly could not check it again: ${whatWentWrong(error)} ` +
        `Reload its page and see whether it was sold or is on ${other} meanwhile.`,
    );
  }
}

/** Whether it is, or may be, online on another platform. */
function isOnlineBeside({ listings }: Product, platform: ListingPlatform): boolean {
  return listings.some((each) => each.platform !== platform && ["published", "check"].includes(each.status));
}

function refuseClaimed({ claim }: Product, platform: ListingPlatform): void {
  if (claim && claim.platform !== null && claim.platform !== platform) return;
  if (claim) throw new RefusedError(`This product is being published by ${claim.by ?? "somebody"}. Release it first.`);
}
