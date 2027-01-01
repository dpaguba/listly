import { spawn } from "node:child_process";
import { mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_PHOTOS, type Photo } from "../src/model.js";
import { createPhotoCache } from "../src/photo-cache.js";
import { fetchPhoto } from "../src/sqlite/fetch-photo.js";
import { SqliteStore } from "../src/sqlite/store.js";

const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const jpeg = (text: string) => Buffer.from(`jpeg ${text}`);

let root: string;
let dir: string;
let store: SqliteStore;
const opened: SqliteStore[] = [];

function open(at = dir): SqliteStore {
  const next = new SqliteStore({ dir: at });
  opened.push(next);
  return next;
}

function reopen(at = dir): void {
  store.close();
  store = open(at);
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "listly-sqlite-"));
  // Spaces, umlauts, an apostrophe and what has a meaning in a URL.
  dir = path.join(root, "Größe d'Or 1 #50%", "data");
  store = open();
});

afterEach(async () => {
  vi.useRealTimers();
  for (const each of opened.splice(0)) each.close();
  // Without retries on purpose: Windows refuses this while the store still holds a file open.
  await rm(root, { recursive: true, force: true });
});

const contents = (photos: Photo[]) =>
  Promise.all(photos.map(async ({ url }) => (await readFile(fileURLToPath(url))).toString()));
const photoFiles = (at = dir) => readdir(path.join(at, "photos"));
const add = (title = "", createdAt?: string) => store.create({ notes: null, photos: [], fields: { title }, createdAt });

/** Changes the database behind the back of the store. */
function sql(text: string, at = dir): void {
  const db = new DatabaseSync(path.join(at, "listly.db"));
  try {
    db.exec(text);
  } finally {
    db.close();
  }
}

const failOn = (event: string) => sql(`CREATE TRIGGER broken BEFORE ${event} BEGIN SELECT RAISE(ABORT, 'disk trouble'); END`);

describe("create", () => {
  it("keeps the photos as files and fills in the defaults", async () => {
    const product = await store.create({ notes: "from the attic", photos: [jpeg("a"), jpeg("b")] });
    expect(product).toMatchObject({
      listly_id: null,
      title: "",
      status: "draft",
      currency: "EUR",
      price_cents: null,
      notes: "from the attic",
      sold_at: null,
      sale: null,
      claim: null,
    });
    expect(product.listings).toEqual(
      ["kleinanzeigen", "vinted"].map((platform) => ({
        id: `${product.id}:${platform}`,
        product_id: product.id,
        platform,
        title: null,
        description: null,
        category_path: null,
        price_type: null,
        status: "pending",
        external_url: null,
        error: null,
        posted_at: null,
        updated_at: product.updated_at,
      })),
    );
    expect(product.id).toMatch(/^[\w-]+$/);
    expect(await contents(product.photos)).toEqual(["jpeg a", "jpeg b"]);
    expect((await photoFiles()).sort()).toEqual(product.photos.map(({ name }) => name).sort());
    expect(await store.get(product.id)).toEqual(product);
  });

  it("takes over everything that is given", async () => {
    const product = await store.create({
      notes: "n",
      listlyId: "old-id",
      createdAt: "2026-08-01T12:00:00Z",
      photos: [],
      fields: { title: "Lamp", status: "sold", price_cents: 1200, condition: "gut", brand: undefined },
      listings: { kleinanzeigen: { status: "check", title: "Lampe" }, vinted: { status: undefined } },
      sale: { price_cents: 1200, sold_at: "2026-08-05T10:00:00.000Z" },
    });
    expect(product).toMatchObject({
      title: "Lamp",
      status: "sold",
      condition: "gut",
      brand: null,
      notes: "n",
      listly_id: "old-id",
      created_at: "2026-08-01T12:00:00.000Z",
      sold_at: "2026-08-05T10:00:00.000Z",
      sale: { price_cents: 1200, sold_at: "2026-08-05T10:00:00.000Z", platform: null, sold_by: null },
    });
    expect(product.listings.map((l) => [l.platform, l.status, l.title])).toEqual([
      ["kleinanzeigen", "check", "Lampe"],
      ["vinted", "pending", null],
    ]);
  });

  it("gives every upload its own key, also for the same picture", async () => {
    const first = await store.create({ notes: null, photos: [jpeg("same"), jpeg("same")] });
    const second = await store.create({ notes: null, photos: [jpeg("same")] });
    const keys = [...first.photos, ...second.photos].map(({ key }) => key);
    expect(new Set(keys).size).toBe(3);
    for (const key of keys) expect(key).toMatch(/^[0-9a-f]{64}$/);
  });

  it("refuses more photos than a product may have before writing any", async () => {
    const photos = Array.from({ length: MAX_PHOTOS + 1 }, (_, i) => jpeg(String(i)));
    await expect(store.create({ notes: null, photos })).rejects.toThrow("at most 20 photos");
    expect(await photoFiles()).toEqual([]);
  });
});

describe("list", () => {
  it("returns the newest first, each with its own photos and listings", async () => {
    for (const day of ["01", "03", "02"]) {
      await store.create({
        notes: null,
        photos: [jpeg(day)],
        createdAt: `2026-12-${day}T10:00:00.000Z`,
        listings: { vinted: { title: day } },
      });
    }
    const products = await store.list();
    expect(products.map((product) => product.created_at.slice(8, 10))).toEqual(["03", "02", "01"]);
    expect(products.map((product) => product.listings[1]!.title)).toEqual(["03", "02", "01"]);
    expect(await contents(products.flatMap(({ photos }) => photos))).toEqual(["jpeg 03", "jpeg 02", "jpeg 01"]);
    for (const product of products) expect(await store.get(product.id)).toEqual(product);
  });

  it("keeps one order for products of the same moment", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push((await add("", "2026-12-01T10:00:00.000Z")).id);
    expect((await store.list()).map(({ id }) => id)).toEqual(ids.sort());
  });

  it("filters by status", async () => {
    const { id } = await add();
    await add();
    await store.patch(id, { status: "ready" });
    expect((await store.list("ready")).map((product) => product.id)).toEqual([id]);
    expect(await store.list("draft")).toHaveLength(1);
    expect(await store.list("sold")).toEqual([]);
    expect(await store.list()).toHaveLength(2);
  });
});

describe("trash", () => {
  it("hides the product and keeps its row and photos", async () => {
    const { id, photos } = await store.create({ notes: null, photos: [jpeg("a")] });
    await store.trash(id);
    expect(await store.get(id)).toBeNull();
    expect(await store.list()).toEqual([]);
    expect(await store.list("draft")).toEqual([]);
    expect(await contents(photos)).toEqual(["jpeg a"]);
    await expect(store.trash(id)).resolves.toBeUndefined();
  });

  it("leaves a missing or trashed product alone", async () => {
    const { id } = await add();
    await store.trash(id);
    expect(await store.get("nope")).toBeNull();
    await expect(store.trash("nope")).rejects.toThrow("no longer exists");
    for (const gone of [id, "nope"]) {
      await expect(store.patch(gone, { title: "x" })).rejects.toThrow("no longer exists");
      await expect(store.patch(gone, {})).rejects.toThrow("no longer exists");
      await expect(store.patchListing(gone, "vinted", { title: "x" })).rejects.toThrow("no longer exists");
      await expect(store.setSale(gone, {})).rejects.toThrow("no longer exists");
      await expect(store.setClaim(gone, null)).rejects.toThrow("no longer exists");
      await expect(store.addPhotos(gone, [jpeg("a")])).rejects.toThrow("no longer exists");
    }
    expect(await photoFiles()).toEqual([]);
  });
});

describe("patch", () => {
  it("changes exactly what is given", async () => {
    const { id } = await store.create({ notes: "keep", photos: [], fields: { size: "39" } });
    const product = await store.patch(id, { brand: "Nike", price_cents: 1999, size: undefined });
    expect(product).toMatchObject({ brand: "Nike", price_cents: 1999, size: "39", notes: "keep" });
    expect(await store.patch(id, { price_cents: null, notes: null })).toMatchObject({ price_cents: null, notes: null, brand: "Nike" });
    expect(await store.get(id)).toMatchObject({ price_cents: null, notes: null });
  });

  it("reads an empty text as none, except for the title", async () => {
    const { id } = await store.create({ notes: "", photos: [], fields: { title: "Lamp" } });
    const product = await store.patchWithListings(id, { title: "", brand: "" }, { vinted: { external_url: "", title: "" } });
    expect(product).toMatchObject({ title: "", brand: null, notes: null });
    expect(product.listings[1]).toMatchObject({ external_url: null, title: null });
  });

  it("keeps texts of any length and with any character", async () => {
    const text = `'"; DROP TABLE products; -- 🪑\n${"ä".repeat(20_000)}`;
    const { id } = await add(text);
    await store.patchListing(id, "kleinanzeigen", { description: text });
    const product = (await store.get(id))!;
    expect(product.title).toBe(text);
    expect(product.listings[0]!.description).toBe(text);
  });

  it("writes nothing for an empty patch", async () => {
    const before = await add("Lamp");
    expect(await store.patch(before.id, {})).toEqual(before);
    expect(await store.patchWithListings(before.id, { title: undefined }, { vinted: {} })).toEqual(before);
  });

  it("changes one listing and leaves the other alone", async () => {
    const { id } = await add();
    const product = await store.patchListing(id, "vinted", {
      status: "published",
      external_url: "https://v.test/1",
      posted_at: "2026-12-31T22:30:15.123Z",
    });
    expect(product.listings.map((l) => [l.platform, l.status, l.external_url, l.posted_at])).toEqual([
      ["kleinanzeigen", "pending", null, null],
      ["vinted", "published", "https://v.test/1", "2026-12-31T22:30:15.123Z"],
    ]);
  });

  it("makes updated_at grow with every write, even when the clock goes back", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-24T10:00:00.000Z") });
    const product = await add();
    const times = [product.updated_at];
    times.push((await store.patch(product.id, { title: "a" })).updated_at);
    vi.setSystemTime(new Date("2026-12-24T09:00:00.000Z"));
    times.push((await store.patchListing(product.id, "vinted", { title: "b" })).updated_at);
    times.push((await store.setClaim(product.id, null)).updated_at);
    times.push((await store.addPhotos(product.id, [jpeg("a")])).updated_at);
    vi.setSystemTime(new Date("2026-12-24T11:00:00.000Z"));
    times.push((await store.setSale(product.id, {})).updated_at);
    expect(times).toEqual([...new Set(times)].sort());
    expect(times.at(-1)).toBe("2026-12-24T11:00:00.000Z");
    expect((await store.get(product.id))!.created_at).toBe("2026-12-24T10:00:00.000Z");
  });
});

describe("patchWithListings", () => {
  it("writes the product and both listings", async () => {
    const { id } = await store.create({ notes: "keep", photos: [] });
    const product = await store.patchWithListings(
      id,
      { title: "Lamp" },
      { kleinanzeigen: { description: "KA" }, vinted: { description: "V" } },
    );
    expect(product).toMatchObject({ title: "Lamp", notes: "keep" });
    expect(product.listings.map((listing) => listing.description)).toEqual(["KA", "V"]);
  });

  it("writes nothing when a part fails, and works again after that", async () => {
    const before = await add("Lamp");
    failOn("UPDATE ON listings WHEN new.platform = 'vinted'");
    const write = () =>
      store.patchWithListings(before.id, { title: "x" }, { kleinanzeigen: { title: "x" }, vinted: { title: "x" } });
    await expect(write()).rejects.toThrow("disk trouble");
    expect(await store.get(before.id)).toEqual(before);
    sql("DROP TRIGGER broken");
    expect((await write()).title).toBe("x");
  });
});

describe("addPhotos", () => {
  it("appends after the existing photos, whose keys stay", async () => {
    const before = await store.create({ notes: null, photos: [jpeg("a")] });
    const product = await store.addPhotos(before.id, [jpeg("b"), jpeg("c")]);
    expect(await contents(product.photos)).toEqual(["jpeg a", "jpeg b", "jpeg c"]);
    expect(product.photos[0]).toEqual(before.photos[0]);
  });

  it("loses nothing when calls overlap", async () => {
    const { id } = await add();
    await Promise.all(["a", "b", "c", "d", "e"].map((name) => store.addPhotos(id, [jpeg(`${name}1`), jpeg(`${name}2`)])));
    const found = await contents((await store.get(id))!.photos);
    expect([...found].sort()).toEqual(["a", "b", "c", "d", "e"].flatMap((name) => [`jpeg ${name}1`, `jpeg ${name}2`]));
    for (let i = 0; i < found.length; i += 2) expect(found[i + 1]).toBe(found[i]!.replace("1", "2"));
  });

  it("refuses to go over the limit and leaves the product and the folder as they were", async () => {
    const { id } = await store.create({ notes: null, photos: Array.from({ length: 19 }, (_, i) => jpeg(String(i))) });
    await expect(store.addPhotos(id, [jpeg("x"), jpeg("y")])).rejects.toThrow("at most 20 photos, this would make 21");
    expect((await store.get(id))!.photos).toHaveLength(19);
    expect(await photoFiles()).toHaveLength(19);
    const results = await Promise.allSettled([store.addPhotos(id, [jpeg("x")]), store.addPhotos(id, [jpeg("y")])]);
    expect(results.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await store.get(id))!.photos).toHaveLength(20);
  });
});

describe("sale and claim", () => {
  it("records a sale, marks the product as sold and keeps the parts that are left out", async () => {
    const { id } = await add();
    const sale = { price_cents: 1250, sold_at: "2026-12-31T22:30:00.000Z", platform: "other", sold_by: "Kim" } as const;
    expect(await store.setSale(id, sale)).toMatchObject({ status: "sold", sold_at: sale.sold_at, sale });
    await store.patch(id, { status: "archived" });
    expect(await store.setSale(id, { price_cents: 900, sold_by: undefined })).toMatchObject({
      status: "sold",
      sale: { ...sale, price_cents: 900 },
    });
  });

  it("marks a product as sold without any detail", async () => {
    const { id } = await add();
    expect(await store.setSale(id, {})).toMatchObject({ status: "sold", sale: null, sold_at: null });
  });

  it("sets and clears the claim without touching anything else", async () => {
    const before = await add("Lamp");
    const claim = { by: "Kim", since: "2026-12-24T08:00:01.500Z", platform: "kleinanzeigen" } as const;
    expect((await store.setClaim(before.id, claim)).claim).toEqual(claim);
    const after = await store.setClaim(before.id, null);
    expect(after).toMatchObject({ title: "Lamp", status: "draft", claim: null });
  });
});

describe("the files", () => {
  it("keep everything after closing and opening", async () => {
    const { id } = await store.create({ notes: "n", photos: [jpeg("a"), jpeg("b")], fields: { title: "Stuhl 🪑" } });
    await store.patchListing(id, "vinted", { status: "published" });
    await store.setSale(id, { price_cents: 500 });
    const before = await store.list();
    reopen();
    expect(await store.list()).toEqual(before);
    expect(await contents(before[0]!.photos)).toEqual(["jpeg a", "jpeg b"]);
  });

  it("keep the photo keys when the folder moves", async () => {
    const before = await store.create({ notes: null, photos: [jpeg("a")] });
    store.close();
    const moved = path.join(root, "moved");
    await rename(dir, moved);
    store = open(moved);
    const after = (await store.get(before.id))!;
    expect(after.photos[0]!.key).toBe(before.photos[0]!.key);
    expect(after.photos[0]!.url).toBe(pathToFileURL(path.join(moved, "photos", before.photos[0]!.name)).href);
    expect(await contents(after.photos)).toEqual(["jpeg a"]);
  });

  it("can be closed twice", () => {
    store.close();
    expect(() => store.close()).not.toThrow();
  });

  it("can be opened by a second Listly while the first one works", async () => {
    const second = open();
    const { id } = await store.create({ notes: null, photos: [jpeg("a")] });
    expect((await second.get(id))!.photos).toHaveLength(1);
    await second.patch(id, { title: "x" });
    second.close();
    expect((await store.get(id))!.title).toBe("x");
  });

  it("are refused when a newer Listly wrote them, and stay as they are", async () => {
    await add("Lamp");
    store.close();
    sql("PRAGMA user_version = 99");
    expect(() => new SqliteStore({ dir })).toThrow(/newer version of Listly/);
    sql("PRAGMA user_version = 1");
    store = open();
    expect(await store.list()).toHaveLength(1);
  });
});

describe("a failure while saving", () => {
  it.each(["INSERT ON products", "INSERT ON photos"])("leaves no product and no photos: %s", async (event) => {
    failOn(event);
    await expect(store.create({ notes: null, photos: [jpeg("a")] })).rejects.toThrow("disk trouble");
    expect(await store.list()).toEqual([]);
    expect(await photoFiles()).toEqual([]);
    sql("DROP TRIGGER broken");
    reopen();
    expect(await store.list()).toEqual([]);
    expect((await store.create({ notes: null, photos: [jpeg("a")] })).photos).toHaveLength(1);
  });

  it("leaves no product when a photo cannot be written", async () => {
    await rm(path.join(dir, "photos"), { recursive: true });
    await writeFile(path.join(dir, "photos"), "in the way");
    await expect(store.create({ notes: null, photos: [jpeg("a")] })).rejects.toThrow();
    expect(await store.list()).toEqual([]);
  });

  it("ignores photos that were written right before the process died", async () => {
    await writeFile(path.join(dir, "photos", "3f0c.jpg"), "half a pho");
    reopen();
    expect(await store.list()).toEqual([]);
    const { photos } = await store.create({ notes: null, photos: [jpeg("a")] });
    expect(await contents(photos)).toEqual(["jpeg a"]);
  });

  it("keeps every product whole when the process is killed", { timeout: 30_000 }, async () => {
    store.close();
    const file = path.join("test", "processes", "save-products.ts");
    const child = spawn(process.execPath, ["--import", "tsx", file, dir], { cwd: SERVER, stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stderr.on("data", (chunk) => (output += chunk));
    child.stdout.on("data", (chunk) => {
      output += chunk;
      if (output.includes("saved 5")) child.kill("SIGKILL");
    });
    await new Promise((resolve) => child.once("close", resolve));
    expect(output).toContain("saved 5");

    store = open();
    const products = await store.list();
    expect(products.length).toBeGreaterThanOrEqual(5);
    for (const { title, photos, listings } of products) {
      expect(listings).toHaveLength(2);
      // Only the last one may still wait for its second pair.
      if (Number(title) <= 5) expect(photos).toHaveLength(4);
      expect([2, 4]).toContain(photos.length);
      const expected = photos.map((_, index) => Buffer.alloc(200_000, `${title}-${index} `).toString());
      expect((await contents(photos)).every((text, index) => text === expected[index])).toBe(true);
    }
    await expect(store.create({ notes: null, photos: [jpeg("a")] })).resolves.toBeDefined();
  });
});

describe("fetchPhoto", () => {
  it("lets the photo cache serve a local photo and its thumbnail", async () => {
    const picture = await sharp({ create: { width: 800, height: 600, channels: 3, background: "red" } }).jpeg().toBuffer();
    const product = await store.create({ notes: null, photos: [picture] });
    const cache = createPhotoCache({ dir: path.join(root, "cache"), store, fetch: fetchPhoto });
    const { key } = product.photos[0]!;
    expect(await readFile((await cache.pathFor(product, key))!)).toEqual(picture);
    // As bytes: sharp keeps a file it opened by name open, and Windows then refuses to delete it.
    const thumbnail = await sharp(await readFile((await cache.thumbnailFor(product, key))!)).metadata();
    expect(thumbnail).toMatchObject({ format: "webp", width: 560, height: 560 });
    expect(await cache.ensureCached(product)).toHaveLength(1);
  });

  it("takes the address in every form that fetch does", async () => {
    const { photos } = await store.create({ notes: null, photos: [jpeg("a")] });
    const { url } = photos[0]!;
    for (const input of [url, new URL(url), new Request(url)]) {
      expect(await (await fetchPhoto(input)).text()).toBe("jpeg a");
    }
  });

  it("answers 404 for a photo that is gone", async () => {
    const response = await fetchPhoto(pathToFileURL(path.join(dir, "photos", "gone.jpg")));
    expect(response.status).toBe(404);
  });

  it.each(["https://listly.invalid/a.jpg", "http://127.0.0.1/a.jpg", "data:image/jpeg;base64,AAAA", "photos/a.jpg"])(
    "refuses %s",
    async (url) => {
      await expect(fetchPhoto(url)).rejects.toThrow();
    },
  );
});
