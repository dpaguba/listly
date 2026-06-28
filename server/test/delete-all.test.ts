import { describe, expect, it, vi } from "vitest";
import { adIdOf, deleteAll, matchProducts } from "../src/browser/delete-all.js";
import type { Product } from "../src/model.js";
import { FakeAccount, makeAd } from "./fake-account.js";
import { makeProduct } from "./memory-store.js";

const ADS = [makeAd("11"), makeAd("22"), makeAd("33")];

describe("deleting everything", () => {
  it("removes one ad after the other and reads the list again after each", async () => {
    const account = new FakeAccount(ADS);
    const pause = vi.fn(async () => void account.steps.push("pause"));
    const result = await deleteAll(account, ADS, 3, { pause });
    expect(result).toEqual({ deleted: ADS, failed: null, changed: null, stopped: false });
    expect(account.steps).toEqual([
      "list",
      ...["remove 11", "list", "pause"],
      ...["remove 22", "list", "pause"],
      ...["remove 33", "list"],
    ]);
  });

  it.each([2, 4, 0, NaN, 3.5])("does not even open the list with the wrong number %d", async (count) => {
    const account = new FakeAccount(ADS);
    await expect(deleteAll(account, ADS, count)).rejects.toThrow(/number/);
    expect(account.steps).toEqual([]);
  });

  it.each([
    ["one more", [...ADS, makeAd("44")]],
    ["one less", ADS.slice(1)],
    ["another one instead", [...ADS.slice(1), makeAd("44")]],
    ["none left", []],
  ])("deletes nothing when the list changed: %s", async (_what, now) => {
    const account = new FakeAccount(now);
    const result = await deleteAll(account, ADS, 3);
    expect(result).toEqual({ deleted: [], failed: null, changed: now, stopped: false });
    expect(account.removed()).toEqual([]);
  });

  it("does not mind another order", async () => {
    const account = new FakeAccount([...ADS].reverse());
    expect((await deleteAll(account, ADS, 3)).deleted).toHaveLength(3);
  });

  it("stops at the first ad that cannot be removed", async () => {
    const account = new FakeAccount(ADS);
    account.before = (step) => {
      if (step === "remove 22") throw new Error("The question looks different.\nCall log: ...");
    };
    const { deleted, failed } = await deleteAll(account, ADS, 3);
    expect(deleted).toEqual([ADS[0]]);
    expect(failed!.ad).toEqual(ADS[1]);
    expect(failed!.error).toContain("The question looks different.");
    expect(failed!.error).toMatch(/by hand/);
    expect(failed!.error).not.toContain("Call log");
    expect(account.removed()).toEqual(["remove 11", "remove 22"]);
  });

  it("does not count an ad that is still listed as deleted", async () => {
    const account = new FakeAccount(ADS);
    account.sticky.add("11");
    const { deleted, failed } = await deleteAll(account, ADS, 3);
    expect(deleted).toEqual([]);
    expect(failed!.error).toMatch(/still shows this ad/);
    expect(account.removed()).toEqual(["remove 11"]);
  });

  it("does not count an ad as deleted when the list cannot be read after it", async () => {
    const account = new FakeAccount(ADS);
    account.before = (step) => {
      if (step === "list" && account.removed().length === 1) throw new Error("Only 2 of 25 ads were shown");
    };
    const { deleted, failed } = await deleteAll(account, ADS, 3);
    expect(deleted).toEqual([]);
    expect(failed!.error).toMatch(/Only 2 of 25.*by hand/);
  });

  it("tells about each deleted ad before it touches the next one", async () => {
    const account = new FakeAccount(ADS);
    await deleteAll(account, ADS, 3, { onDeleted: async ({ adId }) => void account.steps.push(`saved ${adId}`) });
    expect(account.steps.slice(0, 5)).toEqual(["list", "remove 11", "list", "saved 11", "remove 22"]);
  });

  it("stops when a deleted ad could not be saved, and still counts it", async () => {
    const account = new FakeAccount(ADS);
    const onDeleted = async () => {
      throw new Error("fetch failed");
    };
    const { deleted, failed } = await deleteAll(account, ADS, 3, { onDeleted });
    expect(deleted).toEqual([ADS[0]]);
    expect(failed!.error).toMatch(/is deleted, but .*Could not reach Notion/);
    expect(account.removed()).toEqual(["remove 11"]);
  });

  it("can be stopped between two ads", async () => {
    const account = new FakeAccount(ADS);
    let stop = false;
    const result = await deleteAll(account, ADS, 3, { shouldStop: () => stop, pause: async () => void (stop = true) });
    expect(result).toEqual({ deleted: [ADS[0]], failed: null, changed: null, stopped: true });
    expect(account.removed()).toEqual(["remove 11"]);
  });
});

describe("the ad ID in a link", () => {
  it.each([
    ["https://www.kleinanzeigen.de/s-anzeige/1234567890", "1234567890"],
    ["https://www.kleinanzeigen.de/s-anzeige/nike-air-42/1234567890-159-945", "1234567890"],
    ["https://www.kleinanzeigen.de/s-anzeige/1234567890?utm=1", "1234567890"],
    ["https://www.kleinanzeigen.de/p-anzeige-bearbeiten.html?adId=1234567890", "1234567890"],
    ["https://www.kleinanzeigen.de/s-anzeige/nike-air-42", null],
    ["https://www.vinted.de/items/1234567890", null],
    ["not a link", null],
    [null, null],
  ])("%s", (url, adId) => {
    expect(adIdOf(url)).toBe(adId);
  });
});

describe("matching the ads with the products", () => {
  const product = (id: string, title: string, url: string | null = null, changes: Partial<Product> = {}) =>
    makeProduct({ id, title, ...changes }, { kleinanzeigen: { external_url: url, status: "published" } });
  const link = (adId: string) => `https://www.kleinanzeigen.de/s-anzeige/${adId}`;
  const pairs = (ads: Parameters<typeof matchProducts>[0], products: Product[]) =>
    matchProducts(ads, products).matched.map(({ ad, productId }) => [ad.adId, productId]);

  it("goes by the ad ID in the link before the title", () => {
    const products = [product("a", "Lamp", link("22")), product("b", "Ad 22")];
    expect(pairs([makeAd("22")], products)).toEqual([["22", "a"]]);
  });

  it("goes by the title without regard to case and outer spaces", () => {
    const result = matchProducts([makeAd("11", " LAMPE grün "), makeAd("22", "Chair")], [product("a", "Lampe Grün")]);
    expect(result.matched).toEqual([{ ad: expect.objectContaining({ adId: "11" }), productId: "a" }]);
    expect(result.unmatched).toEqual([expect.objectContaining({ adId: "22" })]);
  });

  it("leaves a title alone that two ads or two products have", () => {
    expect(pairs([makeAd("11", "Lamp"), makeAd("22", "lamp")], [product("a", "Lamp")])).toEqual([]);
    expect(pairs([makeAd("11", "Lamp")], [product("a", "Lamp"), product("b", "lamp ", null, { status: "sold" })])).toEqual([]);
  });

  it("never goes by the title when the product links to another ad", () => {
    expect(pairs([makeAd("11", "Lamp")], [product("a", "Lamp", link("99"))])).toEqual([]);
  });

  it("does not guess between two products with the same link", () => {
    expect(pairs([makeAd("11", "Lamp")], [product("a", "x", link("11")), product("b", "y", link("11"))])).toEqual([]);
  });

  it("does not match an empty title", () => {
    expect(pairs([makeAd("11", " ")], [product("a", "")])).toEqual([]);
  });

  it("gives a product to one ad only", () => {
    const ads = [makeAd("11", "Chair"), makeAd("22", "Lamp")];
    expect(pairs(ads, [product("a", "Lamp", link("11"))])).toEqual([["11", "a"]]);
  });
});
