import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp, { type Sharp } from "sharp";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Photo, Product } from "../src/model.js";
import { createPhotoCache } from "../src/photo-cache.js";
import { normalizePhoto } from "../src/photos.js";

let jpeg: Buffer;
let png: Buffer;
let root: string;
let dir: string;

beforeAll(async () => {
  const image = () => sharp({ create: { width: 8, height: 8, channels: 3, background: "red" } });
  // Full quality, so that a recompression would change the bytes.
  jpeg = await image().jpeg({ quality: 100 }).toBuffer();
  png = await image().png().toBuffer();
});

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "listly-"));
  dir = path.join(root, "photo-cache");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const ok = (bytes: Buffer) => new Response(new Uint8Array(bytes));

function photo(name: string, signature = "old"): Photo {
  const key = createHash("sha256").update(name).digest("hex");
  return { key, name, url: `https://files.test/${key}?signature=${signature}` };
}

const product = (...photos: Photo[]) => ({ id: "page-1", photos }) as Product;

function setup(respond: (url: string) => Response | Promise<Response> = () => ok(jpeg), fresh?: Product | null) {
  const fetch = vi.fn(async (input: string | URL | Request) => respond(String(input)));
  const get = vi.fn(async (_id: string) => fresh ?? null);
  return { fetch, get, cache: createPhotoCache({ dir, store: { get }, fetch }) };
}

/** Old signed URLs are refused, fresh ones work. */
const expiring = (url: string) => (url.endsWith("old") ? new Response("expired", { status: 403 }) : ok(jpeg));

const blank = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "red" } });

/** The cached bytes of a photo whose download gives these bytes. */
async function cached(bytes: Buffer): Promise<Buffer> {
  const { cache } = setup(() => ok(bytes));
  const item = photo(`${createHash("sha256").update(bytes).digest("hex")}.jpg`);
  return readFile((await cache.pathFor(product(item), item.key))!);
}

/** Adds an APP13 segment with a caption, the way photo editors store IPTC. */
function withIptc(source: Buffer): Buffer {
  const data = Buffer.from("Photoshop 3.0\x008BIM\x04\x04\x00\x00\x00\x00\x00\x08\x1c\x02\x78\x00\x03cap", "latin1");
  const header = Buffer.from([0xff, 0xed, 0, data.length + 2]);
  return Buffer.concat([source.subarray(0, 2), header, data, source.subarray(2)]);
}

const files = () => readdir(dir).catch(() => []);

describe("ensureCached", () => {
  it("returns absolute paths in photo order and stores JPEG bytes untouched", async () => {
    const [a, b] = [photo("a.jpg"), photo("b.jpg")];
    const second = Buffer.concat([jpeg, Buffer.from("b")]);
    const { cache } = setup((url) => ok(url.includes(a.key) ? jpeg : second));
    const paths = await cache.ensureCached(product(a, b));
    expect(paths).toEqual([path.join(dir, `${a.key}.jpg`), path.join(dir, `${b.key}.jpg`)]);
    expect(paths.every((file) => path.isAbsolute(file))).toBe(true);
    expect(await readFile(paths[0]!)).toEqual(jpeg);
    expect(await readFile(paths[1]!)).toEqual(second);
  });

  it.each([
    ["no metadata", (image: Sharp) => image],
    ["only a colour profile", (image: Sharp) => image.withIccProfile("p3")],
  ])("stores a JPEG of 2000 px with %s untouched", async (_, prepare) => {
    const original = await prepare(blank(2000, 1000)).jpeg({ quality: 100 }).toBuffer();
    expect(await cached(original)).toEqual(original);
  });

  it.each([
    ["normalized JPEG", () => sharp({ create: { width: 3000, height: 100, channels: 3, background: "red" } }).jpeg().toBuffer()],
    ["normalized HEIC", async () => readFileSync(new URL("./fixtures/upright.heic", import.meta.url))],
    ["normalized rotated HEIC", async () => readFileSync(new URL("./fixtures/rotated.heic", import.meta.url))],
  ])("keeps a %s, as Listly stores it, byte for byte", async (_, source) => {
    const stored = await normalizePhoto(await source(), "a");
    expect(await cached(stored)).toEqual(stored);
  });

  it("removes the location from a JPEG added by hand and keeps it upright", async () => {
    const original = await blank(64, 32)
      .jpeg()
      .withExif({ IFD3: { GPSLatitudeRef: "N", GPSLatitude: "52/1 31/1 0/1" } })
      .withMetadata({ orientation: 6 })
      .toBuffer();
    expect((await sharp(original).metadata()).exif).toBeDefined();
    const { exif, orientation, width, height } = await sharp(await cached(original)).metadata();
    expect({ exif, orientation, width, height }).toEqual({ width: 32, height: 64 });
  });

  it.each([
    ["XMP", () => blank(8, 8).jpeg().withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"></x:xmpmeta>').toBuffer(), "xmp"],
    ["IPTC", async () => withIptc(await blank(8, 8).jpeg().toBuffer()), "iptc"],
  ] as const)("removes %s from a JPEG added by hand", async (_, source, field) => {
    const original = await source();
    expect((await sharp(original).metadata())[field]).toBeDefined();
    expect((await sharp(await cached(original)).metadata())[field]).toBeUndefined();
  });

  it("shrinks a large JPEG added by hand", async () => {
    const { width, height } = await sharp(await cached(await blank(4000, 3000).jpeg().toBuffer())).metadata();
    expect({ width, height }).toEqual({ width: 2000, height: 1500 });
  });

  it("converts another format to JPEG, whatever the name says", async () => {
    const { cache } = setup(() => ok(png));
    const [file] = await cache.ensureCached(product(photo("hand-added.jpg")));
    expect((await sharp(await readFile(file!)).metadata()).format).toBe("jpeg");
  });

  it("does not download a cached photo again", async () => {
    const { cache, fetch } = setup();
    const item = product(photo("a.jpg"));
    expect(await cache.ensureCached(item)).toEqual(await cache.ensureCached(item));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("downloads once for requests made at the same time", async () => {
    const { cache, fetch } = setup();
    const a = photo("a.jpg");
    const [list, one] = await Promise.all([cache.ensureCached(product(a)), cache.pathFor(product(a), a.key)]);
    expect(list).toEqual([one]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("downloads only a few photos at a time", async () => {
    const waiting: (() => void)[] = [];
    const { cache, fetch } = setup(
      () => new Promise<Response>((resolve) => waiting.push(() => resolve(ok(jpeg)))),
    );
    const photos = Array.from({ length: 20 }, (_, i) => photo(`${i}.jpg`));
    // Separate calls, the way a grid of thumbnails asks for them.
    const all = Promise.all(photos.map((p) => cache.pathFor(product(...photos), p.key)));
    let done = 0;
    while (done < photos.length) {
      await vi.waitFor(() => expect(waiting.length).toBeGreaterThan(0));
      expect(fetch.mock.calls.length - done).toBeLessThanOrEqual(4);
      waiting.shift()!();
      done++;
    }
    expect(await all).toHaveLength(20);
  });

  it("reads the product again, once, when the URLs have expired", async () => {
    const names = ["a.jpg", "b.jpg", "c.jpg", "d.jpg", "e.jpg", "f.jpg"];
    const { cache, get } = setup(expiring, product(...names.map((name) => photo(name, "new"))));
    const paths = await cache.ensureCached(product(...names.map((name) => photo(name))));
    expect(paths).toHaveLength(6);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith("page-1");
  });

  it("gives up when the fresh URL is refused too, without showing it", async () => {
    const refused = () => new Response("no", { status: 403 });
    const { cache, get, fetch } = setup(refused, product(photo("a.jpg", "secret")));
    const error = await cache.ensureCached(product(photo("a.jpg"))).catch((e: Error) => e);
    expect(String(error)).toContain("a.jpg");
    expect(String(error)).toContain("403");
    expect(String(error)).not.toContain("signature");
    expect(get).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["the photo", product()],
    ["the product", null],
  ])("names the photo when %s is gone after the re-read", async (_, fresh) => {
    const { cache } = setup(expiring, fresh);
    await expect(cache.ensureCached(product(photo("lamp.jpg")))).rejects.toThrow("lamp.jpg");
  });

  it("keeps the signed URL out of network errors", async () => {
    const { cache } = setup((url) => {
      throw new TypeError(`Failed to fetch ${url}`);
    });
    const error = (await cache.ensureCached(product(photo("a.jpg"))).catch((e: Error) => e)) as Error;
    expect(error.message).toContain("a.jpg");
    expect(`${error.stack} ${String(error.cause)}`).not.toContain("signature");
  });

  it("leaves no partial file and tries again after a failed download", async () => {
    let broken = true;
    const { cache, fetch } = setup(() => {
      if (!broken) return ok(jpeg);
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(jpeg.subarray(0, 10));
          controller.error(new Error("connection reset"));
        },
      });
      return new Response(body);
    });
    const item = product(photo("a.jpg"));
    await expect(cache.ensureCached(item)).rejects.toThrow("a.jpg");
    expect(await files()).toEqual([]);
    broken = false;
    const [file] = await cache.ensureCached(item);
    expect(await readFile(file!)).toEqual(jpeg);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("names a file that is not a photo and caches nothing for it", async () => {
    const { cache } = setup(() => new Response("hello"));
    await expect(cache.ensureCached(product(photo("notes.txt")))).rejects.toThrow("notes.txt");
    expect(await files()).toEqual([]);
  });

  it("never uses the photo name as a path", async () => {
    const { cache } = setup();
    const evil = photo("../x.png");
    expect(await cache.ensureCached(product(evil))).toEqual([path.join(dir, `${evil.key}.jpg`)]);
    expect(await readdir(root)).toEqual(["photo-cache"]);
    expect(await files()).toEqual([`${evil.key}.jpg`]);
  });
});

describe("pathFor", () => {
  it("caches only the asked photo", async () => {
    const [a, b] = [photo("a.jpg"), photo("b.jpg")];
    const { cache } = setup();
    expect(await cache.pathFor(product(a, b), b.key)).toBe(path.join(dir, `${b.key}.jpg`));
    expect(await files()).toEqual([`${b.key}.jpg`]);
  });

  it("returns null for a photo the product does not have", async () => {
    const { cache, fetch } = setup();
    expect(await cache.pathFor(product(photo("a.jpg")), photo("b.jpg").key)).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("thumbnails", () => {
  const large = () => blank(2000, 1500).jpeg().toBuffer();
  // From the bytes: Windows does not delete a file that sharp still holds open.
  const metadataOf = async (file: string) => sharp(await readFile(file)).metadata();

  it("are small square WebP files next to the photo, made once", async () => {
    const bytes = await large();
    const { cache, fetch } = setup(() => ok(bytes));
    const item = photo("1.jpg");
    const files = await Promise.all([1, 2, 3].map(() => cache.thumbnailFor(product(item), item.key)));
    expect(new Set(files).size).toBe(1);
    expect(path.dirname(files[0]!)).toBe(path.resolve(dir));
    expect(await metadataOf(files[0]!)).toMatchObject({ format: "webp", width: 560, height: 560 });
    expect(await cache.thumbnailFor(product(item), item.key)).toBe(files[0]);
    expect(fetch).toHaveBeenCalledOnce();
    expect(await readdir(dir)).toHaveLength(2);
  });

  it("leave the photo itself as it is", async () => {
    const bytes = await large();
    const { cache } = setup(() => ok(bytes));
    const item = photo("1.jpg");
    await cache.thumbnailFor(product(item), item.key);
    expect((await readFile((await cache.pathFor(product(item), item.key))!)).equals(bytes)).toBe(true);
    expect(await cache.ensureCached(product(item))).toEqual([path.resolve(dir, `${item.key}.jpg`)]);
  });

  it("do not enlarge a small photo", async () => {
    const { cache } = setup();
    const item = photo("1.jpg");
    expect(await metadataOf((await cache.thumbnailFor(product(item), item.key))!)).toMatchObject({ width: 8, height: 8 });
  });

  it("exist only for photos of the product", async () => {
    const { cache } = setup();
    expect(await cache.thumbnailFor(product(photo("1.jpg")), "abc")).toBeNull();
  });
});
