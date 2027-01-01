import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { open, rm } from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import {
  byNewest,
  ListingPatchSchema,
  ListingPlatformSchema,
  MAX_PHOTOS,
  ProductPatchSchema,
  SaleSchema,
  type Claim,
  type Listing,
  type ListingPatch,
  type ListingPlatform,
  type NewProduct,
  type Photo,
  type Product,
  type ProductPatch,
  type ProductStatus,
  type ProductStore,
  type RecordedClaim,
  type RecordedSale,
  type SaleUpdate,
} from "../model.js";
import { migrate, refuseNewer } from "./schema.js";

const FIELDS = Object.keys(ProductPatchSchema.shape);
const LISTING_FIELDS = Object.keys(ListingPatchSchema.shape);
const SALE_FIELDS = Object.keys(SaleSchema.shape);
const CLAIM_FIELDS = ["by", "since", "platform"];
const DATES = new Set(["sold_at", "posted_at", "since"]);

type Value = string | number | null;
type Row = Record<string, Value>;

/** The parts of a product to write. Whatever is left out or undefined stays as it is. */
interface Changes {
  fields?: ProductPatch;
  listings?: Partial<Record<ListingPlatform, ListingPatch>>;
  sale?: SaleUpdate;
  claim?: Claim | null;
}

/** Products in an SQLite file on this computer, with the photos as files beside it. */
export class SqliteStore implements ProductStore {
  private readonly db: DatabaseSync;
  private readonly photosDir: string;
  private closed = false;

  constructor({ dir }: { dir: string }) {
    const home = path.resolve(dir);
    this.photosDir = path.join(home, "photos");
    mkdirSync(this.photosDir, { recursive: true });
    this.db = new DatabaseSync(path.join(home, "listly.db"));
    try {
      // First of all: another Listly may be using the file.
      this.db.exec("PRAGMA busy_timeout = 5000");
      refuseNewer(this.db);
      this.db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON");
      this.write(() => migrate(this.db));
    } catch (error) {
      this.close();
      throw error;
    }
  }

  async list(status?: ProductStatus): Promise<Product[]> {
    const products = this.transaction("DEFERRED", () => this.read("trashed = 0"));
    return products.filter((product) => !status || product.status === status).sort(byNewest);
  }

  async get(id: string): Promise<Product | null> {
    return this.transaction("DEFERRED", () => this.find(id));
  }

  async create(input: NewProduct): Promise<Product> {
    checkPhotoCount(input.photos.length);
    const id = randomUUID();
    return this.withPhotos(input.photos, (names) => {
      const now = new Date().toISOString();
      this.db
        .prepare("INSERT INTO products (id, listly_id, created_at, updated_at) VALUES (?, ?, ?, ?)")
        .run(id, input.listlyId || null, normalizeDate(input.createdAt || now), now);
      for (const platform of ListingPlatformSchema.options) {
        this.db.prepare("INSERT INTO listings (product_id, platform) VALUES (?, ?)").run(id, platform);
      }
      this.apply(id, {
        fields: { notes: input.notes, ...input.fields },
        listings: input.listings,
        sale: input.sale,
      });
      this.attach(id, names, 0);
      return this.find(id)!;
    });
  }

  async patch(id: string, patch: ProductPatch): Promise<Product> {
    return this.update(id, { fields: patch });
  }

  async patchListing(id: string, platform: ListingPlatform, patch: ListingPatch): Promise<Product> {
    return this.update(id, { listings: { [platform]: patch } });
  }

  async patchWithListings(
    id: string,
    fields: ProductPatch,
    listings: Partial<Record<ListingPlatform, ListingPatch>>,
  ): Promise<Product> {
    return this.update(id, { fields, listings });
  }

  async addPhotos(id: string, photos: Buffer[]): Promise<Product> {
    checkPhotoCount(photos.length);
    return this.withPhotos(photos, (names) => {
      const before = this.existing(id);
      checkPhotoCount(before.photos.length + names.length);
      this.attach(id, names, before.photos.length);
      this.touch(before);
      return this.existing(id);
    });
  }

  async setSale(id: string, sale: SaleUpdate): Promise<Product> {
    return this.update(id, { fields: { status: "sold" }, sale });
  }

  async setClaim(id: string, claim: Claim | null): Promise<Product> {
    return this.update(id, { claim });
  }

  async trash(id: string): Promise<void> {
    const { changes } = this.db.prepare("UPDATE products SET trashed = 1 WHERE id = ?").run(id);
    if (changes === 0) throw missing();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.db.close();
  }

  private update(id: string, changes: Changes): Product {
    return this.write(() => {
      const before = this.existing(id);
      if (!this.apply(id, changes)) return before;
      this.touch(before);
      return this.existing(id);
    });
  }

  /** Whether there was anything to write. */
  private apply(id: string, { fields = {}, listings = {}, sale = {}, claim }: Changes): boolean {
    const claimed = claim === null ? { by: null, since: null, platform: null } : { ...claim };
    const product = {
      ...toRow(FIELDS, fields),
      ...toRow(SALE_FIELDS, sale, "sale_"),
      ...toRow(CLAIM_FIELDS, claimed, "claim_"),
      // The only text that is never null.
      ...(fields.title === "" && { title: "" }),
    };
    let changed = this.set("products", product, { id });
    for (const platform of ListingPlatformSchema.options) {
      const listing = toRow(LISTING_FIELDS, listings[platform] ?? {});
      changed = this.set("listings", listing, { product_id: id, platform }) || changed;
    }
    return changed;
  }

  private set(table: string, row: Row, where: Row): boolean {
    const columns = Object.keys(row);
    if (columns.length === 0) return false;
    const assign = columns.map((column) => `${column} = ?`).join(", ");
    const match = Object.keys(where).map((column) => `${column} = ?`).join(" AND ");
    this.db.prepare(`UPDATE ${table} SET ${assign} WHERE ${match}`).run(...Object.values(row), ...Object.values(where));
    return true;
  }

  /** Later than before in any case: the clock of a computer can go back. */
  private touch({ id, updated_at }: Product): void {
    const now = new Date(Math.max(Date.now(), Date.parse(updated_at) + 1)).toISOString();
    this.set("products", { updated_at: now }, { id });
  }

  private attach(id: string, names: string[], start: number): void {
    const insert = this.db.prepare("INSERT INTO photos (name, product_id, position) VALUES (?, ?, ?)");
    names.forEach((name, index) => insert.run(name, id, start + index));
  }

  private find(id: string): Product | null {
    return this.read("trashed = 0 AND id = ?", id)[0] ?? null;
  }

  private existing(id: string): Product {
    const product = this.find(id);
    if (!product) throw missing();
    return product;
  }

  /** Needs a transaction, so that the three tables fit together. */
  private read(where: string, ...values: Value[]): Product[] {
    const rows = (query: string) => this.db.prepare(query).all(...values) as Row[];
    const products = rows(`SELECT * FROM products WHERE ${where}`);
    const ofThese = `product_id IN (SELECT id FROM products WHERE ${where})`;
    const listings = byProduct(rows(`SELECT * FROM listings WHERE ${ofThese}`));
    const photos = byProduct(rows(`SELECT * FROM photos WHERE ${ofThese} ORDER BY position`));
    return products.map((row) =>
      toProduct(
        row,
        listings.get(String(row.id)) ?? [],
        (photos.get(String(row.id)) ?? []).map(({ name }) => this.toPhoto(String(name))),
      ),
    );
  }

  /** The key comes from the name, which is new for every upload. The address changes when the folder moves. */
  private toPhoto(name: string): Photo {
    return {
      key: createHash("sha256").update(name).digest("hex"),
      name,
      url: pathToFileURL(path.join(this.photosDir, name)).href,
    };
  }

  /** Files first, rows after: a product never refers to a photo that is not completely on the disk.
   * If the process dies in between, files without a row stay behind. They are harmless and nothing
   * deletes them, because a second Listly or a database restored from a backup would make it delete
   * photos that are needed. */
  private async withPhotos<T>(photos: Buffer[], save: (names: string[]) => T): Promise<T> {
    const names: string[] = [];
    try {
      for (const photo of photos) {
        const name = `${randomUUID()}.jpg`;
        names.push(name);
        await writeToDisk(path.join(this.photosDir, name), photo);
      }
      if (names.length > 0) await syncFolder(this.photosDir);
      return this.write(() => save(names));
    } catch (error) {
      // What went wrong first is what the person has to know.
      await Promise.allSettled(names.map((name) => rm(path.join(this.photosDir, name), { force: true })));
      throw error;
    }
  }

  private write<T>(job: () => T): T {
    return this.transaction("IMMEDIATE", job);
  }

  private transaction<T>(kind: "DEFERRED" | "IMMEDIATE", job: () => T): T {
    this.db.exec(`BEGIN ${kind}`);
    try {
      const result = job();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        // SQLite has already rolled back by itself, as it does when the disk is full.
      }
      throw error;
    }
  }
}

/** An empty text means none, as in Notion. */
function toRow(columns: string[], values: Record<string, Value | undefined>, prefix = ""): Row {
  const row: Row = {};
  for (const column of columns) {
    const value = values[column];
    if (value === undefined) continue;
    if (value === "") row[prefix + column] = null;
    else row[prefix + column] = typeof value === "string" && DATES.has(column) ? normalizeDate(value) : value;
  }
  return row;
}

/** A date without a time stays as it is. */
function normalizeDate(date: string): string {
  return date.includes("T") ? new Date(date).toISOString() : date;
}

function toProduct(row: Row, listings: Row[], photos: Photo[]): Product {
  const sale = part<RecordedSale>(row, SALE_FIELDS, "sale_");
  return {
    ...(pick(row, FIELDS) as Pick<Product, keyof ProductPatch>),
    id: String(row.id),
    listly_id: row.listly_id as string | null,
    currency: "EUR",
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    sold_at: sale?.sold_at ?? null,
    photos,
    listings: ListingPlatformSchema.options.map((platform) => ({
      ...(pick(listings.find((listing) => listing.platform === platform)!, LISTING_FIELDS) as Required<ListingPatch>),
      id: `${row.id}:${platform}`,
      product_id: String(row.id),
      platform,
      updated_at: String(row.updated_at),
    })) satisfies Listing[],
    sale,
    claim: part<RecordedClaim>(row, CLAIM_FIELDS, "claim_"),
  };
}

function pick(row: Row, columns: string[], prefix = ""): Row {
  return Object.fromEntries(columns.map((column) => [column, row[prefix + column]!]));
}

function byProduct(rows: Row[]): Map<string, Row[]> {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const id = String(row.product_id);
    const group = groups.get(id);
    if (group) group.push(row);
    else groups.set(id, [row]);
  }
  return groups;
}

/** Null when nothing of it is filled. */
function part<T extends RecordedSale | RecordedClaim>(row: Row, columns: string[], prefix: string): T | null {
  const values = pick(row, columns, prefix);
  return Object.values(values).every((value) => value === null) ? null : (values as T);
}

async function writeToDisk(file: string, bytes: Buffer): Promise<void> {
  const handle = await open(file, "wx");
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** Makes the new names in the folder last through a power cut. Windows has no such call. */
async function syncFolder(folder: string): Promise<void> {
  if (process.platform === "win32") return;
  const handle = await open(folder, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

function checkPhotoCount(count: number): void {
  if (count > MAX_PHOTOS) throw new Error(`A product can have at most ${MAX_PHOTOS} photos, this would make ${count}`);
}

function missing(): Error {
  return new Error("This product no longer exists");
}
