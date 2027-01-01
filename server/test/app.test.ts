import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { APIErrorCode } from "@notionhq/client";
import sharp from "sharp";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import type { Sessions } from "../src/browser/sessions.js";
import { RefusedError } from "../src/claim.js";
import type { Deletion, DeletionState } from "../src/deletion.js";
import { createProductEvents } from "../src/events.js";
import { ProductStatusSchema, type ListingStatus, type ProductStatus } from "../src/model.js";
import { RequestQueue } from "../src/notion/queue.js";
import { NotionStore } from "../src/notion/store.js";
import { createPhotoCache } from "../src/photo-cache.js";
import { createProductList } from "../src/product-list.js";
import type { Publisher } from "../src/publish.js";
import { createSettings } from "../src/settings.js";
import { apiError, FakeNotion } from "./fake-notion.js";

const PORT = 4310;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const DEV_ORIGIN = "http://127.0.0.1:5183";

/** Photos that differ, so that their order can be checked. */
let jpegs: Buffer[];
beforeAll(async () => {
  jpegs = await Promise.all(
    [10, 20, 30].map((width) =>
      sharp({ create: { width, height: 10, channels: 3, background: "red" } }).jpeg().toBuffer(),
    ),
  );
});

let dir: string;
let notion: FakeNotion;
let store: NotionStore;
let app: ReturnType<typeof createApp>;
const publisher = {
  publish: vi.fn<Publisher["publish"]>(async () => {}),
  isBusy: () => false,
  progress: vi.fn<Publisher["progress"]>(() => null),
  release: vi.fn<Publisher["release"]>(),
  recover: async () => {},
  finished: async () => {},
  stop: async () => {},
};
const sessions = {
  openSignIn: vi.fn<Sessions["openSignIn"]>(async () => {}),
  finishSignIn: vi.fn<Sessions["finishSignIn"]>(async () => {}),
  refreshCategories: vi.fn<Sessions["refreshCategories"]>(async () => 12),
};
let deletionState: DeletionState;
let deletionChanged: (state: DeletionState) => void;
const deletion = {
  state: () => deletionState,
  subscribe: (listener: (state: DeletionState) => void) => {
    deletionChanged = listener;
    return () => {};
  },
  load: vi.fn<Deletion["load"]>(async () => {}),
  start: vi.fn<Deletion["start"]>(async () => {}),
  removeFor: vi.fn<Deletion["removeFor"]>(async () => {}),
  stop: vi.fn<Deletion["stop"]>(),
  dismiss: vi.fn<Deletion["dismiss"]>(),
  finished: async () => {},
  shutdown: async () => {},
};
const openFolder = vi.fn(async (_folder: string) => {});
const download = vi.fn(async (url: string) => new Response(new Uint8Array(notion.download(url)!)));

function startApp(port = PORT) {
  const products = createProductList(store);
  return createApp({
    store: products.store,
    products,
    photoCache: createPhotoCache({ dir: path.join(dir, "cache"), store, fetch: download as unknown as typeof fetch }),
    normalizePhoto: async (input, name) => {
      if (input.toString() === "broken") throw new Error(`${name} is not a photo that can be read`);
      return input;
    },
    settings: createSettings(path.join(dir, "settings.json")),
    publisher,
    sessions,
    deletion,
    events: createProductEvents(),
    openFolder,
    dirs: { categories: path.join(dir, "categories"), photoFolders: path.join(dir, "folders"), frontend: path.join(dir, "dist") },
    port,
    devOrigins: [DEV_ORIGIN],
    user: "Ben",
    storage: "notion",
  });
}

beforeEach(async () => {
  vi.clearAllMocks();
  deletionState = { phase: "idle", error: null };
  dir = await mkdtemp(path.join(tmpdir(), "listly-app-"));
  await mkdir(path.join(dir, "dist"));
  await writeFile(path.join(dir, "dist", "index.html"), "<title>Listly</title>");
  notion = new FakeNotion();
  store = new NotionStore({ api: notion.api, dataSourceId: "source", queue: new RequestQueue() });
  app = startApp();
});
afterEach(async () => {
  vi.useRealTimers();
  await rm(dir, { recursive: true });
});

interface Options {
  json?: unknown;
  body?: BodyInit;
  headers?: Record<string, string | null>;
}

/** A request as the own page sends it. A null header is left out. */
function call(method: string, url: string, { json, body, headers = {} }: Options = {}) {
  const all: Record<string, string | null> = { Host: `127.0.0.1:${PORT}`, Origin: method === "GET" ? null : ORIGIN };
  if (json !== undefined) all["Content-Type"] = "application/json";
  const sent = Object.entries({ ...all, ...headers }).filter((entry): entry is [string, string] => entry[1] !== null);
  return app.request(ORIGIN + url, {
    method,
    headers: sent,
    body: json === undefined ? body : JSON.stringify(json),
  });
}

function form(files: (Buffer | string)[], notes?: string): FormData {
  const data = new FormData();
  if (notes !== undefined) data.append("notes", notes);
  files.forEach((file, i) => data.append("files", new File([new Uint8Array(Buffer.from(file))], `photo-${i + 1}.jpg`)));
  return data;
}

const errorOf = async (response: Response) => ((await response.json()) as { error: string }).error;

const newProduct = (status: ProductStatus = "draft", photos: Buffer[] = []) =>
  store.create({ notes: null, photos, fields: { title: "Lamp", status } });

describe("access", () => {
  it.each(["evil.test", "evil.test:4310", "127.0.0.1:9999", null])("refuses the host %s", async (host) => {
    for (const url of ["/api/products", "/"]) {
      expect((await call("GET", url, { headers: { Host: host } })).status).toBe(403);
    }
  });

  it("answers under both local names", async () => {
    for (const name of ["127.0.0.1", "localhost"]) {
      const headers = { Host: `${name}:${PORT}`, Origin: `http://${name}:${PORT}` };
      expect((await call("PUT", "/api/settings", { json: {}, headers })).status).toBe(400);
      expect((await call("GET", "/api/products", { headers })).status).toBe(200);
    }
  });

  it("answers on port 80, which browsers leave out of the address", async () => {
    app = startApp(80);
    const own = { Host: "127.0.0.1", Origin: "http://127.0.0.1" };
    expect((await call("PUT", "/api/settings", { json: {}, headers: own })).status).toBe(400);
    expect((await call("GET", "/", { headers: { Host: "localhost" } })).status).toBe(200);
    expect((await call("GET", "/", { headers: { Host: "evil.test" } })).status).toBe(403);
  });

  it.each<Record<string, string | null>>([
    { Origin: "https://evil.test" },
    { Origin: "null" },
    { Origin: "http://127.0.0.1:3000" },
    { Origin: "https://evil.test", "Sec-Fetch-Site": "same-origin" },
    { Origin: null },
    { Origin: null, "Sec-Fetch-Site": "cross-site" },
    { Origin: null, "Sec-Fetch-Site": "same-site" },
    { Origin: null, "Sec-Fetch-Site": "none" },
  ])("refuses a change with %j", async (headers) => {
    const { id } = await newProduct();
    const changes = [
      call("DELETE", `/api/products/${id}`, { headers }),
      call("PATCH", `/api/products/${id}`, { json: { title: "Hacked" }, headers }),
      call("POST", "/api/products", { body: form(jpegs), headers }),
      call("POST", `/api/products/${id}/open-folder`, { headers }),
    ];
    for (const response of await Promise.all(changes)) expect(response.status).toBe(403);
    expect(await store.list()).toMatchObject([{ id, title: "Lamp" }]);
  });

  it("allows a change from the dev server, and one without Origin from the own page", async () => {
    const { id } = await newProduct();
    const url = `/api/products/${id}`;
    expect((await call("PATCH", url, { json: { brand: "A" }, headers: { Origin: DEV_ORIGIN } })).status).toBe(200);
    const headers = { Origin: null, "Sec-Fetch-Site": "same-origin" };
    expect((await call("PATCH", url, { json: { brand: "B" }, headers })).status).toBe(200);
  });

  it("does not let other sites read or embed anything", async () => {
    expect((await call("GET", "/api/products", { headers: { Origin: "https://evil.test" } })).status).toBe(403);
    expect((await call("GET", "/api/products", { headers: { "Sec-Fetch-Site": "cross-site" } })).status).toBe(403);
    const page = await call("GET", "/");
    expect(await page.text()).toContain("Listly");
    expect(page.headers.get("Content-Security-Policy")).toBe("frame-ancestors 'none'");
    expect(page.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});

describe("products", () => {
  it("lists them, filtered by status, without signed photo URLs", async () => {
    await newProduct("draft", jpegs);
    const ready = await newProduct("ready");
    const all = await call("GET", "/api/products");
    const text = await all.text();
    expect(JSON.parse(text)).toHaveLength(2);
    expect(text).not.toMatch(/signature|files\.test/);
    expect(await (await call("GET", "/api/products?status=ready")).json()).toMatchObject([{ id: ready.id }]);
    expect((await call("GET", "/api/products?status=odd")).status).toBe(400);
  });

  it("creates one with its photos in order", async () => {
    const response = await call("POST", "/api/products", { body: form(jpegs, " from the attic ") });
    expect(response.status).toBe(201);
    const text = await response.text();
    expect(text).not.toMatch(/signature|files\.test/);
    const created = JSON.parse(text);
    expect(created).toMatchObject({ status: "draft", notes: "from the attic" });
    const stored = (await store.get(created.id))!;
    expect(stored.photos.map((photo) => notion.download(photo.url))).toEqual(jpegs);
  });

  it.each([
    ["21 photos", () => Array<Buffer>(21).fill(jpegs[0]!), "20 photos"],
    ["no photo", () => [], "at least one photo"],
    ["a bad photo among good ones", () => [jpegs[0]!, "broken", jpegs[1]!], "photo-2.jpg"],
  ])("creates nothing for %s", async (_name, files, message) => {
    const response = await call("POST", "/api/products", { body: form(files()) });
    expect(response.status).toBe(400);
    expect(await errorOf(response)).toContain(message);
    expect(notion.calls).toEqual([]);
  });

  it("reads one, and says when it is gone", async () => {
    const { id } = await newProduct();
    expect(await (await call("GET", `/api/products/${id}`)).json()).toMatchObject({ id, title: "Lamp" });
    const missing = await call("GET", "/api/products/page-999");
    expect(missing.status).toBe(404);
    expect(await errorOf(missing)).toBe("This product no longer exists");
  });

  it("never passes an odd id on to Notion", async () => {
    for (const id of ["..%2Fusers", "a%3Fb", "%2E%2E"]) {
      expect((await call("GET", `/api/products/${id}`)).status).toBe(404);
      expect((await call("PATCH", `/api/products/${id}`, { json: { title: "x" } })).status).toBe(404);
    }
    expect(notion.calls).toEqual([]);
  });

  it("changes fields", async () => {
    const { id } = await newProduct();
    const response = await call("PATCH", `/api/products/${id}`, { json: { title: "Lampe", price_cents: 1250 } });
    expect(await response.json()).toMatchObject({ title: "Lampe", price_cents: 1250 });
  });

  it.each([{ status: "sold" }, { status: "published" }, { sale: {} }, { price_cents: "12" }, { price_cents: -500 }, { price_cents: 1e300 }])(
    "refuses the change %j",
    async (json) => {
      const { id } = await newProduct();
      expect((await call("PATCH", `/api/products/${id}`, { json })).status).toBe(400);
      expect(await store.get(id)).toMatchObject({ status: "draft", price_cents: null });
    },
  );

  it("throws a product away and brings it back", async () => {
    const { id } = await newProduct("ready");
    const change = (status: string) => call("PATCH", `/api/products/${id}`, { json: { status } });
    expect(await (await change("discarded")).json()).toMatchObject({ status: "discarded", sale: null });
    expect(await (await call("GET", "/api/products?status=discarded")).json()).toMatchObject([{ id }]);
    expect(await (await change("ready")).json()).toMatchObject({ status: "ready" });
  });

  it.each(["published", "check"] as const)("does not throw away a product with a %s listing", async (status) => {
    const { id } = await newProduct("ready");
    await store.patchListing(id, "vinted", { status });
    expect((await call("PATCH", `/api/products/${id}`, { json: { status: "discarded" } })).status).toBe(409);
    expect((await store.get(id))!.status).toBe("ready");
  });

  it("does not throw away a product that is being published", async () => {
    const { id } = await newProduct("ready");
    await store.setClaim(id, { by: "Mia", since: new Date().toISOString(), platform: "vinted" });
    expect((await call("PATCH", `/api/products/${id}`, { json: { status: "discarded" } })).status).toBe(409);
  });

  it.each(["sold", "published"] as const)("does not turn a %s product back into a draft", async (status) => {
    const { id } = await newProduct(status);
    expect((await call("PATCH", `/api/products/${id}`, { json: { status: "draft" } })).status).toBe(409);
    expect((await call("PATCH", `/api/products/${id}`, { json: { brand: "Ikea" } })).status).toBe(200);
    expect(await store.get(id)).toMatchObject({ status, brand: "Ikea" });
  });

  it("says when the request is not JSON", async () => {
    const { id } = await newProduct();
    const response = await call("PATCH", `/api/products/${id}`, { body: "{" });
    expect(response.status).toBe(400);
    expect(await errorOf(response)).toBe("The request is not valid JSON");
  });
});

describe("the list kept in memory", () => {
  const titles = async (url: string) => ((await (await call("GET", url)).json()) as { title: string }[]).map(({ title }) => title);

  it("answers from memory, and from Notion when asked for a fresh one", async () => {
    const { id } = await newProduct();
    expect(await titles("/api/products")).toEqual(["Lamp"]);
    // Somebody else writes to Notion, past this server.
    await store.patch(id, { title: "Lampe" });
    expect(await titles("/api/products")).toEqual(["Lamp"]);
    expect(notion.count("dataSources.query")).toBe(1);
    expect(await titles("/api/products?fresh=1")).toEqual(["Lampe"]);
    expect(await titles("/api/products")).toEqual(["Lampe"]);
  });

  it("has the changes made here at once", async () => {
    const { id } = await newProduct();
    await call("GET", "/api/products");
    await call("PATCH", `/api/products/${id}`, { json: { title: "Lampe" } });
    expect(await titles("/api/products")).toEqual(["Lampe"]);
    await call("DELETE", `/api/products/${id}`);
    expect(await titles("/api/products")).toEqual([]);
    expect(notion.count("dataSources.query")).toBe(1);
  });

  it("feeds the sales too", async () => {
    const { id } = await newProduct("ready");
    await call("GET", "/api/products");
    const sale = { edit: false, price_cents: 500, date: "2026-03-05", platform: "vinted", sold_by: "Mia" };
    await call("POST", `/api/products/${id}/sale`, { json: sale });
    expect(await (await call("GET", "/api/sales")).json()).toMatchObject({ year_total_cents: 500 });
    expect(notion.count("dataSources.query")).toBe(1);
    await call("GET", "/api/sales?fresh=1");
    expect(notion.count("dataSources.query")).toBe(2);
  });

  /** The list still shows an ordinary product when somebody else has changed it. */
  it.each<[string, () => { claim?: object; status?: ProductStatus }, string, string, unknown]>([
    ["records no second sale", () => ({ status: "sold" }), "POST", "/sale", { edit: false, price_cents: 500, date: "2026-03-05", platform: "vinted", sold_by: "Mia" }],
    ["does not delete a sold product", () => ({ status: "sold" }), "DELETE", "", undefined],
    ["does not throw away a sold product", () => ({ status: "sold" }), "PATCH", "", { status: "discarded" }],
    ["deletes nothing that is being published", () => ({ claim: {} }), "DELETE", "", undefined],
    ["records no sale while it is being published", () => ({ claim: {} }), "POST", "/sale", { edit: false, price_cents: 500, date: "2026-03-05", platform: "vinted", sold_by: "Mia" }],
  ])("never decides: %s", async (_name, change, method, url, json) => {
    const { id } = await newProduct("ready");
    await call("GET", "/api/products");
    const { status, claim } = change();
    if (status) await store.patch(id, { status });
    if (claim) await store.setClaim(id, { by: "Mia", since: "2026-12-24T10:00:00.000Z", platform: "vinted" });
    const updates = notion.count("pages.update");
    expect((await call(method, `/api/products/${id}${url}`, { json })).status).toBe(409);
    expect(notion.count("pages.update")).toBe(updates);
  });
});

describe("the page itself", () => {
  const built = async (file: string, content: string) => {
    await mkdir(path.join(dir, "dist", "assets"), { recursive: true });
    await writeFile(path.join(dir, "dist", "assets", file), content);
  };

  it.each(["/", "/products/abc-123", "/sales?year=2025", "/settings"])("opens at %s, so that a reload works", async (url) => {
    const response = await call("GET", url);
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("text/html");
    expect(response.headers.get("Cache-Control")).toBe("no-cache");
    expect(response.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(await response.text()).toContain("<title>Listly</title>");
  });

  it("answers 404 for a missing file and for changes outside the API", async () => {
    expect((await call("GET", "/assets/old-123.js")).status).toBe(404);
    expect((await call("GET", "/favicon.ico")).status).toBe(404);
    expect((await call("POST", "/sales")).status).toBe(404);
  });

  it("sends the built files compressed and lets the browser keep them", async () => {
    await built("index-123.js", "const a = 1;\n".repeat(500));
    const response = await call("GET", "/assets/index-123.js", { headers: { "Accept-Encoding": "gzip" } });
    expect(response.headers.get("Content-Encoding")).toBe("gzip");
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect((await response.arrayBuffer()).byteLength).toBeLessThan(500);
  });

  it("lets the browser keep nothing of the API but photos", async () => {
    expect((await call("GET", "/api/products")).headers.get("Cache-Control")).toBe("no-store");
    expect((await call("GET", "/api/products/gone")).headers.get("Cache-Control")).toBe("no-store");
  });
});

describe("deleting", () => {
  const remove = (id: string) => call("DELETE", `/api/products/${id}`);

  it.each(ProductStatusSchema.options)("follows the rule for the status %s", async (status) => {
    const { id } = await newProduct(status);
    const allowed = status === "draft" || status === "ready";
    expect((await remove(id)).status).toBe(allowed ? 204 : 409);
    expect(notion.isTrashed(id)).toBe(allowed);
  });

  it.each<[ListingStatus, number]>([
    ["pending", 204],
    ["failed", 204],
    ["published", 409],
    ["check", 409],
  ])("with a %s listing answers %i", async (status, expected) => {
    for (const platform of ["kleinanzeigen", "vinted"] as const) {
      const { id } = await newProduct("ready");
      await store.patchListing(id, platform, { status });
      expect((await remove(id)).status).toBe(expected);
      expect(notion.isTrashed(id)).toBe(expected === 204);
    }
  });

  it("refuses while somebody is publishing it", async () => {
    const { id } = await newProduct("ready");
    await store.setClaim(id, { by: "Mia", since: "2026-12-24T10:00:00.000Z", platform: "vinted" });
    const response = await remove(id);
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toContain("Mia");
    expect(notion.isTrashed(id)).toBe(false);
  });
});

describe("listings", () => {
  it("changes the texts of one platform", async () => {
    const { id } = await newProduct();
    const response = await call("PATCH", `/api/products/${id}/listings/vinted`, { json: { description: "Text" } });
    expect(response.status).toBe(200);
    expect((await store.get(id))!.listings.map((listing) => listing.description)).toEqual([null, "Text"]);
  });

  it.each([{ status: "published" }, { external_url: "https://x.test" }, { posted_at: "2026-12-24" }])(
    "refuses %j",
    async (json) => {
      const { id } = await newProduct();
      const before = notion.count("pages.update");
      expect((await call("PATCH", `/api/products/${id}/listings/vinted`, { json })).status).toBe(400);
      expect(notion.count("pages.update")).toBe(before);
    },
  );

  it("knows only the two platforms", async () => {
    const { id } = await newProduct();
    expect((await call("PATCH", `/api/products/${id}/listings/ebay`, { json: {} })).status).toBe(404);
  });
});

describe("photos", () => {
  it("serves them without asking Notion about the product each time", async () => {
    const { id } = await newProduct("draft", jpegs);
    const product = (await (await call("GET", `/api/products/${id}`)).json()) as { photos: { key: string }[] };
    const reads = notion.count("pages.retrieve");
    const bodies = await Promise.all(
      product.photos.map(async ({ key }) => {
        const response = await call("GET", `/api/products/${id}/photos/${key}`);
        expect(response.headers.get("Content-Type")).toBe("image/jpeg");
        return Buffer.from(await response.arrayBuffer());
      }),
    );
    expect(bodies).toEqual(jpegs);
    expect(notion.count("pages.retrieve")).toBe(reads);
  });

  it("reads the product once when many photos are asked for after a restart", async () => {
    const { id, photos } = await newProduct("draft", jpegs);
    const responses = await Promise.all(photos.map(({ key }) => call("GET", `/api/products/${id}/photos/${key}`)));
    expect(responses.map((response) => response.status)).toEqual([200, 200, 200]);
    expect(notion.count("pages.retrieve")).toBe(1);
  });

  it("finds a photo added in Notion after the last read", async () => {
    const { id } = await newProduct("draft", jpegs.slice(0, 1));
    await call("GET", `/api/products/${id}`);
    const { photos } = await store.addPhotos(id, jpegs.slice(1, 2));
    expect((await call("GET", `/api/products/${id}/photos/${photos[1]!.key}`)).status).toBe(200);
  });

  it("does not let the browser keep the error when a photo cannot be read", async () => {
    const { id, photos } = await newProduct("draft", jpegs.slice(0, 1));
    const { key } = photos[0]!;
    await mkdir(path.join(dir, "cache", `${key}.jpg`), { recursive: true });
    const response = await call("GET", `/api/products/${id}/photos/${key}`);
    expect(response.status).toBe(500);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Content-Type")).toContain("application/json");
  });

  it("answers 404 for a photo the product does not have", async () => {
    const { id } = await newProduct();
    expect((await call("GET", `/api/products/${id}/photos/abc`)).status).toBe(404);
    expect((await call("GET", `/api/products/${id}/photos/abc/thumb`)).status).toBe(404);
  });

  it("serves a small WebP for the grid, which the browser may keep, and no other size", async () => {
    const { id, photos } = await newProduct("draft", jpegs.slice(0, 1));
    const url = `/api/products/${id}/photos/${photos[0]!.key}`;
    const response = await call("GET", `${url}/thumb`);
    expect(response.headers.get("Content-Type")).toBe("image/webp");
    expect(response.headers.get("Cache-Control")).toBe("private, max-age=31536000, immutable");
    expect((await sharp(Buffer.from(await response.arrayBuffer())).metadata()).format).toBe("webp");
    expect((await call("GET", `${url}/300`)).status).toBe(404);
    const files = await readdir(path.join(dir, "cache"));
    await call("GET", `${url}/thumb?width=4000`);
    expect(await readdir(path.join(dir, "cache"))).toEqual(files);
  });

  it("adds photos after the existing ones", async () => {
    const { id } = await newProduct("draft", jpegs.slice(0, 1));
    const response = await call("POST", `/api/products/${id}/photos`, { body: form(jpegs.slice(1)) });
    expect(response.status).toBe(200);
    const { photos } = (await store.get(id))!;
    expect(photos.map((photo) => notion.download(photo.url))).toEqual(jpegs);
  });

  it("refuses an upload without files and writes nothing", async () => {
    const { id } = await newProduct("draft", jpegs);
    const writes = notion.count("pages.update");
    const response = await call("POST", `/api/products/${id}/photos`, { body: form([], "only notes") });
    expect(response.status).toBe(400);
    expect(await errorOf(response)).toContain("at least one photo");
    expect(notion.count("pages.update")).toBe(writes);
  });

  it("adds none when there would be more than 20, or one is bad", async () => {
    const { id } = await newProduct("draft", jpegs);
    const uploads = notion.count("fileUploads.create");
    const many = await call("POST", `/api/products/${id}/photos`, { body: form(Array(18).fill(jpegs[0])) });
    expect(many.status).toBe(400);
    const bad = await call("POST", `/api/products/${id}/photos`, { body: form([jpegs[0]!, "broken"]) });
    expect(await errorOf(bad)).toContain("photo-2.jpg");
    expect(notion.count("fileUploads.create")).toBe(uploads);
  });

  it("puts them into a folder in photo order and opens it", async () => {
    const { id } = await newProduct("draft", jpegs);
    const folder = path.join(dir, "folders", id);
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, "07.jpg"), "from an earlier visit");
    const response = await call("POST", `/api/products/${id}/open-folder`);
    expect(await response.json()).toEqual({ folder });
    expect((await readdir(folder)).sort()).toEqual(["01.jpg", "02.jpg", "03.jpg"]);
    expect(await Promise.all(["01.jpg", "02.jpg", "03.jpg"].map((name) => readFile(path.join(folder, name))))).toEqual(jpegs);
    expect(openFolder).toHaveBeenCalledExactlyOnceWith(folder);
  });

  it("opens no folder for a product without photos", async () => {
    const { id } = await newProduct();
    expect((await call("POST", `/api/products/${id}/open-folder`)).status).toBe(409);
    expect(openFolder).not.toHaveBeenCalled();
  });
});

describe("Claude", () => {
  const draft = { title: "Levis 501", description: "Zwei Jahre getragen, keine Löcher." };
  const apply = (id: string, json: string) => call("POST", `/api/products/${id}/draft`, { json: { json } });

  it("builds the prompt", async () => {
    const { id } = await newProduct("draft", jpegs);
    const body = await (await call("GET", `/api/products/${id}/prompt`)).json();
    expect(body).toEqual({ prompt: expect.stringContaining("Ich häng dir 3 Fotos"), photo_count: 3 });
  });

  it("applies an answer in one write", async () => {
    const { id } = await newProduct();
    const response = await apply(id, JSON.stringify(draft));
    expect(await response.json()).toMatchObject({ title: "Levis 501", status: "ready" });
    expect(notion.count("pages.update")).toBe(1);
    expect((await store.get(id))!.listings.map((listing) => listing.description)).toEqual([
      draft.description,
      draft.description,
    ]);
  });

  it("changes nothing for an answer that does not fit", async () => {
    const { id } = await newProduct();
    const response = await apply(id, JSON.stringify({ ...draft, title: "ab" }));
    expect(response.status).toBe(400);
    expect(await errorOf(response)).toContain("• title: at least 3 characters");
    expect(notion.count("pages.update")).toBe(0);
  });

  it.each(["published", "sold", "archived"] as const)("keeps the status %s", async (status) => {
    const { id } = await newProduct(status);
    expect(await (await apply(id, JSON.stringify(draft))).json()).toMatchObject({ title: "Levis 501", status });
  });
});

describe("errors", () => {
  it("passes on a message that names a renamed column", async () => {
    const { id } = await newProduct();
    notion.renameColumn(id, "KA Status", "KA State");
    const response = await call("GET", "/api/products");
    expect(response.status).toBe(500);
    expect(await errorOf(response)).toBe('The Notion column "KA Status" is missing. Was it renamed or deleted?');
  });

  it("removes signatures from URLs that Notion quotes", async () => {
    const { id } = await newProduct();
    notion.failNext = apiError(
      400,
      APIErrorCode.ValidationError,
      {},
      'url should be shorter, was "https://files.test/a.jpg?X-Amz-Signature=secret&b=1".',
    );
    const response = await call("PATCH", `/api/products/${id}`, { json: { title: "x" } });
    expect(await errorOf(response)).toBe('url should be shorter, was "https://files.test/a.jpg".');
  });

  it("explains a lost connection", async () => {
    notion.failNext = new TypeError("fetch failed");
    expect(await errorOf(await call("GET", "/api/products"))).toContain("Could not reach Notion");
  });

  it("answers unknown API paths as JSON", async () => {
    const response = await call("GET", "/api/nothing");
    expect(response.status).toBe(404);
    expect(await errorOf(response)).toBeTruthy();
  });
});

it("asks for the sentence about a private sale only when the settings say so", async () => {
  const { id } = await newProduct();
  const prompt = async () => ((await (await call("GET", `/api/products/${id}/prompt`)).json()) as { prompt: string }).prompt;
  expect(await prompt()).toContain("Privatverkauf");
  const { settings } = (await (await call("GET", "/api/settings")).json()) as { settings: object };
  await call("PUT", "/api/settings", { json: { ...settings, private_seller: false } });
  expect(await prompt()).not.toContain("Privatverkauf");
});

describe("settings", () => {
  it("reads, warns about a damaged file and saves", async () => {
    await writeFile(path.join(dir, "settings.json"), "{ broken");
    const first = (await (await call("GET", "/api/settings")).json()) as { settings: object };
    expect(first).toMatchObject({ warning: expect.stringContaining("damaged"), damaged: true });
    const json = { ...first.settings, seller_city: "Berlin", direct_buy: true };
    expect(await (await call("PUT", "/api/settings", { json })).json()).toEqual({ settings: json, warning: null, damaged: false });
    expect(await (await call("GET", "/api/settings")).json()).toEqual({ settings: json, warning: null, damaged: false });
  });

  it("knows no currency any more", async () => {
    const { settings } = (await (await call("GET", "/api/settings")).json()) as { settings: object };
    expect(settings).not.toHaveProperty("default_currency");
    const json = { ...settings, default_currency: "EUR" };
    expect((await call("PUT", "/api/settings", { json })).status).toBe(400);
  });

  it("refuses an incomplete set, which would reset the rest", async () => {
    expect((await call("PUT", "/api/settings", { json: { seller_city: "Berlin" } })).status).toBe(400);
  });
});

describe("events", () => {
  it("names every product this server changes", async () => {
    const response = await call("GET", "/api/events");
    expect(response.headers.get("Content-Type")).toContain("text/event-stream");
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    const next = async () => JSON.parse((await reader.read()).value!.replace(/^data: /, "")) as { productId: string };
    // The state of the deletion comes first.
    await reader.read();

    const created = (await (await call("POST", "/api/products", { body: form(jpegs) })).json()) as { id: string };
    expect(await next()).toEqual({ productId: created.id });
    const url = `/api/products/${created.id}`;
    const changes: [string, string, Options][] = [
      ["PATCH", url, { json: { title: "Lampe" } }],
      ["PATCH", `${url}/listings/vinted`, { json: { title: "Lampe" } }],
      ["POST", `${url}/photos`, { body: form(jpegs) }],
      ["POST", `${url}/draft`, { json: { json: '{"title":"Lampe","description":"Zwanzig Zeichen und mehr."}' } }],
      ["DELETE", url, {}],
    ];
    for (const [method, target, options] of changes) {
      expect((await call(method, target, options)).ok).toBe(true);
      expect(await next()).toEqual({ productId: created.id });
    }
    await reader.cancel();
  });
});

describe("deleting Kleinanzeigen ads", () => {
  const url = "/api/kleinanzeigen/deletion";

  it("reads the list and starts with what was typed and shown", async () => {
    expect((await call("POST", `${url}/list`)).status).toBe(202);
    expect(deletion.load).toHaveBeenCalledOnce();
    expect((await call("POST", `${url}/start`, { json: { count: 1, ad_ids: ["11", "22"], chosen_ids: ["22"] } })).status).toBe(202);
    expect(deletion.start).toHaveBeenCalledExactlyOnceWith(1, ["11", "22"], ["22"]);
  });

  it("stops and forgets the result", async () => {
    expect((await call("POST", `${url}/stop`)).status).toBe(204);
    expect(deletion.stop).toHaveBeenCalledOnce();
    expect((await call("POST", `${url}/dismiss`)).status).toBe(204);
    expect(deletion.dismiss).toHaveBeenCalledOnce();
  });

  it("answers a refusal with 409 and its reason", async () => {
    deletion.load.mockRejectedValueOnce(new RefusedError("Listly is still publishing a product. Finish that first."));
    const refused = await call("POST", `${url}/list`);
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toContain("still publishing");
    deletion.stop.mockImplementationOnce(() => {
      throw new RefusedError("Nothing is being deleted right now.");
    });
    expect((await call("POST", `${url}/stop`)).status).toBe(409);
  });

  it("begins to delete the ad of one product", async () => {
    expect(await (await call("POST", "/api/products/p1/listings/kleinanzeigen/delete-ad")).json()).toEqual({ started: true });
    expect(deletion.removeFor).toHaveBeenCalledExactlyOnceWith("p1");
    deletion.removeFor.mockRejectedValueOnce(new RefusedError("Use the Ads page."));
    const refused = await call("POST", "/api/products/p1/listings/kleinanzeigen/delete-ad");
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toBe("Use the Ads page.");
    expect((await call("POST", "/api/products/p1/listings/vinted/delete-ad")).status).toBe(404);
  });

  it.each([
    {},
    { count: "1", ad_ids: ["11"], chosen_ids: ["11"] },
    { count: 1, chosen_ids: ["11"] },
    { count: 1, ad_ids: ["11"] },
    { count: 1, ad_ids: [11], chosen_ids: ["11"] },
    { count: 1, ad_ids: ["11"], chosen_ids: [11] },
  ])("does not start with %j", async (json) => {
    expect((await call("POST", `${url}/start`, { json })).status).toBe(400);
    expect(deletion.start).not.toHaveBeenCalled();
  });

  it.each<Record<string, string | null>>([{ Origin: "https://evil.test" }, { Origin: null }, { Host: "evil.test" }])("is not for other sites: %j", async (headers) => {
    for (const action of ["list", "start", "stop", "dismiss"]) {
      const json = action === "start" ? { count: 1, ad_ids: ["11"], chosen_ids: ["11"] } : undefined;
      expect((await call("POST", `${url}/${action}`, { json, headers })).status).toBe(403);
    }
    expect((await call("POST", "/api/products/p1/listings/kleinanzeigen/delete-ad", { headers })).status).toBe(403);
    for (const action of ["load", "start", "removeFor", "stop", "dismiss"] as const) expect(deletion[action]).not.toHaveBeenCalled();
  });

  it("tells a page that opens how far it is, and then every step", async () => {
    deletionState = { phase: "running", total: 12, deleted: 3, stopping: false };
    const reader = (await call("GET", "/api/events")).body!.pipeThrough(new TextDecoderStream()).getReader();
    const next = async () => (await reader.read()).value!;
    expect(await next()).toBe(`event: deletion\ndata: ${JSON.stringify(deletionState)}\n\n`);
    deletionChanged({ ...deletionState, deleted: 4 });
    expect(await next()).toContain('"deleted":4');
    await reader.cancel();
  });
});

describe("publishing", () => {
  it("answers 202 once the product is claimed", async () => {
    const { id } = await newProduct();
    expect((await call("POST", `/api/products/${id}/publish/vinted`)).status).toBe(202);
    expect(publisher.publish).toHaveBeenCalledWith(id, "vinted");
  });

  it("answers 409 with the reason", async () => {
    const { id } = await newProduct();
    publisher.publish.mockRejectedValueOnce(new RefusedError("Mia is publishing it"));
    const response = await call("POST", `/api/products/${id}/publish/kleinanzeigen`);
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toBe("Mia is publishing it");
  });

  it("knows no other platform", async () => {
    const { id } = await newProduct();
    for (const url of [`/api/products/${id}/publish/ebay`, `/api/products/${id}/listings/ebay/taken-down`, "/api/login/ebay/open"]) {
      expect((await call("POST", url)).status).toBe(404);
    }
    expect(publisher.publish).not.toHaveBeenCalled();
  });

  it("sends what this computer is doing with the product", async () => {
    const { id } = await newProduct();
    const progress = { platform: "vinted", state: "waiting", text: "Your turn" } as const;
    publisher.progress.mockReturnValueOnce(progress);
    expect(await (await call("GET", `/api/products/${id}`)).json()).toMatchObject({ publishing: progress });
    expect(await (await call("GET", `/api/products/${id}`)).json()).toMatchObject({ publishing: null });
  });

  it("releases a claim", async () => {
    const product = await newProduct();
    publisher.release.mockResolvedValueOnce(product);
    const response = await call("DELETE", `/api/products/${product.id}/claim`);
    expect(await response.json()).toMatchObject({ id: product.id });
  });
});

describe("what a person says about a listing", () => {
  const listed = async (kleinanzeigen: ListingStatus, vinted: ListingStatus, status: ProductStatus = "ready") => {
    const { id } = await store.create({
      notes: null,
      photos: [],
      fields: { title: "Lamp", status },
      listings: {
        kleinanzeigen: { status: kleinanzeigen, external_url: "https://x.test/1", error: "Look there", posted_at: "2026-12-24T10:00:00.000Z" },
        vinted: { status: vinted },
      },
    });
    return id;
  };
  const say = (id: string, what: string, json?: unknown) => call("POST", `/api/products/${id}/listings/kleinanzeigen/${what}`, { json });
  const now = async (id: string) => {
    const product = (await store.get(id))!;
    return [product.status, ...product.listings.map((listing) => listing.status)];
  };

  it("it is online", async () => {
    const id = await listed("check", "pending");
    expect((await say(id, "resolve", { online: true })).status).toBe(200);
    expect(await now(id)).toEqual(["published", "published", "pending"]);
    expect((await store.get(id))!.listings[0]!.error).toBeNull();
  });

  it("it is not online", async () => {
    const id = await listed("check", "pending");
    await say(id, "resolve", { online: false });
    expect(await now(id)).toEqual(["ready", "pending", "pending"]);
    expect((await store.get(id))!.listings[0]).toMatchObject({ error: null, external_url: null, posted_at: null });
  });

  it.each<[ListingStatus, ProductStatus]>([
    ["pending", "ready"],
    ["failed", "ready"],
    ["published", "published"],
    ["check", "published"],
  ])("it was taken down, while the other listing is %s", async (other, status) => {
    const id = await listed("published", other, "published");
    expect((await say(id, "taken-down")).status).toBe(200);
    expect(await now(id)).toEqual([status, "pending", other]);
    expect((await store.get(id))!.listings[0]).toMatchObject({ external_url: null, posted_at: null });
  });

  it("never changes a sold product", async () => {
    const id = await listed("published", "pending", "sold");
    await say(id, "taken-down");
    expect((await store.get(id))!.status).toBe("sold");
    const other = await listed("check", "pending", "sold");
    await say(other, "resolve", { online: true });
    expect((await store.get(other))!.status).toBe("sold");
  });

  it.each<[string, ListingStatus, unknown, number]>([
    ["resolve", "pending", { online: true }, 409],
    ["resolve", "published", { online: false }, 409],
    ["resolve", "check", { online: "yes" }, 400],
    ["taken-down", "check", undefined, 409],
    ["taken-down", "pending", undefined, 409],
  ])("%s is refused for a listing that is %s with %j", async (what, status, json, code) => {
    const id = await listed(status, "pending");
    expect((await say(id, what, json)).status).toBe(code);
    expect(await now(id)).toEqual(["ready", status, "pending"]);
  });

  it("is refused while the listing is being published", async () => {
    const id = await listed("check", "pending");
    await store.setClaim(id, { by: "Mia", since: "2026-12-24T10:00:00.000Z", platform: "kleinanzeigen" });
    expect((await say(id, "resolve", { online: false })).status).toBe(409);
  });
});

describe("the platforms", () => {
  it("opens and ends the sign-in", async () => {
    expect((await call("POST", "/api/login/vinted/open")).status).toBe(204);
    expect(sessions.openSignIn).toHaveBeenCalledWith("vinted");
    expect((await call("POST", "/api/login/vinted/done")).status).toBe(204);
    expect(sessions.finishSignIn).toHaveBeenCalledWith("vinted");
  });

  it("is refused while something else is going on", async () => {
    sessions.openSignIn.mockRejectedValueOnce(new RefusedError("Listly is still publishing a product."));
    expect((await call("POST", "/api/login/vinted/open")).status).toBe(409);
  });

  it("refreshes the categories", async () => {
    expect(await (await call("POST", "/api/categories/kleinanzeigen")).json()).toEqual({ count: 12 });
  });
});

describe("sales", () => {
  const SALE = { edit: false, price_cents: 1250, date: "2026-03-05", platform: "vinted", sold_by: "Mia" };
  const sell = (id: string, changes: object = {}) => call("POST", `/api/products/${id}/sale`, { json: { ...SALE, ...changes } });
  /** A sale as the migration left it. */
  const migrated = async (sale: object) =>
    (await store.create({ notes: null, photos: [], fields: { title: "Old", status: "sold" }, sale })).id;

  it("names the person at this computer", async () => {
    expect(await (await call("GET", "/api/me")).json()).toEqual({ user: "Ben", storage: "notion" });
  });

  it.each(["draft", "ready", "published", "archived"] as const)("records the sale of a %s product", async (status) => {
    const { id } = await newProduct(status);
    const response = await sell(id);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "sold", sale: { price_cents: 1250, sold_by: "Mia" } });
    expect((await store.get(id))!.sale).toEqual({
      price_cents: 1250,
      sold_at: "2026-03-05T12:00:00.000Z",
      platform: "vinted",
      sold_by: "Mia",
    });
  });

  it("takes a product that was given away", async () => {
    const { id } = await newProduct();
    expect((await sell(id, { price_cents: 0 })).status).toBe(200);
  });

  it("takes today in Berlin, even when it is still yesterday elsewhere", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-31T23:30:00.000Z"));
    const { id } = await newProduct();
    expect((await sell(id, { date: "2027-01-02" })).status).toBe(400);
    expect((await sell(id, { date: "2027-01-01" })).status).toBe(200);
  });

  it.each([
    { price_cents: -1 },
    { price_cents: 12.5 },
    { price_cents: null },
    { date: "2999-01-01" },
    { date: "2026-02-30" },
    { date: "5.3.2026" },
    { date: null },
    { platform: "ebay" },
    { platform: null },
    { sold_by: "  " },
    { sold_by: null },
    { edit: undefined },
  ])("refuses %j and writes nothing", async (changes) => {
    const { id } = await newProduct();
    expect((await sell(id, changes)).status).toBe(400);
    expect(notion.count("pages.update")).toBe(0);
  });

  it("is refused while somebody is publishing the product", async () => {
    const { id } = await newProduct("ready");
    await store.setClaim(id, { by: "Mia", since: "2026-12-24T10:00:00.000Z", platform: "vinted" });
    const response = await sell(id);
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toContain("Mia");
    expect(await store.get(id)).toMatchObject({ status: "ready", sale: null });
  });

  it.each(["0025-03-05", "1999-12-31"])("refuses the day %s, before 2000", async (date) => {
    const { id } = await newProduct();
    const response = await sell(id, { date });
    expect(response.status).toBe(400);
    expect(await errorOf(response)).toBe("The date of the sale cannot be before 2000. Check the year.");
    expect(notion.count("pages.update")).toBe(0);
  });

  it("does not let a second new sale replace the first", async () => {
    const { id } = await newProduct();
    await sell(id);
    const writes = notion.count("pages.update");
    const response = await sell(id, { price_cents: 100, sold_by: "Ben" });
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toBe(
      "Mia has already recorded this product as sold on 5 Mar 2026 for 12,50 €. To change that, press Cancel and use Edit sale.",
    );
    expect(notion.count("pages.update")).toBe(writes);
  });

  it("says as much as it knows about the first sale", async () => {
    const id = await migrated({});
    expect(await errorOf(await sell(id))).toContain(
      "Somebody has already recorded this product as sold on a date not recorded for a price not recorded.",
    );
  });

  it("can correct a date typed wrongly into Notion, or leave it", async () => {
    const id = await migrated({ price_cents: 500, sold_at: "0025-03-05T12:00:00.000Z" });
    expect(await (await call("GET", "/api/sales")).json()).toMatchObject({ years: [], undated: [{ id, date: null }] });
    expect((await sell(id, { edit: true, date: null, platform: null, sold_by: null })).status).toBe(200);
    expect((await sell(id, { edit: true, date: "2025-03-05", platform: null, sold_by: null })).status).toBe(200);
    expect((await store.get(id))!.sale!.sold_at).toBe("2025-03-05T12:00:00.000Z");
  });

  it("can be corrected", async () => {
    const { id } = await newProduct();
    await sell(id);
    expect((await sell(id, { edit: true, price_cents: 900, date: "2026-04-01", platform: "other" })).status).toBe(200);
    expect((await store.get(id))!.sale).toMatchObject({ price_cents: 900, sold_at: "2026-04-01T12:00:00.000Z", platform: "other" });
  });

  it("keeps what somebody else corrected meanwhile when only another part is changed", async () => {
    const { id } = await newProduct();
    await sell(id);
    await store.setSale(id, { price_cents: 2500, sold_by: "Ben" });
    const response = await call("POST", `/api/products/${id}/sale`, { json: { edit: true, platform: "other" } });
    expect(response.status).toBe(200);
    expect((await store.get(id))!.sale).toEqual({
      price_cents: 2500,
      sold_at: "2026-03-05T12:00:00.000Z",
      platform: "other",
      sold_by: "Ben",
    });
  });

  it("writes only the parts that were sent", async () => {
    const { id } = await newProduct();
    await sell(id);
    const setSale = vi.spyOn(store, "setSale");
    await call("POST", `/api/products/${id}/sale`, { json: { edit: true, sold_by: "Ben" } });
    expect(setSale).toHaveBeenCalledExactlyOnceWith(id, { sold_by: "Ben" });
    setSale.mockRestore();
  });

  it("cannot be corrected in part when it is no longer there, or has no price", async () => {
    const { id } = await newProduct();
    const gone = await call("POST", `/api/products/${id}/sale`, { json: { edit: true, platform: "other" } });
    expect(gone.status).toBe(400);
    expect(await errorOf(gone)).toContain("no longer recorded as sold");
    const old = await call("POST", `/api/products/${await migrated({})}/sale`, { json: { edit: true, platform: "other" } });
    expect(old.status).toBe(400);
    expect(await errorOf(old)).toContain("Enter the price");
  });

  it("cannot be corrected when the product is not recorded as sold any more, however much is sent", async () => {
    const { id } = await newProduct();
    const response = await sell(id, { edit: true });
    expect(response.status).toBe(400);
    expect(await errorOf(response)).toContain("no longer recorded as sold");
    expect(await store.get(id)).toMatchObject({ status: "draft", sale: null });
  });

  it("needs every part when it is new", async () => {
    const { id } = await newProduct();
    for (const part of ["price_cents", "date", "platform", "sold_by"]) {
      expect((await sell(id, { [part]: undefined })).status).toBe(400);
    }
  });

  it("keeps the time of a sale whose date stays", async () => {
    const id = await migrated({ price_cents: 500, sold_at: "2025-12-31T22:30:00.000Z" });
    await sell(id, { edit: true, date: "2025-12-31" });
    expect((await store.get(id))!.sale!.sold_at).toBe("2025-12-31T22:30:00.000Z");
  });

  it("can be corrected without inventing what was never recorded", async () => {
    const id = await migrated({ price_cents: 500 });
    expect((await sell(id, { edit: true, date: null, platform: null, sold_by: null })).status).toBe(200);
    expect((await store.get(id))!.sale).toEqual({ price_cents: 1250, sold_at: null, platform: null, sold_by: null });
  });

  it("does not let a recorded part be emptied", async () => {
    const { id } = await newProduct();
    await sell(id);
    for (const part of ["date", "platform", "sold_by"]) expect((await sell(id, { edit: true, [part]: null })).status).toBe(400);
  });

  it("leaves a sold product sold when its listing is taken down", async () => {
    const { id } = await newProduct("published");
    await store.patchListing(id, "vinted", { status: "published", external_url: "https://x.test/1" });
    const recorded = await (await sell(id)).json();
    // The listing stays as it is until the person says it is gone.
    expect(recorded).toMatchObject({ listings: [{ status: "pending" }, { status: "published" }] });
    expect((await call("POST", `/api/products/${id}/listings/vinted/taken-down`)).status).toBe(200);
    expect(await store.get(id)).toMatchObject({
      status: "sold",
      sale: { price_cents: 1250 },
      listings: [{ status: "pending" }, { status: "pending", external_url: null }],
    });
  });

  it("keeps a sold product", async () => {
    const { id } = await newProduct();
    await sell(id);
    expect((await call("DELETE", `/api/products/${id}`)).status).toBe(409);
  });

  it("adds them up for a year, the newest one by default", async () => {
    await migrated({ price_cents: 500, sold_at: "2024-05-01T12:00:00.000Z" });
    await migrated({ price_cents: 700 });
    const { id } = await newProduct("draft", jpegs.slice(0, 1));
    await sell(id);

    const newest = await (await call("GET", "/api/sales")).json();
    expect(newest).toMatchObject({
      years: [2026, 2024],
      year: 2026,
      months: [{ month: "2026-03", count: 1, total_cents: 1250 }],
      year_total_cents: 1250,
      year_count: 1,
      sales: [{ id, date: "2026-03-05" }],
      undated: [{ price_cents: 700 }],
    });
    const older = await (await call("GET", "/api/sales?year=2024")).json();
    expect(older).toMatchObject({ year: 2024, year_total_cents: 500, sales: [{ price_cents: 500 }] });
    expect(JSON.stringify(newest)).not.toMatch(/signature|files\.test/);
    expect((await call("GET", "/api/sales?year=last")).status).toBe(400);
  });

  it("has no year when nothing was sold", async () => {
    expect(await (await call("GET", "/api/sales")).json()).toMatchObject({ years: [], year: null, sales: [], undated: [] });
  });
});
