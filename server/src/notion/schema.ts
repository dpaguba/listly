import type { CreateDatabaseParameters } from "@notionhq/client";
import {
  ConditionSchema,
  ListingPlatformSchema,
  ListingStatusSchema,
  PriceTypeSchema,
  ProductStatusSchema,
  SalePlatformSchema,
  type Claim,
  type ListingPatch,
  type ListingPlatform,
  type ProductPatch,
  type Sale,
} from "../model.js";

export type Column =
  | { name: string; kind: "title" | "text" | "euros" | "date" | "url" | "files" }
  | { name: string; kind: "select"; options: readonly string[] };

type Columns<T> = Record<keyof T, Column>;

export const PRODUCT_COLUMNS: Columns<ProductPatch> = {
  title: { name: "Title", kind: "title" },
  status: { name: "Status", kind: "select", options: ProductStatusSchema.options },
  price_cents: { name: "Price", kind: "euros" },
  condition: { name: "Condition", kind: "select", options: ConditionSchema.options },
  brand: { name: "Brand", kind: "text" },
  category: { name: "Category", kind: "text" },
  color: { name: "Color", kind: "text" },
  size: { name: "Size", kind: "text" },
  material: { name: "Material", kind: "text" },
  notes: { name: "Notes", kind: "text" },
};

export const PHOTOS_COLUMN: Column = { name: "Photos", kind: "files" };
export const CREATED_COLUMN: Column = { name: "Created", kind: "date" };
export const LISTLY_ID_COLUMN: Column = { name: "Listly ID", kind: "text" };

const listingColumns = (prefix: string): Columns<ListingPatch> => ({
  title: { name: `${prefix} Title`, kind: "text" },
  description: { name: `${prefix} Description`, kind: "text" },
  category_path: { name: `${prefix} Category`, kind: "text" },
  price_type: { name: `${prefix} Price type`, kind: "select", options: PriceTypeSchema.options },
  status: { name: `${prefix} Status`, kind: "select", options: ListingStatusSchema.options },
  external_url: { name: `${prefix} URL`, kind: "url" },
  error: { name: `${prefix} Error`, kind: "text" },
  posted_at: { name: `${prefix} Published`, kind: "date" },
});

export const LISTING_COLUMNS: Record<ListingPlatform, Columns<ListingPatch>> = {
  kleinanzeigen: listingColumns("KA"),
  vinted: listingColumns("Vinted"),
};

export const SALE_COLUMNS: Columns<Sale> = {
  price_cents: { name: "Sale price", kind: "euros" },
  sold_at: { name: "Sale date", kind: "date" },
  platform: { name: "Sale platform", kind: "select", options: SalePlatformSchema.options },
  sold_by: { name: "Sold by", kind: "text" },
};

export const CLAIM_COLUMNS: Columns<Claim> = {
  by: { name: "Publishing by", kind: "text" },
  since: { name: "Publishing since", kind: "date" },
  platform: { name: "Publishing on", kind: "select", options: ListingPlatformSchema.options },
};

type PropertyConfigs = NonNullable<NonNullable<CreateDatabaseParameters["initial_data_source"]>["properties"]>;

function propertyConfig(column: Column): PropertyConfigs[string] {
  switch (column.kind) {
    case "title":
      return { title: {} };
    case "text":
      return { rich_text: {} };
    case "euros":
      return { number: { format: "euro" } };
    case "date":
      return { date: {} };
    case "url":
      return { url: {} };
    case "files":
      return { files: {} };
    case "select":
      return { select: { options: column.options.map((name) => ({ name })) } };
  }
}

/** Every property of the database, in the form the Notion API takes when creating it. */
export function databaseProperties(): PropertyConfigs {
  const columns = [
    ...Object.values(PRODUCT_COLUMNS),
    PHOTOS_COLUMN,
    ...Object.values(LISTING_COLUMNS.kleinanzeigen),
    ...Object.values(LISTING_COLUMNS.vinted),
    ...Object.values(SALE_COLUMNS),
    ...Object.values(CLAIM_COLUMNS),
    CREATED_COLUMN,
    LISTLY_ID_COLUMN,
  ];
  return Object.fromEntries(columns.map((column) => [column.name, propertyConfig(column)]));
}
