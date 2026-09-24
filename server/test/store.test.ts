import { APIErrorCode } from "@notionhq/client";
import { beforeEach, describe, expect, it } from "vitest";
import { MAX_PHOTOS } from "../src/model.js";
import { RequestQueue } from "../src/notion/queue.js";
import { NotionStore } from "../src/notion/store.js";
import { apiError, FakeNotion } from "./fake-notion.js";

const jpeg = (text: string) => Buffer.from(`jpeg ${text}`);

let notion: FakeNotion;
let store: NotionStore;

beforeEach(() => {
  notion = new FakeNotion();
  store = new NotionStore({ api: notion.api, dataSourceId: "source", queue: new RequestQueue() });
});

const lastUpdate = () => notion.calls.findLast((call) => call.method === "pages.update")!.args;
const contents = (photos: { url: string }[]) => photos.map((photo) => notion.download(photo.url)?.toString());

describe("create", () => {
  it("uploads photos first and makes one page with no body", async () => {
    const product = await store.create({ notes: "from the attic", photos: [jpeg("a"), jpeg("b")] });
    expect(notion.calls.map((call) => call.method)).toEqual([
      "fileUploads.create",
      "fileUploads.send",
      "fileUploads.create",
      "fileUploads.send",
      "pages.create",
    ]);
    const { args } = notion.calls.at(-1)!;
    expect(args).not.toHaveProperty("children");
    expect(args.parent).toEqual({ type: "data_source_id", data_source_id: "source" });
    expect(product).toMatchObject({ title: "", status: "draft", notes: "from the attic", sale: null, claim: null });
    expect(contents(product.photos)).toEqual(["jpeg a", "jpeg b"]);
    expect(new Set(product.photos.map((photo) => photo.name)).size).toBe(2);
    expect(await store.get(product.id)).toMatchObject({ id: product.id, notes: "from the attic" });
  });

  it("takes over everything a migrated product has", async () => {
    const product = await store.create({
      notes: "n",
      listlyId: "old-id",
      createdAt: "2026-08-01T12:00:00.000Z",
      photos: [],
      fields: { title: "Lamp", status: "sold", price_cents: 1200 },
      listings: { kleinanzeigen: { status: "check", title: "Lampe" } },
      sale: { price_cents: 1200, sold_at: "2026-08-05T10:00:00.000Z" },
    });
    expect(product).toMatchObject({
      title: "Lamp",
      status: "sold",
      notes: "n",
      listly_id: "old-id",
      created_at: "2026-08-01T12:00:00.000Z",
      sale: { price_cents: 1200, sold_at: "2026-08-05T10:00:00.000Z", platform: null, sold_by: null },
    });
    expect(product.listings.map((l) => [l.status, l.title])).toEqual([
      ["check", "Lampe"],
      ["pending", null],
    ]);
  });

  it("creates nothing when a photo upload fails", async () => {
    notion.onUpload = () => {
      throw new Error("connection lost");
    };
    await expect(store.create({ notes: null, photos: [jpeg("a")] })).rejects.toThrow("connection lost");
    expect(notion.count("pages.create")).toBe(0);
  });

  it("refuses more photos than a product may have before uploading any", async () => {
    const photos = Array.from({ length: MAX_PHOTOS + 1 }, (_, i) => jpeg(String(i)));
    await expect(store.create({ notes: null, photos })).rejects.toThrow("at most 20 photos");
    expect(notion.calls).toEqual([]);
  });
});

describe("list", () => {
  it("reads every page of results, newest first", async () => {
    notion.pageSize = 2;
    for (const day of ["01", "03", "02"]) notion.addRow({}, `2026-12-${day}T10:00:00.000Z`);
    const products = await store.list();
    expect(notion.count("dataSources.query")).toBe(2);
    expect(products.map((product) => product.created_at.slice(8, 10))).toEqual(["03", "02", "01"]);
  });

  it("keeps one order for products of the same minute", async () => {
    const ids = [3, 1, 2].map(() => notion.addRow({}, "2026-12-01T10:00:00.000Z").id);
    expect((await store.list()).map(({ id }) => id)).toEqual(ids.sort());
  });

  it("throws when Notion could not return every row", async () => {
    notion.addRow();
    const { query } = notion.api.dataSources;
    notion.api.dataSources.query = async (args) => ({
      ...(await query(args)),
      request_status: { type: "incomplete", incomplete_reason: "query_result_limit_reached" },
    });
    await expect(store.list()).rejects.toThrow("incomplete");
  });

  it("filters by status and counts a row without a status as a draft", async () => {
    notion.addRow();
    const sold = notion.addRow({ Status: { select: { name: "sold" } } });
    expect((await store.list("sold")).map((product) => product.id)).toEqual([sold.id]);
    expect(await store.list("draft")).toHaveLength(1);
  });
});

describe("get", () => {
  it("returns null for an unknown or trashed product", async () => {
    expect(await store.get("nope")).toBeNull();
    const { id } = notion.addRow();
    await store.trash(id);
    expect(notion.isTrashed(id)).toBe(true);
    expect(await store.get(id)).toBeNull();
    expect(await store.list()).toEqual([]);
  });

  it("does not hide other errors", async () => {
    notion.api.pages.retrieve = async () => {
      throw apiError(401, APIErrorCode.Unauthorized);
    };
    await expect(store.get("x")).rejects.toMatchObject({ status: 401 });
  });
});

describe("patch", () => {
  it("sends exactly the changed property", async () => {
    const { id } = notion.addRow();
    const product = await store.patch(id, { brand: "Nike", size: undefined });
    expect(product.brand).toBe("Nike");
    expect(Object.keys(lastUpdate().properties)).toEqual(["Brand"]);
  });

  it("writes nothing for an empty patch", async () => {
    const { id } = notion.addRow();
    expect((await store.patch(id, {})).id).toBe(id);
    expect(notion.count("pages.update")).toBe(0);
  });

  it("changes one listing and leaves the other alone", async () => {
    const { id } = notion.addRow();
    const product = await store.patchListing(id, "vinted", { status: "published", external_url: "https://v.test/1" });
    expect(Object.keys(lastUpdate().properties).sort()).toEqual(["Vinted Status", "Vinted URL"]);
    expect(product.listings.map((l) => [l.platform, l.status, l.external_url])).toEqual([
      ["kleinanzeigen", "pending", null],
      ["vinted", "published", "https://v.test/1"],
    ]);
  });
});

describe("addPhotos", () => {
  it("appends after the existing photos", async () => {
    const { id } = await store.create({ notes: null, photos: [jpeg("a")] });
    const product = await store.addPhotos(id, [jpeg("b"), jpeg("c")]);
    expect(contents(product.photos)).toEqual(["jpeg a", "jpeg b", "jpeg c"]);
  });

  it("keeps a photo somebody added while the upload was running", async () => {
    const { id } = notion.addRow();
    notion.onUpload = () => notion.addPhotoByHand(id, "hers.jpg");
    const product = await store.addPhotos(id, [jpeg("mine")]);
    expect(product.photos).toHaveLength(2);
    expect(product.photos[0]!.name).toBe("hers.jpg");
  });

  describe("when the write cannot go out at once", () => {
    /** Somebody else adds a photo during every wait of the queue. */
    const storeWithBusyColleague = (id: string) => {
      let time = 0;
      const sleep = async (ms: number) => {
        notion.addPhotoByHand(id, `hers-${time}.jpg`);
        time += ms;
      };
      const queue = new RequestQueue({ now: () => time, sleep });
      return { queue, store: new NotionStore({ api: notion.api, dataSourceId: "source", queue }) };
    };

    it("keeps a photo added during a Retry-After wait and uploads only once", async () => {
      const { id } = notion.addRow();
      const { store } = storeWithBusyColleague(id);
      const { update } = notion.api.pages;
      let limited = false;
      notion.api.pages.update = async (args) => {
        if (limited) return update(args);
        limited = true;
        throw apiError(429, APIErrorCode.RateLimited, { "retry-after": "5" });
      };
      const product = await store.addPhotos(id, [jpeg("mine")]);
      expect(product.photos.map((photo) => photo.name)).toEqual(["hers-0.jpg", expect.any(String)]);
      expect(contents(product.photos)[1]).toBe("jpeg mine");
      expect(notion.count("fileUploads.send")).toBe(1);
    });

    it("keeps a photo added while waiting for a free slot", async () => {
      const { id } = notion.addRow();
      const { queue, store } = storeWithBusyColleague(id);
      // With the two upload calls this leaves one slot: enough to read, not enough to write.
      await Promise.all(Array.from({ length: 177 }, () => queue.run(async () => {})));
      const product = await store.addPhotos(id, [jpeg("mine")]);
      expect(product.photos.map((photo) => photo.name)).toEqual(["hers-0.jpg", expect.any(String)]);
      expect(contents(product.photos)[1]).toBe("jpeg mine");
    });
  });

  it("keeps the photos of two calls made at the same time", async () => {
    const { id } = notion.addRow();
    await Promise.all([store.addPhotos(id, [jpeg("a")]), store.addPhotos(id, [jpeg("b")])]);
    const product = await store.get(id);
    expect(contents(product!.photos).sort()).toEqual(["jpeg a", "jpeg b"]);
  });

  it("refuses to go over the photo limit and leaves the product as it was", async () => {
    const { id } = await store.create({ notes: null, photos: Array.from({ length: 19 }, (_, i) => jpeg(String(i))) });
    await expect(store.addPhotos(id, [jpeg("x"), jpeg("y")])).rejects.toThrow("at most 20 photos");
    expect((await store.get(id))!.photos).toHaveLength(19);
    expect((await store.addPhotos(id, [jpeg("x")])).photos).toHaveLength(20);
  });
});

describe("sale and claim", () => {
  it("records a sale and marks the product as sold", async () => {
    const { id } = notion.addRow();
    const sale = { price_cents: 1250, sold_at: "2026-12-31T22:30:00.000Z", platform: "other", sold_by: "Ben" } as const;
    const product = await store.setSale(id, sale);
    expect(product).toMatchObject({ status: "sold", sold_at: sale.sold_at, sale });
  });

  it("sets and clears the claim without touching anything else", async () => {
    const { id } = notion.addRow();
    const claim = { by: "Ben", since: "2026-12-24T08:00:00.000Z", platform: "kleinanzeigen" } as const;
    expect((await store.setClaim(id, claim)).claim).toEqual(claim);
    expect((await store.setClaim(id, null)).claim).toBeNull();
    expect(Object.keys(lastUpdate().properties).sort()).toEqual(["Publishing by", "Publishing on", "Publishing since"]);
  });
});

describe("patchWithListings", () => {
  it("writes the product and both listings in one call", async () => {
    const { id } = await store.create({ notes: "keep", photos: [] });
    const before = notion.count("pages.update");
    const product = await store.patchWithListings(
      id,
      { title: "Lamp" },
      { kleinanzeigen: { description: "KA" }, vinted: { description: "V" } },
    );
    expect(notion.count("pages.update")).toBe(before + 1);
    expect(product).toMatchObject({ title: "Lamp", notes: "keep" });
    expect(product.listings.map((listing) => listing.description)).toEqual(["KA", "V"]);
  });
});
