import type { Storage } from "./storage";

export type ProductStatus = "draft" | "ready" | "published" | "sold" | "discarded" | "archived";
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

export type SalePlatform = ListingPlatform | "other";

/** A sale as stored. Migrated products can lack any part of it. */
export interface Sale {
  price_cents: number | null;
  sold_at: string | null;
  platform: SalePlatform | null;
  sold_by: string | null;
}

/** What is sent to record or correct a sale. Null leaves a part that was never recorded empty. */
interface SaleParts {
  price_cents: number;
  /** YYYY-MM-DD, the day in Berlin. */
  date: string | null;
  platform: SalePlatform | null;
  sold_by: string | null;
}

/** A new sale never replaces one that is there. A correction holds only the parts that were changed. */
export type SaleInput = ({ edit: false } & SaleParts) | ({ edit: true } & Partial<SaleParts>);

export interface SoldItem {
  id: string;
  title: string;
  photo: Photo | null;
  price_cents: number | null;
  /** YYYY-MM-DD */
  date: string | null;
  platform: SalePlatform | null;
  sold_by: string | null;
}

export interface SalesReport {
  /** Years with sales, newest first. */
  years: number[];
  year: number | null;
  months: { month: string; count: number; total_cents: number }[];
  year_total_cents: number;
  year_count: number;
  sales: SoldItem[];
  /** Sales without a date belong to no year. */
  undated: SoldItem[];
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
  sale: Sale | null;
  claim: Claim | null;
  publishing: Progress | null;
  photos: Photo[];
  listings: Listing[];
}

/** An ad in the Kleinanzeigen account, with the product it belongs to. */
export interface AccountAd {
  adId: string;
  title: string;
  /** For example "online", as a text for the person. */
  state: string;
  /** False when the site lets nobody delete it, because it is marked as sold. */
  deletable: boolean;
  product: Pick<Product, "id" | "title" | "status"> | null;
}

/** How far the deletion of Kleinanzeigen ads is. The server keeps it. */
export type DeletionState =
  | { phase: "idle"; error: string | null }
  | { phase: "listing" }
  /** `changed`: it replaces the list that was confirmed, because the account changed. */
  | { phase: "listed"; ads: AccountAd[]; changed: boolean }
  | { phase: "running"; total: number; deleted: number; stopping: boolean }
  | {
      phase: "finished";
      total: number;
      deleted: AccountAd[];
      failed: { ad: AccountAd; error: string } | null;
      stopped: boolean;
      /** Why it ended before the first ad. */
      error: string | null;
    }
  /** The ad of one product, which has its own request. */
  | { phase: "removing"; product: Pick<Product, "id" | "title"> }
  | {
      phase: "removed";
      product: Pick<Product, "id" | "title">;
      /** Null when it was not deleted, or when that is not certain. */
      outcome: "deleted" | null;
      /** Can come with "deleted" too, when saving that failed. */
      error: string | null;
    };

export type ProductPatch = Partial<
  Pick<
    Product,
    "title" | "price_cents" | "condition" | "brand" | "category" | "color" | "size" | "material" | "notes"
  >
> & { status?: "draft" | "ready" | "discarded" };

export type ListingPatch = Partial<Pick<Listing, "title" | "description" | "category_path" | "price_type">>;

export interface Settings {
  seller_postal_code: string | null;
  seller_city: string | null;
  stop_before_submit: boolean;
  direct_buy: boolean;
  private_seller: boolean;
}

/** Who is at this computer, and where the products are kept. */
export interface Me {
  user: string;
  storage: Storage;
}

/** What the first screen sends. With Notion either the page for a new database or an existing one. */
export type SetupChoice =
  | { kind: "local"; user: string }
  | ({ kind: "notion"; user: string; token: string } & ({ page: string } | { dataSourceId: string }));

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

export const PRICE_TYPE_LABELS: Record<PriceType, string> = {
  vb: "VB",
  festpreis: "Festpreis",
  zu_verschenken: "Zu verschenken",
};

export const PLATFORM_LABELS: Record<ListingPlatform, string> = {
  kleinanzeigen: "Kleinanzeigen",
  vinted: "Vinted",
};

export const SALE_PLATFORM_LABELS: Record<SalePlatform, string> = { ...PLATFORM_LABELS, other: "Other" };

export const STATUS_LABELS: Record<ProductStatus, string> = {
  draft: "Draft",
  ready: "Ready",
  published: "Published",
  sold: "Sold",
  discarded: "Thrown away",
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
  { value: "discarded", label: STATUS_LABELS.discarded },
];
