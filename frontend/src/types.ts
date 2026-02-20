export type ProductStatus = "draft" | "ready" | "published" | "sold" | "archived";
export type ListingPlatform = "kleinanzeigen" | "vinted";
export type ListingStatus = "pending" | "published" | "failed" | "sold";
export type PriceType = "vb" | "festpreis" | "zu_verschenken";
export type Condition = "neu" | "neuwertig" | "sehr_gut" | "gut" | "in_ordnung" | "defekt";

export interface Photo {
  id: string;
  product_id: string;
  filename: string;
  position: number;
  width: number | null;
  height: number | null;
  created_at: string;
  path: string;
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

/** A row of the products table, with nothing joined onto it. */
export interface ProductRow {
  id: string;
  title: string;
  status: ProductStatus;
  price_cents: number | null;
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
  sold_at: string | null;
}

/** A product with its photos and its two listings, which is what the screens
 * render. Anything typed as this must actually carry the arrays. */
export interface Product extends ProductRow {
  photos: Photo[];
  listings: Listing[];
}

export interface ProductPatch {
  title?: string;
  status?: ProductStatus;
  currency?: string;
  price_cents?: number | null;
  condition?: Condition | null;
  brand?: string | null;
  category?: string | null;
  color?: string | null;
  size?: string | null;
  material?: string | null;
  notes?: string | null;
}

export interface ListingPatch {
  title?: string | null;
  description?: string | null;
  category_path?: string | null;
  price_type?: PriceType | null;
  status?: ListingStatus;
  external_url?: string | null;
  error?: string | null;
  posted_at?: string | null;
}

export interface Settings {
  seller_postal_code: string | null;
  seller_city: string | null;
  default_currency: string;
}

export interface CategoryNode {
  name: string;
  id?: number | string;
  path: string;
  children?: CategoryNode[];
}

export interface CategoryTree {
  platform: ListingPlatform;
  scrapedAt: string;
  roots: CategoryNode[];
}

export interface PostOutcome {
  url: string | null;
  auto_submitted: boolean;
}

export interface PromptForProduct {
  prompt: string;
  photo_count: number;
}

/** German option text the platforms themselves use. Content, not interface. */
export const CONDITION_LABELS: Record<Condition, string> = {
  neu: "Neu",
  neuwertig: "Neuwertig",
  sehr_gut: "Sehr gut",
  gut: "Gut",
  in_ordnung: "In Ordnung",
  defekt: "Defekt",
};

export const PLATFORM_LABELS: Record<ListingPlatform, string> = {
  kleinanzeigen: "Kleinanzeigen",
  vinted: "Vinted",
};

export const STATUS_LABELS: Record<ProductStatus, string> = {
  draft: "Draft",
  ready: "Ready",
  published: "Published",
  sold: "Sold",
  archived: "Archived",
};

export const LISTING_STATUS_LABELS: Record<ListingStatus, string> = {
  pending: "waiting",
  published: "published",
  failed: "failed",
  sold: "sold",
};

export const STATUS_FILTERS: { value: ProductStatus | ""; label: string }[] = [
  { value: "", label: "All" },
  { value: "draft", label: STATUS_LABELS.draft },
  { value: "ready", label: STATUS_LABELS.ready },
  { value: "published", label: STATUS_LABELS.published },
  { value: "sold", label: STATUS_LABELS.sold },
];
