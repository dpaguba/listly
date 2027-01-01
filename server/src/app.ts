import { readFile } from "node:fs/promises";
import path from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { compress } from "hono/compress";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { streamSSE } from "hono/streaming";
import { z } from "zod";
import type { Sessions } from "./browser/sessions.js";
import { RefusedError } from "./claim.js";
import type { Deletion, DeletionState } from "./deletion.js";
import type { ProductEvents } from "./events.js";
import { resolveCheck, takenDown } from "./listing-status.js";
import { messageFor } from "./messages.js";
import {
  ListingPatchSchema,
  ListingPlatformSchema,
  MAX_PHOTOS,
  ProductPatchSchema,
  ProductStatusSchema,
  type ListingPlatform,
  type Product,
  type ProductStore,
} from "./model.js";
import type { PhotoCache } from "./photo-cache.js";
import { fillPhotoFolder } from "./photo-folder.js";
import type { ProductList } from "./product-list.js";
import { buildPrompt, draftChanges, parseDraft, type Draft } from "./prompt.js";
import type { Publisher } from "./publish.js";
import { alreadyRecorded, SaleInputSchema, saleUpdate } from "./record-sale.js";
import { salesOf, summarize, yearsOf } from "./sales.js";
import { SettingsSchema, type SettingsStore } from "./settings.js";
import type { Storage } from "./storage.js";

const FOREVER = "max-age=31536000, immutable";

export interface AppDeps {
  /** For everything that decides or writes. It has to be the one of `products`. */
  store: ProductStore;
  /** Kept in memory, only for showing. */
  products: ProductList;
  photoCache: PhotoCache;
  normalizePhoto(input: Buffer, name: string): Promise<Buffer>;
  settings: SettingsStore;
  publisher: Publisher;
  sessions: Sessions;
  deletion: Deletion;
  events: ProductEvents;
  /** Shows a folder in the Finder or the Explorer. */
  openFolder(folder: string): Promise<unknown>;
  /** Without a built frontend only the API is served. */
  dirs: { categories: string; photoFolders: string; frontend: string | null };
  port: number;
  /** Name of the person at this computer. */
  user: string;
  storage: Storage["kind"];
  /** Further origins the page may come from, which is Vite during development. */
  devOrigins?: string[];
}

/** "sold" and "published" are set by recording a sale and by publishing. */
const ProductChangeSchema = ProductPatchSchema.extend({ status: z.enum(["draft", "ready", "discarded", "archived"]).optional() }).strict();
/** The rest of a listing is the result of publishing. */
const ListingChangeSchema = ListingPatchSchema.omit({ status: true, external_url: true, posted_at: true }).strict();
const ResolveSchema = z.object({ online: z.boolean() }).strict();
const DeletionStartSchema = z.object({ count: z.number(), ad_ids: z.array(z.string()), chosen_ids: z.array(z.string()) }).strict();
const DraftRequestSchema = z.object({ json: z.string() });
const YearSchema = z.string().regex(/^\d{4}$/).transform(Number).optional();

export function createApp(deps: AppDeps): Hono {
  const { store, events, publisher, sessions, deletion } = deps;
  const app = new Hono();

  /** Products as last read. The photo route uses them, so that a page full of photos does not
   * cost one Notion request each. */
  const known = new Map<string, Promise<Product | null>>();

  function remember(product: Product): Product {
    known.set(product.id, Promise.resolve(product));
    return product;
  }

  async function read(id: string): Promise<Product> {
    const reading = store.get(id);
    known.set(id, reading);
    try {
      const product = await reading;
      if (product) return product;
    } catch (error) {
      if (known.get(id) === reading) known.delete(id);
      throw error;
    }
    if (known.get(id) === reading) known.delete(id);
    throw fail(404, "This product no longer exists");
  }

  /** The product as the page gets it: the signed photo URLs stay on the server. */
  function forPage(product: Product) {
    const photos = product.photos.map(({ key, name }) => ({ key, name }));
    return { ...product, photos, publishing: publisher.progress(product) };
  }

  function changed(product: Product): Product {
    events.emit(product.id);
    return remember(product);
  }

  async function normalizeAll(files: File[]): Promise<Buffer[]> {
    const photos: Buffer[] = [];
    for (const file of files) {
      const input = Buffer.from(await file.arrayBuffer());
      photos.push(
        await deps.normalizePhoto(input, file.name).catch((error: Error) => {
          throw fail(400, error.message);
        }),
      );
    }
    return photos;
  }

  app.use(ownPageOnly(deps.port, deps.devOrigins ?? []));
  app.use("/api/*", async (c, next) => {
    await next();
    if (!c.res.headers.has("Cache-Control")) c.header("Cache-Control", "no-store");
  });
  app.onError((error, c) => {
    const status = error instanceof HTTPException ? error.status : error instanceof RefusedError ? 409 : 500;
    return c.json({ error: messageFor(error) }, status);
  });

  app.use("/api/products/:id{.+}", async (c, next) => {
    // The ID becomes part of a Notion URL and of a folder name.
    const id = c.req.path.split("/")[3] ?? "";
    if (!/^[\w-]+$/.test(id)) throw fail(404, "This product no longer exists");
    await next();
  });

  app.get("/api/products", async (c) => {
    const status = check(ProductStatusSchema.optional(), c.req.query("status") || undefined);
    const products = await deps.products.read(freshness(c));
    products.forEach(remember);
    return c.json(products.filter((product) => !status || product.status === status).map(forPage));
  });

  app.post("/api/products", async (c) => {
    const form = await readForm(c);
    checkPhotoCount(form.files.length);
    // Every photo must be readable before anything reaches Notion.
    const photos = await normalizeAll(form.files);
    return c.json(forPage(changed(await store.create({ notes: form.notes, photos }))), 201);
  });

  app.get("/api/products/:id", async (c) => c.json(forPage(await read(c.req.param("id")))));

  app.patch("/api/products/:id", async (c) => {
    const id = c.req.param("id");
    const patch = check(ProductChangeSchema, await readJson(c));
    if (patch.status) {
      const product = await read(id);
      const { status } = product;
      if (status === "sold" || status === "published") throw fail(409, `This product is ${status}, so its status cannot be changed`);
      const reason = patch.status === "discarded" ? whyInUse(product) : null;
      if (reason) throw fail(409, reason);
    }
    return c.json(forPage(changed(await store.patch(id, patch))));
  });

  app.delete("/api/products/:id", async (c) => {
    const product = await read(c.req.param("id"));
    const reason = whyKept(product);
    if (reason) throw fail(409, reason);
    await store.trash(product.id);
    known.delete(product.id);
    events.emit(product.id);
    return c.body(null, 204);
  });

  app.post("/api/products/:id/photos", async (c) => {
    const { files } = await readForm(c);
    const { id, photos: existing } = await read(c.req.param("id"));
    checkPhotoCount(existing.length + files.length);
    return c.json(forPage(changed(await store.addPhotos(id, await normalizeAll(files)))));
  });

  async function productWithPhoto(id: string, key: string): Promise<Product> {
    const last = await (known.get(id) ?? read(id));
    // A photo added in Notion since then shows up only after another read.
    return last?.photos.some((photo) => photo.key === key) ? last : read(id);
  }

  async function sendPhoto(c: Context, file: string | null, type: string) {
    if (!file) throw fail(404, "This photo is no longer on the product");
    const bytes = new Uint8Array(await readFile(file));
    // The key belongs to one upload, so the picture behind it never changes.
    c.header("Cache-Control", `private, ${FOREVER}`);
    c.header("Content-Type", type);
    return c.body(bytes);
  }

  app.get("/api/products/:id/photos/:key", async (c) => {
    const { id, key } = c.req.param();
    return sendPhoto(c, await deps.photoCache.pathFor(await productWithPhoto(id, key), key), "image/jpeg");
  });

  // The only other size there is, so that nobody can fill the disk with sizes.
  app.get("/api/products/:id/photos/:key/thumb", async (c) => {
    const { id, key } = c.req.param();
    return sendPhoto(c, await deps.photoCache.thumbnailFor(await productWithPhoto(id, key), key), "image/webp");
  });

  app.get("/api/products/:id/prompt", async (c) => {
    const product = await read(c.req.param("id"));
    const { settings } = await deps.settings.read();
    return c.json({ prompt: await buildPrompt(product, deps.dirs.categories, settings), photo_count: product.photos.length });
  });

  app.post("/api/products/:id/draft", async (c) => {
    const draft = readDraft(check(DraftRequestSchema, await readJson(c)).json);
    const { id, status } = await read(c.req.param("id"));
    const { fields, listings } = draftChanges(draft);
    // A new text does not make a sold or published product unsold.
    if (status === "draft") fields.status = "ready";
    return c.json(forPage(changed(await store.patchWithListings(id, fields, listings))));
  });

  app.patch("/api/products/:id/listings/:platform", async (c) => {
    const platform = platformOf(c);
    const patch = check(ListingChangeSchema, await readJson(c));
    return c.json(forPage(changed(await store.patchListing(c.req.param("id"), platform, patch))));
  });

  app.post("/api/products/:id/publish/:platform", async (c) => {
    // The result comes later, through the product and its events.
    await publisher.publish(c.req.param("id"), platformOf(c));
    return c.json({ started: true }, 202);
  });

  app.post("/api/products/:id/listings/:platform/resolve", async (c) => {
    const platform = platformOf(c);
    const { online } = check(ResolveSchema, await readJson(c));
    const product = await read(c.req.param("id"));
    return c.json(forPage(changed(await resolveCheck(store, product, platform, online))));
  });

  app.post("/api/products/:id/listings/:platform/taken-down", async (c) => {
    const platform = platformOf(c);
    const product = await read(c.req.param("id"));
    return c.json(forPage(changed(await takenDown(store, product, platform))));
  });

  app.post("/api/products/:id/sale", async (c) => {
    const input = check(SaleInputSchema, await readJson(c));
    const product = await read(c.req.param("id"));
    // The publish that holds the claim may be about to put the product online.
    if (product.claim) {
      throw fail(409, `This product is being published by ${product.claim.by ?? "somebody"}. Record the sale when that is finished, or release it.`);
    }
    const first = alreadyRecorded(product, input);
    if (first) throw fail(409, first);
    const sale = saleUpdate(product, input);
    if (typeof sale === "string") throw fail(400, sale);
    return c.json(forPage(changed(await store.setSale(product.id, sale))));
  });

  app.get("/api/sales", async (c) => {
    const asked = check(YearSchema, c.req.query("year") || undefined);
    const products = await deps.products.read(freshness(c));
    // The page shows their photos.
    products.forEach(remember);
    const years = yearsOf(products);
    const year = asked ?? years[0] ?? null;
    const sales = salesOf(products);
    return c.json({
      years,
      year,
      ...summarize(products, year ?? undefined),
      sales: sales.filter(({ date }) => date && Number(date.slice(0, 4)) === year),
      undated: sales.filter(({ date }) => !date),
    });
  });

  app.get("/api/me", (c) => c.json({ user: deps.user, storage: deps.storage }));

  app.delete("/api/products/:id/claim", async (c) =>
    c.json(forPage(changed(await publisher.release(c.req.param("id"))))),
  );

  app.post("/api/login/:platform/open", async (c) => {
    await sessions.openSignIn(platformOf(c));
    return c.body(null, 204);
  });

  app.post("/api/login/:platform/done", async (c) => {
    await sessions.finishSignIn(platformOf(c));
    return c.body(null, 204);
  });

  app.post("/api/categories/:platform", async (c) => c.json({ count: await sessions.refreshCategories(platformOf(c)) }));

  // How the deletion goes on is told through the events.
  app.post("/api/kleinanzeigen/deletion/list", async (c) => {
    await deletion.load();
    return c.json({ started: true }, 202);
  });

  app.post("/api/kleinanzeigen/deletion/start", async (c) => {
    const { count, ad_ids, chosen_ids } = check(DeletionStartSchema, await readJson(c));
    await deletion.start(count, ad_ids, chosen_ids);
    return c.json({ started: true }, 202);
  });

  app.post("/api/products/:id/listings/kleinanzeigen/delete-ad", async (c) => {
    await deletion.removeFor(c.req.param("id"));
    return c.json({ started: true }, 202);
  });

  app.post("/api/kleinanzeigen/deletion/stop", (c) => {
    deletion.stop();
    return c.body(null, 204);
  });

  app.post("/api/kleinanzeigen/deletion/dismiss", (c) => {
    deletion.dismiss();
    return c.body(null, 204);
  });

  app.post("/api/products/:id/open-folder", async (c) => {
    const product = await read(c.req.param("id"));
    if (product.photos.length === 0) throw fail(409, "This product has no photos");
    const folder = path.join(deps.dirs.photoFolders, product.id);
    await fillPhotoFolder(folder, await deps.photoCache.ensureCached(product));
    await deps.openFolder(folder);
    return c.json({ folder });
  });

  app.get("/api/settings", async (c) => c.json(await deps.settings.read()));

  app.put("/api/settings", async (c) => {
    const settings = await deps.settings.write(check(SettingsSchema, await readJson(c)));
    return c.json({ settings, warning: null, damaged: false });
  });

  app.get("/api/events", (c) =>
    streamSSE(c, async (stream) => {
      await new Promise<void>((resolve) => {
        const sendDeletion = (state: DeletionState) => {
          void stream.writeSSE({ event: "deletion", data: JSON.stringify(state) });
        };
        // A page that was reloaded has to find a running deletion again.
        sendDeletion(deletion.state());
        const subscriptions = [
          deletion.subscribe(sendDeletion),
          events.subscribe((productId) => {
            void stream.writeSSE({ data: JSON.stringify({ productId }) });
          }),
        ];
        stream.onAbort(() => {
          for (const unsubscribe of subscriptions) unsubscribe();
          resolve();
        });
      });
    }),
  );

  app.all("/api/*", () => {
    throw fail(404, "There is no such address");
  });
  if (deps.dirs.frontend) servePage(app, deps.dirs.frontend);

  return app;
}

export function servePage(app: Hono, root: string): void {
  app.use("/assets/*", compress());
  // The name of a built file contains a hash of its content.
  app.use("/assets/*", serveStatic({ root, onFound: (_file, c) => c.header("Cache-Control", `public, ${FOREVER}`) }));
  const index = serveStatic({ root, path: "index.html", onFound: (_file, c) => c.header("Cache-Control", "no-cache") });
  // Every screen has an address of its own, and the page itself finds out which one it is.
  app.use((c, next) => (c.req.path.includes(".") || c.req.path.startsWith("/assets/") ? next() : index(c, next)));
}

/** The page asks for a fresh list behind the one it already shows. */
function freshness(c: Context): { fresh: boolean } {
  return { fresh: c.req.query("fresh") === "1" };
}

/** Keeps other websites out. They can make this browser send requests here, and with a DNS trick
 * even under a name of their own, which is why the Host is checked too. */
export function ownPageOnly(port: number, devOrigins: string[]): MiddlewareHandler {
  // URL leaves out port 80, as browsers do.
  const hosts = ["127.0.0.1", "localhost"].map((name) => new URL(`http://${name}:${port}`).host);
  const origins = [...hosts.map((host) => `http://${host}`), ...devOrigins];
  return async (c, next) => {
    const origin = c.req.header("Origin");
    const site = c.req.header("Sec-Fetch-Site");
    const reads = c.req.method === "GET" || c.req.method === "HEAD";
    const allowed =
      hosts.includes(c.req.header("Host") ?? "") &&
      (origin === undefined
        ? site === "same-origin" || (reads && isOwnRead(c.req.path, site))
        : origins.includes(origin));
    if (!allowed) throw fail(403, "Listly answers only its own page");
    await next();
    c.header("Content-Security-Policy", "frame-ancestors 'none'");
    c.header("X-Content-Type-Options", "nosniff");
  };
}

/** A read without an Origin. Anybody may link to the page, but the API is not for other sites,
 * not even as an image. "none" is an address typed by the person. */
function isOwnRead(url: string, site: string | undefined): boolean {
  return site === undefined || site === "none" || !url.startsWith("/api/");
}

function whyKept(product: Product): string | null {
  if (product.status === "discarded") {
    return "This product was thrown away and stays as a record. Bring it back first if you want to delete it.";
  }
  if (product.status !== "draft" && product.status !== "ready") {
    return `This product is ${product.status}. Only drafts and ready products can be deleted.`;
  }
  return whyInUse(product);
}

/** Why it can be neither deleted nor thrown away: it is being published, or people may see it online. */
function whyInUse(product: Product): string | null {
  if (product.claim) return `This product is being published by ${product.claim.by ?? "somebody"}.`;
  if (product.listings.some(({ status }) => status === "published" || status === "check")) {
    return "This product is or may be online. Take its listing down first.";
  }
  return null;
}

function fail(status: 400 | 403 | 404 | 409, message: string): HTTPException {
  return new HTTPException(status, { message });
}

function platformOf(c: Context): ListingPlatform {
  const platform = ListingPlatformSchema.safeParse(c.req.param("platform"));
  if (!platform.success) throw fail(404, "There is no such platform");
  return platform.data;
}

function check<T extends z.ZodTypeAny>(schema: T, value: unknown): z.infer<T> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issues = result.error.issues.map((issue) => [...issue.path, issue.message].join(": "));
  throw fail(400, issues.join("\n"));
}

export async function readJson(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw fail(400, "The request is not valid JSON");
  }
}

async function readForm(c: Context): Promise<{ notes: string | null; files: File[] }> {
  let form: FormData;
  try {
    form = await c.req.formData();
  } catch {
    throw fail(400, "The photos did not arrive completely. Try again.");
  }
  const notes = form.get("notes");
  const files = form.getAll("files").filter((entry): entry is File => entry instanceof File);
  if (files.length === 0) throw fail(400, "Add at least one photo");
  return { notes: (typeof notes === "string" && notes.trim()) || null, files };
}

function readDraft(json: string): Draft {
  try {
    return parseDraft(json);
  } catch (error) {
    throw fail(400, (error as Error).message);
  }
}

function checkPhotoCount(count: number): void {
  if (count > MAX_PHOTOS) throw fail(400, `A product can have at most ${MAX_PHOTOS} photos, this would make ${count}`);
}
