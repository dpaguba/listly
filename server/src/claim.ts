// The mark "I am publishing this" on a product. Two people share one account and Notion has no
// locks, so the mark is read again after writing it and once more right before the submit.
import { PLATFORM_LABELS } from "./labels.js";
import type { ListingPatch, ListingPlatform, Product, ProductStore, RecordedClaim } from "./model.js";

/** Listly will not do this now, and nothing was changed. The text is for the person. */
export class RefusedError extends Error {}

export class ClaimedError extends RefusedError {
  readonly by: string | null;
  readonly since: string | null;

  constructor({ by, since, platform }: RecordedClaim) {
    const where = platform ? ` on ${PLATFORM_LABELS[platform]}` : "";
    super(`This product is being published${where} by ${by ?? "somebody"}. Wait until that is finished, or release it.`);
    this.by = by;
    this.since = since;
  }
}

export class AlreadyOnlineError extends RefusedError {
  constructor(product: Product, platform: ListingPlatform) {
    const { status } = listingOf(product, platform);
    super(
      status === "check"
        ? `This product may already be on ${PLATFORM_LABELS[platform]}. Look there first and answer the question on this page.`
        : `This product is already ${status} on ${PLATFORM_LABELS[platform]}.`,
    );
  }
}

export function listingOf(product: Product, platform: ListingPlatform) {
  return product.listings.find((listing) => listing.platform === platform)!;
}

/** Notion cuts the time to the minute, so only the name and the platform tell whose claim it is. */
export function isClaimOf(product: Product, user: string, platform: ListingPlatform): boolean {
  return product.claim?.by === user && product.claim.platform === platform;
}

/** Marks the product as being published by this user. Returns it as read after that. */
export async function acquire(store: ProductStore, id: string, platform: ListingPlatform, user: string): Promise<Product> {
  const before = await read(store, id);
  refuseOnline(before, platform);
  if (before.claim) throw new ClaimedError(before.claim);

  try {
    await store.setClaim(id, { by: user, since: new Date().toISOString(), platform });
    const product = await read(store, id);
    if (!isClaimOf(product, user, platform)) throw lost(product);
    refuseOnline(product, platform);
    return product;
  } catch (error) {
    // Nothing was opened yet. If this fails too, the claim stays and the person can release it.
    await releaseOwn(store, id, platform, user).catch(() => {});
    throw error;
  }
}

/** Throws unless the claim is still there and the listing is still not online. */
export async function confirmStillMine(
  store: ProductStore,
  id: string,
  user: string,
  platform: ListingPlatform,
): Promise<void> {
  const product = await read(store, id);
  if (!isClaimOf(product, user, platform)) throw lost(product);
  refuseOnline(product, platform);
}

/** Removes the claim unless it belongs to somebody else by now. */
export async function releaseOwn(store: ProductStore, id: string, platform: ListingPlatform, user: string): Promise<void> {
  const product = await store.get(id);
  if (product && isClaimOf(product, user, platform)) await store.setClaim(id, null);
}

/** Ends a claim nobody is working on any more. How far its publish got is not known, so a person
 * has to look at the listing. The claim goes last: until then the product stays blocked. */
export async function settleClaim(store: ProductStore, product: Product): Promise<Product> {
  const claimed = product.listings.filter(({ platform }) => !product.claim?.platform || platform === product.claim.platform);
  const unknown = claimed.filter(({ status }) => status !== "published" && status !== "sold");
  const online = claimed.some(({ status }) => status === "published");

  const listings: Partial<Record<ListingPlatform, ListingPatch>> = {};
  for (const { platform } of unknown) {
    listings[platform] = {
      status: "check",
      error: `Publishing was interrupted. Look on ${PLATFORM_LABELS[platform]} whether the listing is there.`,
    };
  }
  const fields = online && isOffline(product) ? { status: "published" as const } : {};
  if (unknown.length > 0 || fields.status) await store.patchWithListings(product.id, fields, listings);
  return store.setClaim(product.id, null);
}

/** Whether going online changes the product status. A sale is never undone by it. */
export function isOffline({ status }: Product): boolean {
  return status !== "published" && status !== "sold";
}

async function read(store: ProductStore, id: string): Promise<Product> {
  const product = await store.get(id);
  if (!product) throw new RefusedError("This product no longer exists");
  return product;
}

function refuseOnline(product: Product, platform: ListingPlatform): void {
  const { status } = listingOf(product, platform);
  if (status === "published" || status === "check" || status === "sold") throw new AlreadyOnlineError(product, platform);
}

function lost(product: Product): RefusedError {
  return product.claim
    ? new ClaimedError(product.claim)
    : new RefusedError("Somebody released this product, so publishing was stopped. Nothing was submitted.");
}
