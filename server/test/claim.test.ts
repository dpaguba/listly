import { beforeEach, describe, expect, it } from "vitest";
import { acquire, AlreadyOnlineError, ClaimedError, confirmStillMine, settleClaim } from "../src/claim.js";
import type { ListingStatus, RecordedClaim } from "../src/model.js";
import { makeProduct, MemoryStore } from "./memory-store.js";

const claimOf = (by: string | null, platform: RecordedClaim["platform"] = "kleinanzeigen"): RecordedClaim => ({
  by,
  since: "2026-12-24T09:00:00.000Z",
  platform,
});

let store: MemoryStore;
beforeEach(() => {
  store = new MemoryStore();
  store.add(makeProduct());
});

describe("acquire", () => {
  it("writes who is publishing where, and returns the product as read afterwards", async () => {
    const product = await acquire(store, "p1", "kleinanzeigen", "Ben");
    expect(product.claim).toMatchObject({ by: "Ben", platform: "kleinanzeigen" });
    expect(Date.now() - Date.parse(product.claim!.since!)).toBeLessThan(120_000);
  });

  it.each<ListingStatus>(["published", "check", "sold"])("refuses a listing that is %s", async (status) => {
    store.listing("kleinanzeigen").status = status;
    await expect(acquire(store, "p1", "kleinanzeigen", "Ben")).rejects.toThrow(AlreadyOnlineError);
    expect(store.writes).toEqual([]);
  });

  it("allows one platform while the product is online on the other", async () => {
    store.listing("vinted").status = "published";
    await expect(acquire(store, "p1", "kleinanzeigen", "Ben")).resolves.toBeTruthy();
  });

  it.each([
    ["another person", claimOf("Mia")],
    ["another person on the other platform", claimOf("Mia", "vinted")],
    ["the same person on the other platform", claimOf("Ben", "vinted")],
    ["an earlier run of the same person", claimOf("Ben")],
    ["somebody without a name", claimOf(null, null)],
  ])("is blocked by a claim of %s", async (_name, claim) => {
    store.row().claim = claim;
    const error = await acquire(store, "p1", "kleinanzeigen", "Ben").catch((e) => e);
    expect(error).toBeInstanceOf(ClaimedError);
    expect(error).toMatchObject({ by: claim.by, since: claim.since });
    expect(store.writes).toEqual([]);
  });

  it("gives way when somebody else's name is there after writing", async () => {
    store.afterWrite = () => (store.row().claim = claimOf("Mia"));
    await expect(acquire(store, "p1", "kleinanzeigen", "Ben")).rejects.toMatchObject({ by: "Mia" });
    expect(store.row().claim).toMatchObject({ by: "Mia" });
  });

  it("gives way when the listing went online between reading and claiming", async () => {
    store.beforeWrite = () => (store.listing("kleinanzeigen").status = "published");
    await expect(acquire(store, "p1", "kleinanzeigen", "Ben")).rejects.toThrow(AlreadyOnlineError);
    expect(store.row().claim).toBeNull();
  });

  it("takes its claim back when it could not be read again", async () => {
    const get = store.get.bind(store);
    let reads = 0;
    store.get = async (id) => {
      if (++reads === 2) throw new Error("fetch failed");
      return get(id);
    };
    await expect(acquire(store, "p1", "kleinanzeigen", "Ben")).rejects.toThrow("fetch failed");
    expect(store.row().claim).toBeNull();
  });

  it("says when the product is gone", async () => {
    await expect(acquire(store, "nope", "kleinanzeigen", "Ben")).rejects.toThrow("no longer exists");
  });
});

describe("confirmStillMine", () => {
  it("accepts the own claim although its time was cut to the minute", async () => {
    await acquire(store, "p1", "vinted", "Ben");
    await expect(confirmStillMine(store, "p1", "Ben", "vinted")).resolves.toMatchObject({ id: "p1" });
  });

  it.each([
    ["was released", null],
    ["belongs to somebody else", claimOf("Mia")],
    ["is for the other platform", claimOf("Ben", "vinted")],
  ])("throws when the claim %s", async (_name, claim) => {
    store.row().claim = claim;
    await expect(confirmStillMine(store, "p1", "Ben", "kleinanzeigen")).rejects.toThrow();
  });

  it("throws when the product was sold meanwhile", async () => {
    store.row().claim = claimOf("Ben");
    store.row().status = "sold";
    await expect(confirmStillMine(store, "p1", "Ben", "kleinanzeigen")).rejects.toThrow(/sold/);
  });

  it("throws when the product was thrown away meanwhile", async () => {
    store.row().claim = claimOf("Ben");
    store.row().status = "discarded";
    await expect(confirmStillMine(store, "p1", "Ben", "kleinanzeigen")).rejects.toThrow(/thrown away/);
  });

  it("throws when the listing may be online by now", async () => {
    store.row().claim = claimOf("Ben");
    store.listing("kleinanzeigen").status = "check";
    await expect(confirmStillMine(store, "p1", "Ben", "kleinanzeigen")).rejects.toThrow(AlreadyOnlineError);
  });
});

describe("settleClaim", () => {
  const PUBLISHED = { status: "published", external_url: "https://x.test/1", posted_at: "2026-12-24T09:01:00.000Z" } as const;

  it("sees what the other computer saved since the product was read", async () => {
    store.row().claim = claimOf("Mia");
    const seen = structuredClone(store.row());
    Object.assign(store.listing("kleinanzeigen"), PUBLISHED);
    await settleClaim(store, seen);
    expect(store.listing("kleinanzeigen")).toMatchObject(PUBLISHED);
    expect(store.row()).toMatchObject({ status: "published", claim: null });
  });

  it("gives back a result that arrived just before its own write", async () => {
    store.row().claim = claimOf("Mia");
    store.beforeWrite = (write) => {
      if ("listing" in write && write.patch.status === "check") Object.assign(store.listing("kleinanzeigen"), PUBLISHED);
    };
    await settleClaim(store, store.row());
    expect(store.listing("kleinanzeigen")).toMatchObject({ ...PUBLISHED, error: null });
    expect(store.row()).toMatchObject({ status: "published", claim: null });
  });

  it.each([
    ["ended by itself", null],
    ["now belongs to somebody else", claimOf("Eva")],
    ["is for the other platform now", claimOf("Mia", "vinted")],
  ])("changes nothing when the claim %s", async (_name, claim) => {
    store.row().claim = claimOf("Mia");
    const seen = structuredClone(store.row());
    store.row().claim = claim;
    expect(await settleClaim(store, seen)).toMatchObject({ claim });
    expect(store.writes).toEqual([]);
  });

  it("does not clear a claim that somebody else took meanwhile", async () => {
    store.row().claim = claimOf("Mia");
    store.afterWrite = () => (store.row().claim = claimOf("Eva"));
    await settleClaim(store, store.row());
    expect(store.row().claim).toMatchObject({ by: "Eva" });
  });

  it("asks to check the claimed listing before it lets go of the claim", async () => {
    store.row().claim = claimOf("Ben");
    await settleClaim(store, store.row());
    expect(store.listing("kleinanzeigen")).toMatchObject({ status: "check", error: expect.stringContaining("Kleinanzeigen") });
    expect(store.listing("vinted").status).toBe("pending");
    expect(store.writes.at(-1)).toEqual({ claim: null });
  });

  it("asks to check both listings when the platform is not known, except one that is online", async () => {
    store.row().claim = claimOf("Ben", null);
    await settleClaim(store, store.row());
    expect(store.row().listings.map(({ status }) => status)).toEqual(["check", "check"]);

    store.add(makeProduct({ id: "p2", claim: claimOf("Ben", null) }, { vinted: { status: "published" } }));
    await settleClaim(store, store.row("p2"));
    expect(store.row("p2").listings.map(({ status }) => status)).toEqual(["check", "published"]);
  });

  it("completes a publish that stopped after the listing was saved", async () => {
    store.add(makeProduct({ claim: claimOf("Ben") }, { kleinanzeigen: { status: "published" } }));
    await settleClaim(store, store.row());
    expect(store.row()).toMatchObject({ status: "published", claim: null });
    expect(store.listing("kleinanzeigen").status).toBe("published");
  });

  it("keeps the claim when the listing could not be saved", async () => {
    store.row().claim = claimOf("Ben");
    store.beforeWrite = () => {
      throw new Error("fetch failed");
    };
    await expect(settleClaim(store, store.row())).rejects.toThrow("fetch failed");
    expect(store.row().claim).not.toBeNull();
  });
});
