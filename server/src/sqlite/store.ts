import type { Product, ProductStore } from "../model.js";

/** Products in an SQLite file on this computer, with the photos as files beside it. */
export class SqliteStore implements ProductStore {
  constructor(_options: { dir: string }) {}

  list(): Promise<Product[]> {
    return missing();
  }
  get = missing;
  create = missing;
  patch = missing;
  patchListing = missing;
  patchWithListings = missing;
  addPhotos = missing;
  setSale = missing;
  setClaim = missing;
  trash = missing;
  close(): void {}
}

function missing(): never {
  throw new Error("Local storage is not built yet");
}
