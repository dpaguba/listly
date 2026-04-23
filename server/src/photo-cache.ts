import { randomUUID } from "node:crypto";
import { access, mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Photo, Product, ProductStore } from "./model.js";
import { normalizePhoto } from "./photos.js";

const PARALLEL_DOWNLOADS = 4;

/** Reads the product again, at most once however many photos ask. */
type Reread = () => Promise<Product | null>;

export interface PhotoCache {
  /** Absolute paths of all photos of the product, in photo order. */
  ensureCached(product: Product): Promise<string[]>;
  /** Absolute path of one photo, or null when the product has no such photo. */
  pathFor(product: Product, key: string): Promise<string | null>;
}

/** Photos from Notion kept as JPEG files named by their key. */
export function createPhotoCache(options: {
  dir: string;
  store: Pick<ProductStore, "get">;
  fetch: typeof fetch;
}): PhotoCache {
  const dir = path.resolve(options.dir);
  const running = new Map<string, Promise<string>>();
  const limit = limiter(PARALLEL_DOWNLOADS);

  function rereadOnce(id: string): Reread {
    let product: Promise<Product | null> | undefined;
    return () => (product ??= options.store.get(id));
  }

  function cache(photo: Photo, reread: Reread): Promise<string> {
    let job = running.get(photo.key);
    if (!job) {
      job = save(photo, reread).finally(() => running.delete(photo.key));
      running.set(photo.key, job);
    }
    return job;
  }

  async function save(photo: Photo, reread: Reread): Promise<string> {
    const file = path.join(dir, `${photo.key}.jpg`);
    if (await exists(file)) return file;
    return limit(async () => {
      const bytes = await download(photo, reread);
      const jpeg = isJpeg(bytes) ? bytes : await normalizePhoto(bytes, photo.name);
      await mkdir(dir, { recursive: true });
      // Renamed into place, so that a file under its final name is always complete.
      const partial = `${file}.${randomUUID()}.part`;
      try {
        await writeFile(partial, jpeg);
        await rename(partial, file);
      } finally {
        await rm(partial, { force: true });
      }
      return file;
    });
  }

  async function download(photo: Photo, reread: Reread): Promise<Buffer> {
    let response = await request(photo, photo.url);
    // Notion URLs expire after an hour. A fresh read of the product gives new ones.
    if (response.status === 403) {
      const current = (await reread())?.photos.find((other) => other.key === photo.key);
      if (!current) throw new Error(`Photo ${photo.name} is no longer on the product`);
      response = await request(photo, current.url);
    }
    if (!response.ok) throw new Error(`Could not download photo ${photo.name}: HTTP ${response.status}`);
    try {
      return Buffer.from(await response.arrayBuffer());
    } catch {
      throw new Error(`Could not download photo ${photo.name}: the connection broke`);
    }
  }

  /** The original error is dropped: it can quote the signed URL. */
  async function request(photo: Photo, url: string): Promise<Response> {
    try {
      return await options.fetch(url);
    } catch {
      throw new Error(`Could not download photo ${photo.name}: no connection`);
    }
  }

  return {
    async ensureCached(product) {
      const reread = rereadOnce(product.id);
      // All downloads finish before a failure is reported, so none keeps writing behind the caller.
      const results = await Promise.allSettled(product.photos.map((photo) => cache(photo, reread)));
      return results.map((result) => {
        if (result.status === "rejected") throw result.reason;
        return result.value;
      });
    },

    async pathFor(product, key) {
      const photo = product.photos.find((candidate) => candidate.key === key);
      return photo ? cache(photo, rereadOnce(product.id)) : null;
    },
  };
}

/** Runs at most `size` tasks at a time, the others wait in line. */
function limiter(size: number) {
  let free = size;
  const waiting: (() => void)[] = [];
  return async <T>(task: () => Promise<T>): Promise<T> => {
    if (free > 0) free--;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await task();
    } finally {
      // The slot goes straight to the next in line.
      const next = waiting.shift();
      if (next) next();
      else free++;
    }
  };
}

function isJpeg(bytes: Buffer): boolean {
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function exists(file: string): Promise<boolean> {
  return access(file).then(
    () => true,
    () => false,
  );
}
