import { beforeEach, describe, expect, it } from "vitest";
import { adDeleted, resolveCheck, takenDown } from "../src/listing-status.js";
import type { ProductStatus, RecordedSale } from "../src/model.js";
import { makeProduct, MemoryStore } from "./memory-store.js";

const SALE: RecordedSale = { price_cents: 1200, sold_at: "2026-12-24T11:00:00.000Z", platform: "other", sold_by: "Mia" };

let store: MemoryStore;
beforeEach(() => {
  store = new MemoryStore();
  store.add(makeProduct({ status: "published" }, { kleinanzeigen: { status: "published" } }));
});

/** The other person does something right before the status is written. */
const beforeStatus = (status: ProductStatus, act: () => void) => {
  store.beforeWrite = (write) => {
    if ("product" in write && write.product.status === status) act();
  };
};
const sell = () => Object.assign(store.row(), { status: "sold", sale: SALE });
const failReadsAfterStatus = () => {
  store.afterWrite = (write) => {
    if ("product" in write) store.get = () => Promise.reject(new Error("fetch failed"));
  };
};

describe.each([
  ["its ad was deleted", () => adDeleted(store, "p1", "11")],
  ["it was taken down", async () => void (await takenDown(store, (await store.get("p1"))!, "kleinanzeigen"))],
])("a product after %s", (_what, act) => {
  it("is ready", async () => {
    await act();
    expect(store.row().status).toBe("ready");
    expect(store.listing("kleinanzeigen").status).toBe("pending");
  });

  it("stays sold when the sale was recorded meanwhile", async () => {
    beforeStatus("ready", sell);
    await act();
    expect(store.row()).toMatchObject({ status: "sold", sale: SALE });
    expect(store.listing("kleinanzeigen").status).toBe("pending");
  });

  it("is not sold because of an old sale", async () => {
    store.row().sale = SALE;
    await act();
    expect(store.row().status).toBe("ready");
  });

  it("stays sold when it also went online on Vinted meanwhile", async () => {
    beforeStatus("ready", () => {
      store.listing("vinted").status = "published";
      sell();
    });
    await act();
    expect(store.row().status).toBe("sold");
  });

  it("is published when it went online on Vinted meanwhile", async () => {
    beforeStatus("ready", () => void (store.listing("vinted").status = "published"));
    await act();
    expect(store.row().status).toBe("published");
  });

  it("is reported as saved when only the check after it fails", async () => {
    failReadsAfterStatus();
    await expect(act()).rejects.toThrow(/was saved, but .*Could not reach Notion.*was sold or is on Vinted/);
    expect(store.row().status).toBe("ready");
  });
});

it("returns the corrected product", async () => {
  beforeStatus("ready", sell);
  expect(await takenDown(store, (await store.get("p1"))!, "kleinanzeigen")).toMatchObject({ status: "sold", sale: SALE });
});

it("keeps a sale that was recorded while a person says that the listing is online", async () => {
  Object.assign(store.row(), { status: "ready" });
  store.listing("kleinanzeigen").status = "check";
  beforeStatus("published", sell);
  expect(await resolveCheck(store, (await store.get("p1"))!, "kleinanzeigen", true)).toMatchObject({ status: "sold" });
  expect(store.listing("kleinanzeigen").status).toBe("published");
});
