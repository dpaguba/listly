import { randomUUID } from "node:crypto";
import { access, mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { Photo, Product, ProductStore } from "./model.js";
import { isReadyToStore, normalizePhoto } from "./photos.js";

const PARALLEL_DOWNLOADS = 4;
const PARALLEL_THUMBNAILS = 4;
/** Side of the square in pixels: twice the size of a card. It is in the file name, so another size
 * makes new files. The browser keeps the old ones, which are then only a little blurred or too large. */
const THUMBNAIL_SIDE = 560;

/** Reads the product again, at most once however many photos ask. */
type Reread = () => Promise<Product | null>;

export interface PhotoCache {
  /** Absolute paths of all photos of the product, in photo order. */
  ensureCached(product: Product): Promise<string[]>;
  /** Absolute path of one photo, or null when the product has no such photo. */
  pathFor(product: Product, key: string): Promise<string | null>;
  /** The same for a small square WebP of that photo. */
  thumbnailFor(product: Product, key: string): Promise<string | null>;
}

/** Photos from Notion kept as JPEG files named by their key, with the thumbnails beside them. */
export function createPhotoCache(options: {
  dir: string;
  store: Pick<ProductStore, "get">;
  fetch: typeof fetch;
}): PhotoCache {
  const dir = path.resolve(options.dir);
  const running = new Map<string, Promise<string>>();
  const limit = limiter(PARALLEL_DOWNLOADS);
  const limitThumbnails = limiter(PARALLEL_THUMBNAILS);

  function rereadOnce(id: string): Reread {
    let product: Promise<Product | null> | undefined;
    return () => (product ??= options.store.get(id));
  }

  /** The file, made only once however many ask for it at the same time. */
  function once(name: string, make: (file: string) => Promise<string>): Promise<string> {
    const file = path.join(dir, name);
    let job = running.get(file);
    if (!job) {
      job = exists(file)
        .then((there) => (there ? file : make(file)))
        .finally(() => running.delete(file));
      running.set(file, job);
    }
    return job;
  }

  const cache = (photo: Photo, reread: Reread) => once(`${photo.key}.jpg`, (file) => save(file, photo, reread));

  const thumbnail = (photo: Photo, reread: Reread) =>
    once(`${photo.key}.${THUMBNAIL_SIDE}.webp`, async (file) => {
      const original = await cache(photo, reread);
      return limitThumbnails(async () => {
        const small = await sharp(original, { failOn: "none" })
          .resize({ width: THUMBNAIL_SIDE, height: THUMBNAIL_SIDE, fit: "cover", withoutEnlargement: true })
          .webp({ quality: 74 })
          .toBuffer();
        return write(file, small);
      });
    });

  function save(file: string, photo: Photo, reread: Reread): Promise<string> {
    return limit(async () => {
      const bytes = await download(photo, reread);
      return write(file, (await isReadyToStore(bytes)) ? bytes : await normalizePhoto(bytes, photo.name));
    });
  }

  /** Renamed into place, so that a file under its final name is always complete. */
  async function write(file: string, bytes: Buffer): Promise<string> {
    await mkdir(dir, { recursive: true });
    const partial = `${file}.${randomUUID()}.part`;
    try {
      await writeFile(partial, bytes);
      await rename(partial, file);
    } finally {
      await rm(partial, { force: true });
    }
    return file;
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

    async thumbnailFor(product, key) {
      const photo = product.photos.find((candidate) => candidate.key === key);
      return photo ? thumbnail(photo, rereadOnce(product.id)) : null;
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

function exists(file: string): Promise<boolean> {
  return access(file).then(
    () => true,
    () => false,
  );
}
