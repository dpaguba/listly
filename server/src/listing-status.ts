// What becomes of a listing outside of publishing: a person looked at the platform, or its ad was deleted.
import { adIdOf } from "./browser/delete-all.js";
import { isOffline, listingOf, RefusedError } from "./claim.js";
import { PLATFORM_LABELS } from "./labels.js";
import type { ListingPatch, ListingPlatform, Product, ProductPatch, ProductStore } from "./model.js";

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
  const fields: ProductPatch = isOffline(product) ? { status: "published" } : {};
  const listing: ListingPatch = { status: "published", posted_at: posted_at ?? new Date().toISOString(), error: null };
  return store.patchWithListings(product.id, fields, { [platform]: listing });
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

  if (product.status !== "published") return;
  // Somebody may have put it online elsewhere since it was read, and "ready" has just replaced that.
  const now = await store.get(productId);
  if (now?.status === "ready" && isOnlineBeside(now, "kleinanzeigen")) await store.patch(productId, { status: "published" });
}

function notListed(store: ProductStore, product: Product, platform: ListingPlatform): Promise<Product> {
  const fields: ProductPatch = product.status === "published" && !isOnlineBeside(product, platform) ? { status: "ready" } : {};
  return store.patchWithListings(product.id, fields, { [platform]: NOT_LISTED });
}

/** Whether it is, or may be, online on another platform. */
function isOnlineBeside({ listings }: Product, platform: ListingPlatform): boolean {
  return listings.some((each) => each.platform !== platform && ["published", "check"].includes(each.status));
}

function refuseClaimed({ claim }: Product, platform: ListingPlatform): void {
  if (claim && claim.platform !== null && claim.platform !== platform) return;
  if (claim) throw new RefusedError(`This product is being published by ${claim.by ?? "somebody"}. Release it first.`);
}
