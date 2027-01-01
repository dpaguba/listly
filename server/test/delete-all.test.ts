import { describe, expect, it, vi } from "vitest";
import { adIdOf, deleteAll, matchProducts, NotDeletedError, type AccountAd } from "../src/browser/delete-all.js";
import type { Product } from "../src/model.js";
import { FakeAccount, makeAd } from "./fake-account.js";
import { makeProduct } from "./memory-store.js";

const ADS = [makeAd("11"), makeAd("22"), makeAd("33")];
const ALL = ["11", "22", "33"];

describe("deleting everything", () => {
  it("removes one ad after the other and reads the list again after each", async () => {
    const account = new FakeAccount(ADS);
    const pause = vi.fn(async () => void account.steps.push("pause"));
    const result = await deleteAll(account, ADS, ALL, 3, { pause });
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
    await expect(deleteAll(account, ADS, ALL, count)).rejects.toThrow(/number/);
    expect(account.steps).toEqual([]);
  });

  it.each([
    ["one more", [...ADS, makeAd("44")]],
    ["one less", ADS.slice(1)],
    ["another one instead", [...ADS.slice(1), makeAd("44")]],
    ["none left", []],
  ])("deletes nothing when the list changed: %s", async (_what, now) => {
    const account = new FakeAccount(now);
    const result = await deleteAll(account, ADS, ALL, 3);
    expect(result).toEqual({ deleted: [], failed: null, changed: now, stopped: false });
    expect(account.removed()).toEqual([]);
  });

  it("does not mind another order", async () => {
    const account = new FakeAccount([...ADS].reverse());
    expect((await deleteAll(account, ADS, ALL, 3)).deleted).toHaveLength(3);
  });

  it("stops at the first ad that cannot be removed", async () => {
    const account = new FakeAccount(ADS);
    account.before = (step) => {
      if (step === "remove 22") throw new Error("The question looks different.\nCall log: ...");
    };
    const { deleted, failed } = await deleteAll(account, ADS, ALL, 3);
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
    const { deleted, failed } = await deleteAll(account, ADS, ALL, 3);
    expect(deleted).toEqual([]);
    expect(failed!.error).toMatch(/still shows this ad.*by hand.*If it is gone, press "Taken down" on the product's page/);
    expect(account.removed()).toEqual(["remove 11"]);
  });

  it("does not count an ad as deleted when the list cannot be read after it", async () => {
    const account = new FakeAccount(ADS);
    account.before = (step) => {
      if (step === "list" && account.removed().length === 1) throw new Error("Only 2 of 25 ads were shown");
    };
    const { deleted, failed } = await deleteAll(account, ADS, ALL, 3);
    expect(deleted).toEqual([]);
    expect(failed!.error).toMatch(/Only 2 of 25.*by hand/);
  });

  it.each<[string, (left: AccountAd[]) => AccountAd[]]>([
    ["empty", () => []],
    ["missing another ad", (left) => left.slice(1)],
    ["missing the sold ad", (left) => left.filter(({ deletable }) => deletable)],
  ])("does not trust a list after a deletion that is %s", async (_what, broken) => {
    const ads = [...ADS, makeAd("44", "Sofa", "sold")];
    const account = new FakeAccount(ads);
    account.before = (step) => {
      if (step === "list" && account.removed().length === 1) account.ads = broken(account.ads);
    };
    const { deleted, failed } = await deleteAll(account, ads, ALL, 3);
    expect(deleted).toEqual([]);
    expect(failed).toEqual({ ad: ADS[0], error: expect.stringMatching(/other ads are missing.*by hand/) });
    expect(account.removed()).toEqual(["remove 11"]);
  });

  it("does not mind an ad that appears during the run, and leaves it alone", async () => {
    const account = new FakeAccount(ADS);
    account.before = (step) => {
      if (step === "remove 11") account.ads = [...account.ads, makeAd("44")];
    };
    expect(await deleteAll(account, ADS, ALL, 3)).toMatchObject({ deleted: ADS, failed: null });
    expect(account.ads).toEqual([makeAd("44")]);
  });

  it("says that an ad was not deleted when nothing was clicked for it", async () => {
    const account = new FakeAccount(ADS);
    account.before = (step) => {
      if (step === "remove 22") throw new NotDeletedError("This ad has no delete button.");
    };
    const { deleted, failed } = await deleteAll(account, ADS, ALL, 3);
    expect(deleted).toEqual([ADS[0]]);
    expect(failed).toEqual({ ad: ADS[1], error: "This ad has no delete button. Listly did not delete this ad." });
  });

  it("neither counts nor touches an ad that the site does not let anybody delete", async () => {
    const sold = makeAd("44", "Sofa", "sold");
    const account = new FakeAccount([sold, ...ADS]);
    await expect(deleteAll(account, [sold, ...ADS], ALL, 4)).rejects.toThrow(/number/);
    expect(await deleteAll(account, [sold, ...ADS], ALL, 3)).toEqual({ deleted: ADS, failed: null, changed: null, stopped: false });
    expect(account.ads).toEqual([sold]);
    expect(account.removed()).toEqual(["remove 11", "remove 22", "remove 33"]);
  });

  it.each([
    ["gone", ADS],
    ["online again", [...ADS, makeAd("44", "Sofa")]],
  ])("deletes nothing when a sold ad is %s in the second list", async (_what, now) => {
    const account = new FakeAccount(now);
    const result = await deleteAll(account, [...ADS, makeAd("44", "Sofa", "sold")], ALL, 3);
    expect(result).toMatchObject({ deleted: [], changed: now });
    expect(account.removed()).toEqual([]);
  });

  it("tells about each deleted ad before it touches the next one", async () => {
    const account = new FakeAccount(ADS);
    await deleteAll(account, ADS, ALL, 3, { onDeleted: async ({ adId }) => void account.steps.push(`saved ${adId}`) });
    expect(account.steps.slice(0, 5)).toEqual(["list", "remove 11", "list", "saved 11", "remove 22"]);
  });

  it("stops when a deleted ad could not be saved, and still counts it", async () => {
    const account = new FakeAccount(ADS);
    const onDeleted = async () => {
      throw new Error("fetch failed");
    };
    const { deleted, failed } = await deleteAll(account, ADS, ALL, 3, { onDeleted });
    expect(deleted).toEqual([ADS[0]]);
    expect(failed!.error).toMatch(/is deleted, but .*Could not reach Notion/);
    expect(account.removed()).toEqual(["remove 11"]);
  });

  it("can be stopped between two ads", async () => {
    const account = new FakeAccount(ADS);
    let stop = false;
    const result = await deleteAll(account, ADS, ALL, 3, { shouldStop: () => stop, pause: async () => void (stop = true) });
    expect(result).toEqual({ deleted: [ADS[0]], failed: null, changed: null, stopped: true });
    expect(account.removed()).toEqual(["remove 11"]);
  });
});

describe("deleting chosen ads", () => {
  it("removes only these and expects the whole list", async () => {
    const account = new FakeAccount(ADS);
    expect(await deleteAll(account, ADS, ["33", "11"], 2)).toEqual({ deleted: [ADS[0], ADS[2]], failed: null, changed: null, stopped: false });
    expect(account.removed()).toEqual(["remove 11", "remove 33"]);
    expect(account.ads).toEqual([ADS[1]]);
  });

  it("deletes nothing when an ad that is not chosen changed", async () => {
    const account = new FakeAccount(ADS.slice(0, 2));
    expect(await deleteAll(account, ADS, ["11"], 1)).toMatchObject({ deleted: [], changed: ADS.slice(0, 2) });
    expect(account.removed()).toEqual([]);
  });

  it.each<[string, string[], number, RegExp]>([
    ["nothing", [], 0, /nothing to delete/],
    ["an ad twice", ["11", "11"], 2, /twice/],
    ["an ad that is not in the list", ["11", "99"], 2, /not in the list/],
    ["a sold ad", ["11", "44"], 2, /cannot be deleted/],
    ["fewer ads than typed", ["11"], 3, /number/],
  ])("does not even open the list for %s", async (_what, chosen, count, reason) => {
    const ads = [...ADS, makeAd("44", "Sofa", "sold")];
    const account = new FakeAccount(ads);
    await expect(deleteAll(account, ads, chosen, count)).rejects.toThrow(reason);
    expect(account.steps).toEqual([]);
  });

  it("asks once more after the list was read and before the first ad", async () => {
    const account = new FakeAccount(ADS);
    const beforeFirst = async () => {
      account.steps.push("asked");
      throw new Error("Mia is publishing");
    };
    await expect(deleteAll(account, ADS, ALL, 3, { beforeFirst })).rejects.toThrow(/Mia/);
    expect(account.steps).toEqual(["list", "asked"]);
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

  it.each(["https://www.kleinanzeigen.de/s-anzeige/lamp", "https://example.test/11", "ask Mia"])(
    "never goes by the title when the product has the unclear link %s",
    (url) => {
      expect(pairs([makeAd("11", "Lamp")], [product("a", "Lamp", url)])).toEqual([]);
      expect(pairs([makeAd("11", "Lamp")], [product("a", "Lamp", " ")])).toEqual([["11", "a"]]);
    },
  );

  it("goes by the title of a sold product only while its listing may be online", () => {
    const sold = (status: "pending" | "published" | "check") =>
      makeProduct({ id: "a", title: "Lamp", status: "sold" }, { kleinanzeigen: { status } });
    expect(pairs([makeAd("11", "Lamp")], [sold("pending")])).toEqual([]);
    expect(pairs([makeAd("11", "Lamp")], [sold("published")])).toEqual([["11", "a"]]);
    expect(pairs([makeAd("11", "Lamp")], [sold("check")])).toEqual([["11", "a"]]);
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
