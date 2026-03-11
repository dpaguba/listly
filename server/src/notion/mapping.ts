import { createHash } from "node:crypto";
import type { CreatePageParameters, PageObjectResponse } from "@notionhq/client";
import type { z } from "zod";
import {
  ConditionSchema,
  ListingPlatformSchema,
  ListingStatusSchema,
  PriceTypeSchema,
  ProductStatusSchema,
  SalePlatformSchema,
  type Claim,
  type Listing,
  type ListingPatch,
  type ListingPlatform,
  type ListingStatus,
  type Photo,
  type Product,
  type ProductPatch,
  type RecordedClaim,
  type RecordedSale,
  type Sale,
} from "../model.js";
import {
  CLAIM_COLUMNS,
  CREATED_COLUMN,
  LISTING_COLUMNS,
  LISTLY_ID_COLUMN,
  PHOTOS_COLUMN,
  PRODUCT_COLUMNS,
  SALE_COLUMNS,
  type Column,
} from "./schema.js";

/** Notion rejects a rich text item longer than this. */
const MAX_CHUNK = 2000;

export type Properties = NonNullable<CreatePageParameters["properties"]>;
export type FileEntry = Extract<PageObjectResponse["properties"][string], { type: "files" }>["files"][number];

type Value = string | number | null;

/** The parts of a product to write. Whatever is left out or undefined is not sent. */
export interface Changes {
  fields?: ProductPatch;
  listings?: Partial<Record<ListingPlatform, ListingPatch>>;
  sale?: Partial<Sale>;
  claim?: Claim | null;
  listlyId?: string;
  createdAt?: string;
}

function textItems(text: string): { text: { content: string } }[] {
  const items = [];
  for (let start = 0; start < text.length; ) {
    let end = Math.min(start + MAX_CHUNK, text.length);
    // Do not cut between the two halves of an emoji.
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1]!)) end--;
    items.push({ text: { content: text.slice(start, end) } });
    start = end;
  }
  return items;
}

function toProperty(column: Column, value: Value): Properties[string] {
  const text = value === null ? "" : String(value);
  switch (column.kind) {
    case "title":
      return { title: textItems(text) };
    case "text":
      return { rich_text: textItems(text) };
    case "euros":
      return { number: value === null ? null : Number(value) / 100 };
    case "select":
      return { select: text ? { name: text } : null };
    case "date":
      return { date: text ? { start: text } : null };
    case "url":
      return { url: text || null };
    case "files":
      throw new Error(`${column.name} is written by the store, not as a plain value`);
  }
}

function toColumns<K extends string>(columns: Record<K, Column>, values: Partial<Record<K, Value>>): Properties {
  const properties: Properties = {};
  for (const key of Object.keys(columns) as K[]) {
    const value = values[key];
    if (value !== undefined) properties[columns[key].name] = toProperty(columns[key], value);
  }
  return properties;
}

export function toProperties(changes: Changes): Properties {
  const { fields = {}, listings = {}, sale = {}, claim, listlyId, createdAt } = changes;
  return {
    ...toColumns(PRODUCT_COLUMNS, fields),
    ...toColumns(LISTING_COLUMNS.kleinanzeigen, listings.kleinanzeigen ?? {}),
    ...toColumns(LISTING_COLUMNS.vinted, listings.vinted ?? {}),
    ...toColumns(SALE_COLUMNS, sale),
    ...toColumns(CLAIM_COLUMNS, claim === null ? { by: null, since: null, platform: null } : (claim ?? {})),
    ...toColumns({ listlyId: LISTLY_ID_COLUMN, createdAt: CREATED_COLUMN }, { listlyId, createdAt }),
  };
}

/** Notion writes UTC as "+00:00". A date without a time stays as it is. */
function normalizeDate(date: string): string {
  return date.includes("T") ? new Date(date).toISOString() : date;
}

function readText(page: PageObjectResponse, column: Column): string | null {
  const property = page.properties[column.name];
  switch (property?.type) {
    case "title":
      return property.title.map((item) => item.plain_text).join("") || null;
    case "rich_text":
      return property.rich_text.map((item) => item.plain_text).join("") || null;
    case "select":
      return property.select?.name ?? null;
    case "date":
      return property.date ? normalizeDate(property.date.start) : null;
    case "url":
      return property.url || null;
    default:
      return null;
  }
}

function readCents(page: PageObjectResponse, column: Column): number | null {
  const property = page.properties[column.name];
  return property?.type === "number" && property.number !== null ? Math.round(property.number * 100) : null;
}

/** Null when the select is empty or holds an option somebody added by hand. */
function readOption<T extends z.ZodTypeAny>(page: PageObjectResponse, column: Column, schema: T): z.infer<T> | null {
  return schema.safeParse(readText(page, column)).data ?? null;
}

export function readFiles(page: PageObjectResponse): FileEntry[] {
  const property = page.properties[PHOTOS_COLUMN.name];
  return property?.type === "files" ? property.files : [];
}

function toPhoto(entry: FileEntry): Photo {
  const url = entry.type === "file" ? entry.file.url : entry.external.url;
  const urlPath = URL.canParse(url) ? new URL(url).pathname : url;
  return { key: createHash("sha256").update(urlPath).digest("hex"), name: entry.name, url };
}

/** An option somebody added by hand may mean "online", so it must not look publishable. */
function readListingStatus(page: PageObjectResponse, column: Column): ListingStatus {
  if (readText(page, column) === null) return "pending";
  return readOption(page, column, ListingStatusSchema) ?? "check";
}

function readListing(page: PageObjectResponse, platform: ListingPlatform): Listing {
  const columns = LISTING_COLUMNS[platform];
  return {
    id: `${page.id}:${platform}`,
    product_id: page.id,
    platform,
    title: readText(page, columns.title),
    description: readText(page, columns.description),
    category_path: readText(page, columns.category_path),
    price_type: readOption(page, columns.price_type, PriceTypeSchema),
    status: readListingStatus(page, columns.status),
    external_url: readText(page, columns.external_url),
    error: readText(page, columns.error),
    posted_at: readText(page, columns.posted_at),
    updated_at: page.last_edited_time,
  };
}

function readSale(page: PageObjectResponse): RecordedSale | null {
  const sale = {
    price_cents: readCents(page, SALE_COLUMNS.price_cents),
    sold_at: readText(page, SALE_COLUMNS.sold_at),
    platform: readOption(page, SALE_COLUMNS.platform, SalePlatformSchema),
    sold_by: readText(page, SALE_COLUMNS.sold_by),
  };
  return sale.price_cents === null && sale.sold_at === null ? null : sale;
}

function readClaim(page: PageObjectResponse): RecordedClaim | null {
  // Any filled part counts: ignoring half a claim could post the product twice.
  if (Object.values(CLAIM_COLUMNS).every((column) => readText(page, column) === null)) return null;
  return {
    by: readText(page, CLAIM_COLUMNS.by),
    since: readText(page, CLAIM_COLUMNS.since),
    platform: readOption(page, CLAIM_COLUMNS.platform, ListingPlatformSchema),
  };
}

export function fromPage(page: PageObjectResponse): Product {
  const sale = readSale(page);
  return {
    id: page.id,
    listly_id: readText(page, LISTLY_ID_COLUMN),
    title: readText(page, PRODUCT_COLUMNS.title) ?? "",
    status: readOption(page, PRODUCT_COLUMNS.status, ProductStatusSchema) ?? "draft",
    price_cents: readCents(page, PRODUCT_COLUMNS.price_cents),
    currency: "EUR",
    condition: readOption(page, PRODUCT_COLUMNS.condition, ConditionSchema),
    brand: readText(page, PRODUCT_COLUMNS.brand),
    category: readText(page, PRODUCT_COLUMNS.category),
    color: readText(page, PRODUCT_COLUMNS.color),
    size: readText(page, PRODUCT_COLUMNS.size),
    material: readText(page, PRODUCT_COLUMNS.material),
    notes: readText(page, PRODUCT_COLUMNS.notes),
    created_at: readText(page, CREATED_COLUMN) ?? page.created_time,
    updated_at: page.last_edited_time,
    sold_at: sale?.sold_at ?? null,
    photos: readFiles(page).map(toPhoto),
    listings: ListingPlatformSchema.options.map((platform) => readListing(page, platform)),
    sale,
    claim: readClaim(page),
  };
}
