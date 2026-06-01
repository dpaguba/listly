export type ProductStatus = "draft" | "ready" | "published" | "sold" | "archived";
export type ListingPlatform = "kleinanzeigen" | "vinted";
/** "check": it may be online, a person has to look. */
export type ListingStatus = "pending" | "published" | "check" | "failed" | "sold";
export type PriceType = "vb" | "festpreis" | "zu_verschenken";
export type Condition = "neu" | "neuwertig" | "sehr_gut" | "gut" | "in_ordnung" | "defekt";

export interface Photo {
  key: string;
  name: string;
}

/** Who is publishing the product right now. Rows edited by hand can lack any part. */
export interface Claim {
  by: string | null;
  since: string | null;
  platform: ListingPlatform | null;
}

/** What this computer is doing with a product, or why it could not save the result. */
export interface Progress {
  platform: ListingPlatform;
  /** "waiting": the person has to do something in the browser window. */
  state: "working" | "waiting" | "error";
  text: string;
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

export interface Product {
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
  claim: Claim | null;
  publishing: Progress | null;
  photos: Photo[];
  listings: Listing[];
}

export type ProductPatch = Partial<
  Pick<
    Product,
    "title" | "price_cents" | "condition" | "brand" | "category" | "color" | "size" | "material" | "notes"
  >
>;

export type ListingPatch = Partial<Pick<Listing, "title" | "description" | "category_path" | "price_type">>;

export interface Settings {
  seller_postal_code: string | null;
  seller_city: string | null;
  stop_before_submit: boolean;
  direct_buy: boolean;
}

export interface SettingsAnswer {
  settings: Settings;
  /** Why these are the defaults and not what was saved once. */
  warning: string | null;
  damaged: boolean;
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
  check: "check by hand",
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
