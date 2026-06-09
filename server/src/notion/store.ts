import { randomUUID } from "node:crypto";
import { APIErrorCode, Client, isFullPage, isNotionClientError, type PageObjectResponse } from "@notionhq/client";
import {
  MAX_PHOTOS,
  type Claim,
  type ListingPatch,
  type ListingPlatform,
  type NewProduct,
  type Product,
  type ProductPatch,
  type ProductStatus,
  type ProductStore,
  type SaleUpdate,
} from "../model.js";
import { fromPage, readFiles, toProperties, type Properties } from "./mapping.js";
import { RequestQueue } from "./queue.js";
import { PHOTOS_COLUMN } from "./schema.js";

/** The part of the Notion client the store uses. */
export interface NotionApi {
  pages: Pick<Client["pages"], "create" | "retrieve" | "update">;
  dataSources: Pick<Client["dataSources"], "query" | "retrieve">;
  fileUploads: Pick<Client["fileUploads"], "create" | "send">;
}

/** Retries are off because the queue does them: a hidden retry would not be counted. */
export function createNotionApi(token: string): NotionApi {
  return new Client({ auth: token, retry: false });
}

interface UploadedFile {
  name: string;
  type: "file_upload";
  file_upload: { id: string };
}

export class NotionStore implements ProductStore {
  private readonly api: NotionApi;
  private readonly dataSourceId: string;
  private readonly queue: RequestQueue;
  private lastAppend: Promise<unknown> = Promise.resolve();

  constructor(options: { api: NotionApi; dataSourceId: string; queue: RequestQueue }) {
    this.api = options.api;
    this.dataSourceId = options.dataSourceId;
    this.queue = options.queue;
  }

  async list(status?: ProductStatus): Promise<Product[]> {
    const products: Product[] = [];
    let cursor: string | undefined;
    do {
      const start_cursor = cursor;
      const response = await this.queue.run(() =>
        this.api.dataSources.query({ data_source_id: this.dataSourceId, page_size: 100, start_cursor }),
      );
      if (response.request_status?.type === "incomplete") {
        throw new Error("Notion returned an incomplete product list");
      }
      products.push(...response.results.map((result) => fromPage(fullPage(result))));
      cursor = response.next_cursor ?? undefined;
    } while (cursor);
    // Filtered here and not in the query, so that rows with an empty or unknown status count as drafts.
    return products
      .filter((product) => !status || product.status === status)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  async get(id: string): Promise<Product | null> {
    try {
      const page = await this.retrieve(id);
      return page.in_trash ? null : fromPage(page);
    } catch (error) {
      if (isNotionClientError(error) && error.code === APIErrorCode.ObjectNotFound) return null;
      throw error;
    }
  }

  async create(input: NewProduct): Promise<Product> {
    checkPhotoCount(input.photos.length);
    const files = await this.upload(input.photos);
    const properties: Properties = {
      ...toProperties({
        fields: { title: "", status: "draft", notes: input.notes, ...input.fields },
        listings: {
          kleinanzeigen: { status: "pending", ...input.listings?.kleinanzeigen },
          vinted: { status: "pending", ...input.listings?.vinted },
        },
        sale: input.sale,
        listlyId: input.listlyId,
        createdAt: input.createdAt ?? new Date().toISOString(),
      }),
      [PHOTOS_COLUMN.name]: { files },
    };
    const page = await this.queue.run(() =>
      this.api.pages.create({ parent: { type: "data_source_id", data_source_id: this.dataSourceId }, properties }),
    );
    return fromPage(fullPage(page));
  }

  patch(id: string, patch: ProductPatch): Promise<Product> {
    return this.update(id, toProperties({ fields: patch }));
  }

  patchListing(id: string, platform: ListingPlatform, patch: ListingPatch): Promise<Product> {
    return this.update(id, toProperties({ listings: { [platform]: patch } }));
  }

  patchWithListings(
    id: string,
    fields: ProductPatch,
    listings: Partial<Record<ListingPlatform, ListingPatch>>,
  ): Promise<Product> {
    return this.update(id, toProperties({ fields, listings }));
  }

  async addPhotos(id: string, photos: Buffer[]): Promise<Product> {
    checkPhotoCount(photos.length);
    const added = await this.upload(photos);
    // One append at a time: each one replaces the whole list and would drop the other's photos.
    const append = this.lastAppend.then(() => this.appendFiles(id, added));
    this.lastAppend = append.catch(() => {});
    return append;
  }

  setSale(id: string, sale: SaleUpdate): Promise<Product> {
    return this.update(id, toProperties({ fields: { status: "sold" }, sale }));
  }

  setClaim(id: string, claim: Claim | null): Promise<Product> {
    return this.update(id, toProperties({ claim }));
  }

  async trash(id: string): Promise<void> {
    await this.queue.run(() => this.api.pages.update({ page_id: id, in_trash: true }));
  }

  private async retrieve(id: string): Promise<PageObjectResponse> {
    return fullPage(await this.queue.run(() => this.api.pages.retrieve({ page_id: id })));
  }

  private async update(id: string, properties: Properties): Promise<Product> {
    if (Object.keys(properties).length === 0) return fromPage(await this.retrieve(id));
    return fromPage(fullPage(await this.queue.run(() => this.api.pages.update({ page_id: id, properties }))));
  }

  /** Every write replaces the whole list, so it must be based on a read made right before it:
   * a photo added in between would be lost, and the signed URLs of old entries expire. */
  private async appendFiles(id: string, added: UploadedFile[]): Promise<Product> {
    const page = await this.queue.runPair(
      () => this.api.pages.retrieve({ page_id: id }),
      (current) => {
        const existing = readFiles(fullPage(current));
        checkPhotoCount(existing.length + added.length);
        const properties = { [PHOTOS_COLUMN.name]: { files: [...existing, ...added] } };
        return this.api.pages.update({ page_id: id, properties });
      },
    );
    return fromPage(fullPage(page));
  }

  private async upload(photos: Buffer[]): Promise<UploadedFile[]> {
    const files: UploadedFile[] = [];
    for (const photo of photos) {
      const name = `${randomUUID()}.jpg`;
      const type = "image/jpeg";
      const { id } = await this.queue.run(() =>
        this.api.fileUploads.create({ mode: "single_part", filename: name, content_type: type }),
      );
      const data = new Blob([new Uint8Array(photo)], { type });
      const sent = await this.queue.run(() =>
        this.api.fileUploads.send({ file_upload_id: id, file: { filename: name, data } }),
      );
      if (sent.status !== "uploaded") throw new Error(`Photo upload ended with status ${sent.status}`);
      files.push({ name, type: "file_upload", file_upload: { id } });
    }
    return files;
  }
}

function checkPhotoCount(count: number): void {
  if (count > MAX_PHOTOS) throw new Error(`A product can have at most ${MAX_PHOTOS} photos, this would make ${count}`);
}

function fullPage(response: Parameters<typeof isFullPage>[0]): PageObjectResponse {
  if (!isFullPage(response)) throw new Error("Notion returned a page without its properties");
  return response;
}
