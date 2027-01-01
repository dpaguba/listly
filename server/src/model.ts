import { z } from "zod";

export const MAX_PHOTOS = 20;

/** "discarded": thrown away without a sale. */
export const ProductStatusSchema = z.enum(["draft", "ready", "published", "sold", "discarded", "archived"]);
export const ListingPlatformSchema = z.enum(["kleinanzeigen", "vinted"]);
/** "failed": nothing was submitted, a retry is safe. "check": it may be online. */
export const ListingStatusSchema = z.enum(["pending", "published", "check", "failed", "sold"]);
export const ConditionSchema = z.enum(["neu", "neuwertig", "sehr_gut", "gut", "in_ordnung", "defekt"]);
export const PriceTypeSchema = z.enum(["vb", "festpreis", "zu_verschenken"]);
export const SalePlatformSchema = z.enum([...ListingPlatformSchema.options, "other"]);

export const ProductPatchSchema = z
  .object({
    title: z.string(),
    status: ProductStatusSchema,
    price_cents: z.number().int().nonnegative().safe().nullable(),
    condition: ConditionSchema.nullable(),
    brand: z.string().nullable(),
    category: z.string().nullable(),
    color: z.string().nullable(),
    size: z.string().nullable(),
    material: z.string().nullable(),
    notes: z.string().nullable(),
  })
  .partial();

export const ListingPatchSchema = z
  .object({
    title: z.string().nullable(),
    description: z.string().nullable(),
    category_path: z.string().nullable(),
    price_type: PriceTypeSchema.nullable(),
    status: ListingStatusSchema,
    external_url: z.string().nullable(),
    error: z.string().nullable(),
    posted_at: z.string().nullable(),
  })
  .partial();

export const SaleSchema = z.object({
  price_cents: z.number().int(),
  sold_at: z.string(),
  platform: SalePlatformSchema,
  sold_by: z.string(),
});

export type ProductStatus = z.infer<typeof ProductStatusSchema>;
export type ListingPlatform = z.infer<typeof ListingPlatformSchema>;
export type ListingStatus = z.infer<typeof ListingStatusSchema>;
export type Condition = z.infer<typeof ConditionSchema>;
export type PriceType = z.infer<typeof PriceTypeSchema>;
export type ProductPatch = z.infer<typeof ProductPatchSchema>;
export type ListingPatch = z.infer<typeof ListingPatchSchema>;
export type Sale = z.infer<typeof SaleSchema>;

/** A sale as stored. Migrated rows and rows edited by hand can lack any part of it. */
export type RecordedSale = { [K in keyof Sale]: Sale[K] | null };

/** A sale as written. A part that is left out stays as it is stored. */
export type SaleUpdate = Partial<Sale>;

export interface Photo {
  /** SHA-256 of what names the photo for good: in Notion the URL without the query, which is a signature
   * that changes on every read, in local storage the file name. */
  key: string;
  name: string;
  /** In Notion a signed link that expires, in local storage a `file:` URL. */
  url: string;
}

export interface Listing {
  id: string;
  product_id: string;
  platform: ListingPlatform;
  title: string | null;
  description: string | null;
  category_path: string | null;
  price_type: PriceType | null;
  status: ListingStatus;
  external_url: string | null;
  error: string | null;
  posted_at: string | null;
  updated_at: string;
}

/** Who is publishing the product right now, since when, and where. */
export interface Claim {
  by: string;
  since: string;
  platform: ListingPlatform;
}

/** A claim as stored. One with missing parts still blocks publishing. */
export type RecordedClaim = { [K in keyof Claim]: Claim[K] | null };

export interface Product {
  /** The page ID in Notion, a random UUID in local storage. */
  id: string;
  /** ID from the old SQLite database, only on migrated products. */
  listly_id: string | null;
  title: string;
  status: ProductStatus;
  price_cents: number | null;
  /** Always "EUR": prices are stored in Notion as euros. */
  currency: string;
  condition: Condition | null;
  brand: string | null;
  category: string | null;
  color: string | null;
  size: string | null;
  material: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  /** Same as sale.sold_at. */
  sold_at: string | null;
  photos: Photo[];
  /** Always both platforms, Kleinanzeigen first. */
  listings: Listing[];
  sale: RecordedSale | null;
  claim: RecordedClaim | null;
}

/** Newest first. Notion keeps only the minute, so the id decides within it: any order, but always the same. */
export function byNewest(a: Product, b: Product): number {
  return b.created_at.localeCompare(a.created_at) || (a.id < b.id ? -1 : 1);
}

export interface NewProduct {
  notes: string | null;
  listlyId?: string;
  createdAt?: string;
  photos: Buffer[];
  fields?: ProductPatch;
  listings?: Partial<Record<ListingPlatform, ListingPatch>>;
  sale?: Partial<Sale>;
}

/** Notion drops seconds, so a time read back can be up to a minute earlier than the one written. */
export interface ProductStore {
  /** Newest first. */
  list(status?: ProductStatus): Promise<Product[]>;
  /** Null when the product does not exist or is in the trash. */
  get(id: string): Promise<Product | null>;
  create(input: NewProduct): Promise<Product>;
  patch(id: string, patch: ProductPatch): Promise<Product>;
  patchListing(id: string, platform: ListingPlatform, patch: ListingPatch): Promise<Product>;
  /** Both at once: either everything is written or nothing. */
  patchWithListings(
    id: string,
    fields: ProductPatch,
    listings: Partial<Record<ListingPlatform, ListingPatch>>,
  ): Promise<Product>;
  /** Appends JPEG photos after the existing ones. */
  addPhotos(id: string, photos: Buffer[]): Promise<Product>;
  /** Also sets the product status to "sold". */
  setSale(id: string, sale: SaleUpdate): Promise<Product>;
  setClaim(id: string, claim: Claim | null): Promise<Product>;
  trash(id: string): Promise<void>;
}
