import type { Claim, Listing, ListingPatch, ListingPlatform, Product, ProductPatch, ProductStore } from "../src/model.js";

export type Write = { listing: ListingPlatform; patch: ListingPatch } | { product: ProductPatch } | { claim: Claim | null };

/** Products in memory. Like Notion it cuts times to the minute and hands out copies. */
export class MemoryStore implements ProductStore {
  readonly products = new Map<string, Product>();
  /** Every write, in order. */
  readonly writes: Write[] = [];
  /** Runs before each write, to fail it or to let the other person act at that moment. */
  beforeWrite: (write: Write) => void = () => {};
  /** Runs after each write. */
  afterWrite: (write: Write) => void = () => {};

  add(product: Product): Product {
    this.products.set(product.id, structuredClone(product));
    return product;
  }

  /** The stored product itself, for the test to look at or to change. */
  row(id = "p1"): Product {
    return this.products.get(id)!;
  }

  listing(platform: ListingPlatform, id = "p1"): Listing {
    return this.row(id).listings.find((listing) => listing.platform === platform)!;
  }

  async list(): Promise<Product[]> {
    return structuredClone([...this.products.values()]);
  }

  async get(id: string): Promise<Product | null> {
    return structuredClone(this.products.get(id) ?? null);
  }

  patch(id: string, patch: ProductPatch): Promise<Product> {
    return this.write(id, { product: patch }, (row) => Object.assign(row, patch));
  }

  patchListing(id: string, platform: ListingPlatform, patch: ListingPatch): Promise<Product> {
    return this.write(id, { listing: platform, patch }, () => Object.assign(this.listing(platform, id), patch));
  }

  async patchWithListings(id: string, fields: ProductPatch, listings: Partial<Record<ListingPlatform, ListingPatch>>) {
    for (const [platform, patch] of Object.entries(listings)) await this.patchListing(id, platform as ListingPlatform, patch);
    return Object.keys(fields).length > 0 ? this.patch(id, fields) : structuredClone(this.row(id));
  }

  setClaim(id: string, claim: Claim | null): Promise<Product> {
    return this.write(id, { claim }, (row) => {
      row.claim = claim && { ...claim, since: claim.since.replace(/:\d\d\.\d{3}Z$/, ":00.000Z") };
    });
  }

  private async write(id: string, write: Write, apply: (row: Product) => void): Promise<Product> {
    this.beforeWrite(write);
    this.writes.push(write);
    apply(this.row(id));
    this.afterWrite(write);
    return structuredClone(this.row(id));
  }

  create = unused;
  addPhotos = unused;
  setSale = unused;
  trash = unused;
}

function unused(): never {
  throw new Error("not part of this fake");
}

export function makeProduct(changes: Partial<Product> = {}, listings: Partial<Record<ListingPlatform, Partial<Listing>>> = {}): Product {
  const id = changes.id ?? "p1";
  const listing = (platform: ListingPlatform): Listing => ({
    id: `${id}-${platform}`,
    product_id: id,
    platform,
    title: "Nike Air Jordan 1",
    description: "Ungetragen, mit Karton.",
    category_path: "Mode & Beauty > Herrenschuhe > Sneaker & Sportschuhe",
    price_type: "festpreis",
    status: "pending",
    external_url: null,
    error: null,
    posted_at: null,
    updated_at: "2026-12-24T10:00:00.000Z",
    ...listings[platform],
  });
  return {
    id,
    listly_id: null,
    title: "Nike Air Jordan 1",
    status: "ready",
    price_cents: 11200,
    currency: "EUR",
    condition: "neu",
    brand: "Nike",
    category: null,
    color: "Rot",
    size: "39",
    material: null,
    notes: null,
    created_at: "2026-12-24T10:00:00.000Z",
    updated_at: "2026-12-24T10:00:00.000Z",
    sold_at: null,
    photos: [{ key: "k1", name: "1.jpg", url: "https://files.test/1" }],
    listings: [listing("kleinanzeigen"), listing("vinted")],
    sale: null,
    claim: null,
    ...changes,
  };
}
