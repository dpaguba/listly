import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Filled, ListingDraft, ListingForm, Outcome, PublishingBrowser, Report } from "../src/browser/form.js";
import { ClaimedError } from "../src/claim.js";
import type { Listing, ListingPlatform, Product } from "../src/model.js";
import { OneAtATime } from "../src/one-at-a-time.js";
import { createPublisher, type Publisher } from "../src/publish.js";
import type { Settings } from "../src/settings.js";
import { makeProduct, MemoryStore } from "./memory-store.js";

/** A form that does what the test tells it, and remembers what was done to it. */
class FakeForm implements ListingForm {
  readonly steps: string[] = [];
  draft: ListingDraft | null = null;
  filled: Filled = { notes: [], missing: [], category: null };
  sentByPerson: Outcome | null = null;
  onFill: (report: Report) => void | Promise<void> = () => {};
  onReady: () => void = () => {};
  onSubmit: () => void = () => {};
  result: Outcome | Promise<Outcome> = { kind: "published", url: "https://www.kleinanzeigen.de/s-anzeige/42" };

  async fill(draft: ListingDraft, report: Report) {
    this.steps.push("fill");
    this.draft = draft;
    await this.onFill(report);
    return this.filled;
  }
  async ready() {
    this.steps.push("ready");
    this.onReady();
  }
  async submit() {
    this.steps.push("submit");
    this.onSubmit();
  }
  async outcome({ byPerson }: { byPerson: boolean }) {
    this.steps.push(byPerson ? "wait for the person" : "wait");
    return this.result;
  }
  sent() {
    return this.sentByPerson;
  }
  async keepEvidence() {
    this.steps.push("evidence");
  }
  async close() {
    this.steps.push("close");
  }
}

let store: MemoryStore;
let form: FakeForm;
let browser: { [K in keyof PublishingBrowser]: ReturnType<typeof vi.fn<PublishingBrowser[K]>> };
let settings: Settings;
let damaged: boolean;
let work: OneAtATime;
let publisher: Publisher;
const emit = vi.fn();
const ensureCached = vi.fn(async (_product: Product) => ["/cache/k1.jpg"]);

beforeEach(() => {
  vi.clearAllMocks();
  store = new MemoryStore();
  store.add(makeProduct());
  form = new FakeForm();
  browser = { openForm: vi.fn(async () => form), close: vi.fn(async () => {}) };
  settings = { seller_postal_code: "10115", seller_city: null, stop_before_submit: false, direct_buy: false, private_seller: true };
  damaged = false;
  work = new OneAtATime();
  publisher = createPublisher({
    store,
    photoCache: { ensureCached },
    settings: { read: async () => ({ settings, warning: damaged ? "broken" : null, damaged }) },
    browser,
    events: { emit },
    user: "Ben",
    work,
    log: () => {},
  });
});

const listing = (platform: ListingPlatform = "kleinanzeigen") => store.listing(platform);

/** Publishes and waits until everything has been written. */
async function publish(platform: ListingPlatform = "kleinanzeigen") {
  await publisher.publish("p1", platform);
  await publisher.finished();
}

describe("what is refused before the browser opens", () => {
  const refused = async (reason: RegExp, platform: ListingPlatform = "kleinanzeigen") => {
    await expect(publisher.publish("p1", platform)).rejects.toThrow(reason);
    expect(browser.openForm).not.toHaveBeenCalled();
    expect(store.writes).toEqual([]);
    expect(publisher.isBusy()).toBe(false);
  };
  const change = (product: Partial<Product>, own: Partial<Listing> = {}) =>
    store.add(makeProduct(product, { kleinanzeigen: own, vinted: own }));

  it.each([
    ["published", /already published/],
    ["check", /may already be on Kleinanzeigen/],
  ] as const)("a listing that is %s", async (status, reason) => {
    change({}, { status });
    await refused(reason);
  });

  it("no missing category for Vinted, where the person chooses it", async () => {
    change({}, { category_path: null });
    await publish("vinted");
    expect(browser.openForm).toHaveBeenCalledWith("vinted");
  });

  it("a sold product", async () => {
    change({ status: "sold" });
    await refused(/sold/);
  });

  it("a product somebody else is publishing, on either platform", async () => {
    change({ claim: { by: "Mia", since: "2026-12-24T09:00:00.000Z", platform: "vinted" } });
    await refused(/Mia/);
    await expect(publisher.publish("p1", "kleinanzeigen")).rejects.toThrow(ClaimedError);
  });

  it.each<[string, Partial<Product>, Partial<Listing>, RegExp]>([
    ["title", { title: " " }, { title: "What Claude wrote" }, /title/],
    ["description", {}, { description: "" }, /description/],
    ["price", { price_cents: null }, {}, /price/],
    ["price above zero", { price_cents: 0 }, {}, /price/],
    ["photo", { photos: [] }, {}, /photo/],
    ["category", {}, { category_path: null }, /category.*Refresh categories.*Settings/],
  ])("a product without a %s", async (_name, product, own, reason) => {
    change(product, own);
    await refused(reason);
  });

  it("a giveaway without a price on Vinted, which knows no giveaways", async () => {
    change({ price_cents: null }, { price_type: "zu_verschenken" });
    await refused(/price/, "vinted");
  });

  it("a giveaway that has a price", async () => {
    change({ price_cents: 5000 }, { price_type: "zu_verschenken" });
    await refused(/give.*away.*price/i);
  });

  it("names everything that is missing at once", async () => {
    change({ price_cents: null, photos: [] });
    await refused(/price.*photo|photo.*price/s);
  });

  it("a price with cents on Kleinanzeigen, which takes whole euros only", async () => {
    change({ price_cents: 1250 });
    await refused(/whole euros/);
  });

  it("a title that is too long for Kleinanzeigen", async () => {
    change({ title: "x".repeat(66) });
    await refused(/65/);
  });

  it("everything while the settings file is damaged", async () => {
    damaged = true;
    await refused(/settings file is damaged/);
  });

  it("a second publish while one is running", async () => {
    form.result = new Promise(() => {});
    await publisher.publish("p1", "kleinanzeigen");
    store.add(makeProduct({ id: "p2" }));
    await expect(publisher.publish("p2", "kleinanzeigen")).rejects.toThrow(/still publishing/);
    expect(store.row("p2").claim).toBeNull();
  });
});

it("needs no price for something given away", async () => {
  store.add(makeProduct({ price_cents: null }, { kleinanzeigen: { price_type: "zu_verschenken" } }));
  await publish();
  expect(form.draft).toMatchObject({ priceCents: null, priceType: "zu_verschenken" });
  expect(listing().status).toBe("published");
});

it("sends cents to Vinted", async () => {
  store.add(makeProduct({ price_cents: 1250 }));
  await publish("vinted");
  expect(form.draft).toMatchObject({ priceCents: 1250 });
});

describe("the automatic way", () => {
  it("fills in what the product says, submits and saves the ad", async () => {
    settings.direct_buy = true;
    store.add(makeProduct({ title: "Renamed in Listly" }));
    await publish();
    expect(form.draft).toEqual({
      title: "Renamed in Listly",
      description: "Ungetragen, mit Karton.",
      priceCents: 11200,
      priceType: "festpreis",
      photos: ["/cache/k1.jpg"],
      categoryPath: ["Mode & Beauty", "Herrenschuhe", "Sneaker & Sportschuhe"],
      brand: "Nike",
      color: "Rot",
      size: "39",
      material: null,
      condition: "neu",
      directBuy: true,
      postalCode: "10115",
    });
    expect(form.steps).toEqual(["fill", "ready", "submit", "wait", "close"]);
    expect(listing()).toMatchObject({
      status: "published",
      external_url: "https://www.kleinanzeigen.de/s-anzeige/42",
      error: null,
    });
    expect(Date.now() - Date.parse(listing().posted_at!)).toBeLessThan(120_000);
    expect(store.row()).toMatchObject({ status: "published", claim: null });
    expect(publisher.progress(store.row())).toBeNull();
    expect(publisher.isBusy()).toBe(false);
    expect(browser.close).toHaveBeenCalled();
  });

  it("saves the listing first, then the product, then releases it", async () => {
    await publish();
    expect(store.writes.map((write) => Object.keys(write)[0])).toEqual(["claim", "listing", "product", "claim"]);
  });

  it("answers once the product is claimed, not when the ad is online", async () => {
    form.result = new Promise(() => {});
    await publisher.publish("p1", "kleinanzeigen");
    expect(store.row().claim).toMatchObject({ by: "Ben", platform: "kleinanzeigen" });
    expect(publisher.isBusy()).toBe(true);
  });

  it("keeps what could not be set as a note on the published listing", async () => {
    form.filled = { notes: ["Marke: \"Foo\" is not on the list."], missing: [], category: null };
    await publish();
    expect(listing()).toMatchObject({ status: "published", error: expect.stringContaining("Foo") });
  });

  it("does not submit while a required field is empty", async () => {
    form.filled = { notes: [], missing: ["Art", "Zustand"], category: null };
    await publish();
    expect(form.steps).not.toContain("submit");
    expect(listing()).toMatchObject({ status: "failed", error: expect.stringMatching(/Art.*Zustand/) });
    expect(store.row()).toMatchObject({ status: "ready", claim: null });
  });

  it("does not submit in another category than that of the product", async () => {
    form.filled = { notes: [], missing: [], category: 'The form shows the category "A" instead of "B".' };
    await publish();
    expect(form.steps).not.toContain("submit");
    expect(listing()).toMatchObject({ status: "failed", error: expect.stringContaining('category "A"') });
  });

  it.each([
    ["filling in", () => (form.onFill = boom)],
    ["the last check of the button", () => (form.onReady = boom)],
    ["opening the browser", () => browser.openForm.mockImplementation(boom)],
    ["fetching the photos", () => ensureCached.mockImplementationOnce(boom)],
  ])("records a failure during %s and releases the product", async (_name, arrange) => {
    arrange();
    await publish();
    expect(form.steps).not.toContain("submit");
    expect(listing()).toMatchObject({ status: "failed", error: "Boom" });
    expect(store.row()).toMatchObject({ status: "ready", claim: null });
    expect(publisher.isBusy()).toBe(false);
  });

  it("closes the tab before it calls a publish failed, so that nobody can still send it", async () => {
    form.onFill = boom;
    store.beforeWrite = (write) => {
      if ("listing" in write) expect(form.steps).toContain("close");
    };
    await publish();
    expect(listing().status).toBe("failed");
  });

  it("records what the form complained about as failed", async () => {
    form.result = { kind: "rejected", errors: ["Bitte gib einen Wert ein.", "Bitte gib eine PLZ ein."] };
    await publish();
    expect(listing()).toMatchObject({ status: "failed", error: expect.stringMatching(/einen Wert.*PLZ/s) });
    expect(form.steps.at(-1)).toBe("close");
    expect(store.row()).toMatchObject({ status: "ready", claim: null });
  });

  it("asks to check when the tab was closed after the submit", async () => {
    form.result = { kind: "unknown" };
    await publish();
    expect(listing()).toMatchObject({ status: "check", error: expect.stringContaining("Look") });
    expect(store.row()).toMatchObject({ status: "ready", claim: null });
  });

  it.each<[string, () => void]>([
    ["the click", () => (form.onSubmit = boom)],
    ["waiting for the result", () => (form.outcome = async () => boom())],
  ])("never calls it failed when %s breaks", async (_name, arrange) => {
    form.result = { kind: "unknown" };
    arrange();
    await publish();
    expect(listing().status).toBe("check");
  });

  it.each<[Outcome, string]>([
    [{ kind: "published", url: null }, "published"],
    [{ kind: "unknown" }, "check"],
  ])("believes the page when the person sent the form themselves: %j", async (sent, status) => {
    form.sentByPerson = sent;
    form.onFill = boom;
    await publish();
    expect(listing().status).toBe(status);
  });

  it("notices when the person sent the form again just before the tab was closed", async () => {
    form.result = { kind: "rejected", errors: ["Bitte gib einen Wert ein."] };
    form.sentByPerson = { kind: "published", url: null };
    await publish();
    expect(listing().status).toBe("published");
  });

  it("does not make a sold product unsold", async () => {
    form.onSubmit = () => (store.row().status = "sold");
    await publish();
    expect(store.row()).toMatchObject({ status: "sold", claim: null });
    expect(listing().status).toBe("published");
  });
});

describe("losing the claim while filling in", () => {
  it("does not submit and leaves the product to the other person", async () => {
    form.onFill = () => void (store.row().claim = { by: "Mia", since: null, platform: "kleinanzeigen" });
    await publish();
    expect(form.steps).not.toContain("submit");
    expect(listing().status).toBe("pending");
    expect(store.row().claim).toMatchObject({ by: "Mia" });
    expect(publisher.progress(store.row())).toMatchObject({ state: "error", text: expect.stringContaining("Mia") });
  });

  it("does not submit when the listing went online elsewhere", async () => {
    form.onFill = () => void Object.assign(listing(), { status: "published", external_url: "https://x.test/1" });
    await publish();
    expect(form.steps).not.toContain("submit");
    expect(listing()).toMatchObject({ status: "published", external_url: "https://x.test/1" });
    expect(store.row().claim).toBeNull();
  });

  it("refuses a product that was thrown away", async () => {
    store.row().status = "discarded";
    await expect(publisher.publish("p1", "kleinanzeigen")).rejects.toThrow(/thrown away/);
    expect(form.steps).toEqual([]);
    expect(store.row().claim).toBeNull();
  });

  it.each([false, true])("goes no further when the product was sold meanwhile (stop mode: %s)", async (stop) => {
    settings.stop_before_submit = stop;
    form.onFill = () => void (store.row().status = "sold");
    await publish();
    expect(form.steps).toEqual(["fill", ...(stop ? [] : ["ready"]), "evidence", "close"]);
    expect(listing()).toMatchObject({ status: "failed", error: expect.stringContaining("sold") });
    expect(store.row()).toMatchObject({ status: "sold", claim: null });
  });

  it("does not hand the form to the person either", async () => {
    settings.stop_before_submit = true;
    form.onFill = () => void (store.row().claim = null);
    await publish();
    expect(form.steps).not.toContain("wait for the person");
  });

  it("still records an ad that went online, but leaves the claim of the other person", async () => {
    form.onSubmit = () => (store.row().claim = { by: "Mia", since: null, platform: "vinted" });
    await publish();
    expect(listing().status).toBe("published");
    expect(store.row().claim).toMatchObject({ by: "Mia" });
  });
});

describe("changes made while the form is being filled in", () => {
  it.each<[string, () => void]>([
    ["the price", () => void (store.row().price_cents = 99900)],
    ["the title", () => void (store.row().title = "Another title")],
    ["the description", () => void (listing().description = "Mit Kratzern.")],
    ["the price type", () => void (listing().price_type = "vb")],
    ["the photos", () => void (store.row().photos = [{ key: "k2", name: "2.jpg", url: "https://files.test/2" }])],
    ["the postal code", () => void (settings = { ...settings, seller_postal_code: "20095" })],
  ])("submits nothing when %s changed", async (_name, change) => {
    form.onFill = change;
    await publish();
    expect(form.steps).not.toContain("submit");
    expect(listing()).toMatchObject({ status: "failed", error: expect.stringMatching(/changed.*Nothing was submitted/) });
    expect(store.row().claim).toBeNull();
  });

  it("does not hand an outdated form to the person either", async () => {
    settings.stop_before_submit = true;
    form.onFill = () => void (store.row().price_cents = 99900);
    await publish();
    expect(form.steps).not.toContain("wait for the person");
    expect(listing().status).toBe("failed");
  });

  it("goes on when only the signature of a photo link or the notes changed", async () => {
    form.onFill = () => {
      store.row().notes = "From the attic";
      store.row().photos = store.row().photos.map((photo) => ({ ...photo, url: `${photo.url}?signature=2` }));
    };
    await publish();
    expect(listing().status).toBe("published");
  });

  it.each(["onFill", "onReady"] as const)("leaves the submit to the person when that was switched on (%s)", async (moment) => {
    form[moment] = () => void (settings = { ...settings, stop_before_submit: true });
    await publish();
    expect(form.steps).not.toContain("submit");
    expect(form.steps).toContain("wait for the person");
  });

  it("submits nothing when the settings can no longer be read", async () => {
    form.onFill = () => void (damaged = true);
    await publish();
    expect(form.steps).not.toContain("submit");
    expect(listing()).toMatchObject({ status: "failed", error: expect.stringContaining("settings file is damaged") });
  });
});

describe("stopping before the submit", () => {
  beforeEach(() => void (settings.stop_before_submit = true));

  it("never clicks, and records what the person did", async () => {
    await publish();
    expect(form.steps).toEqual(["fill", "wait for the person", "close"]);
    expect(listing().status).toBe("published");
  });

  it("asks the person to correct the category", async () => {
    form.filled = { notes: [], missing: [], category: 'The form shows the category "A" instead of "B".' };
    form.result = new Promise(() => {});
    await publisher.publish("p1", "kleinanzeigen");
    await vi.waitFor(() => expect(publisher.progress(store.row())).toMatchObject({ state: "waiting" }));
    expect(publisher.progress(store.row())!.text).toMatch(/category "A".*change/i);
  });

  it("holds the product and says whose turn it is while the tab is open", async () => {
    let end!: (outcome: Outcome) => void;
    form.result = new Promise((resolve) => (end = resolve));
    form.filled = { notes: [], missing: ["Art"], category: null };
    await publisher.publish("p1", "kleinanzeigen");
    await vi.waitFor(() => expect(publisher.progress(store.row())).toMatchObject({ state: "waiting" }));
    expect(publisher.progress(store.row())!.text).toMatch(/Art/);
    expect(store.row().claim).toMatchObject({ by: "Ben" });
    end({ kind: "unknown" });
    await publisher.finished();
    expect(listing().status).toBe("check");
    expect(store.row().claim).toBeNull();
  });
});

describe("when Notion cannot be reached afterwards", () => {
  const failOn = (kind: "listing" | "product" | "claim") => {
    form.onSubmit = () => {
      store.beforeWrite = (write) => {
        if (kind in write) throw new Error("fetch failed");
      };
    };
  };

  it.each(["listing", "product", "claim"] as const)("keeps the claim when saving the %s failed", async (kind) => {
    failOn(kind);
    await publish();
    expect(store.row().claim).toMatchObject({ by: "Ben" });
    expect(listing().status).toBe(kind === "listing" ? "pending" : "published");
    expect(publisher.progress(store.row())).toMatchObject({ state: "error", text: expect.stringMatching(/online/) });
    expect(publisher.isBusy()).toBe(false);
  });

  it("asks to check at the next start", async () => {
    failOn("listing");
    await publish();
    store.beforeWrite = () => {};
    await publisher.recover();
    expect(listing().status).toBe("check");
    expect(store.row().claim).toBeNull();
  });
});

describe("an error kept in memory", () => {
  const shown = () => publisher.progress(store.row());

  it("goes when the other person has finished publishing, and does not come back", async () => {
    const anna = { by: "Mia", since: null, platform: "kleinanzeigen" as const };
    form.onFill = () => void (store.row().claim = anna);
    await publish();
    expect(shown()).toMatchObject({ state: "error" });
    store.row().claim = null;
    expect(shown()).toBeNull();
    store.row().claim = anna;
    expect(shown()).toBeNull();
  });

  it("stays when an ad is online unsaved and the other person has claimed the product", async () => {
    form.onSubmit = () => {
      store.row().claim = { by: "Mia", since: null, platform: "kleinanzeigen" };
      store.beforeWrite = () => {
        throw new Error("fetch failed");
      };
    };
    await publish();
    expect(shown()).toMatchObject({ state: "error", text: expect.stringContaining("is online on Kleinanzeigen") });
  });

  it("goes when the listing was taken down", async () => {
    form.onFill = () => void Object.assign(listing(), { status: "published" });
    await publish();
    store.row().title = "Renamed";
    expect(shown()).toMatchObject({ state: "error", text: expect.stringContaining("already published") });
    listing().status = "pending";
    expect(shown()).toBeNull();
  });

  it.each(["submitted", "not submitted"])("goes with the claim when the result could not be saved (%s)", async (sent) => {
    const offline = () => {
      store.beforeWrite = () => {
        throw new Error("fetch failed");
      };
    };
    if (sent === "submitted") form.onSubmit = offline;
    else {
      form.onFill = () => {
        offline();
        boom();
      };
    }
    await publish();
    expect(shown()).toMatchObject({ state: "error", text: expect.stringContaining("could not be saved") });
    store.row().claim = null;
    expect(shown()).toBeNull();
  });
});

describe("the start of Listly", () => {
  it("settles the claims this user left behind, and nobody else's", async () => {
    const claim = (by: string) => ({ by, since: "2026-12-24T09:00:00.000Z", platform: "vinted" as const });
    store.add(makeProduct({ claim: claim("Ben") }));
    store.add(makeProduct({ id: "p2", claim: claim("Mia") }));
    await publisher.recover();
    expect(store.listing("vinted").status).toBe("check");
    expect(store.listing("kleinanzeigen").status).toBe("pending");
    expect(store.row().claim).toBeNull();
    expect(store.listing("vinted", "p2").status).toBe("pending");
    expect(store.row("p2").claim).toMatchObject({ by: "Mia" });
  });

  it("leaves a product alone whose claim changed after the list was read", async () => {
    store.add(makeProduct({ claim: { by: "Ben", since: null, platform: "vinted" } }));
    const list = store.list.bind(store);
    store.list = async () => {
      const products = await list();
      store.row().claim = { by: "Mia", since: null, platform: "vinted" };
      return products;
    };
    await publisher.recover();
    expect(store.writes).toEqual([]);
    expect(store.row().claim).toMatchObject({ by: "Mia" });
  });

  it("refuses to publish until that is done", async () => {
    const recovering = publisher.recover();
    await expect(publisher.publish("p1", "kleinanzeigen")).rejects.toThrow(/still/);
    await recovering;
    await publish();
    expect(listing().status).toBe("published");
  });
});

describe("releasing by hand", () => {
  it("asks to check the listing, because the other person may have sent it", async () => {
    store.row().claim = { by: "Mia", since: null, platform: "kleinanzeigen" };
    expect(await publisher.release("p1")).toMatchObject({ claim: null });
    expect(listing().status).toBe("check");
  });

  it("is refused while this computer is publishing the product", async () => {
    form.result = new Promise(() => {});
    await publisher.publish("p1", "kleinanzeigen");
    await expect(publisher.release("p1")).rejects.toThrow(/this computer/);
    expect(store.row().claim).not.toBeNull();
  });

  it("is refused when nobody is publishing it", async () => {
    await expect(publisher.release("p1")).rejects.toThrow(/[Nn]obody/);
  });
});

it("tells the open pages about every step", async () => {
  const seen: unknown[] = [];
  emit.mockImplementation(() => seen.push(publisher.progress(store.row())?.text));
  form.onFill = (report) => report("Choose the category in the browser window", true);
  await publish();
  expect(emit).toHaveBeenCalledWith("p1");
  expect(seen).toContain("Choose the category in the browser window");
  expect(seen.at(-1)).toBeUndefined();
});

it("closes the browser when Listly stops, and waits for the result to be saved", async () => {
  let end!: (outcome: Outcome) => void;
  form.result = new Promise((resolve) => (end = resolve));
  browser.close.mockImplementation(async () => end({ kind: "unknown" }));
  await publisher.publish("p1", "kleinanzeigen");
  await vi.waitFor(() => expect(form.steps).toContain("submit"));
  await publisher.stop();
  expect(listing().status).toBe("check");
  expect(store.row().claim).toBeNull();
  await expect(publisher.publish("p1", "vinted")).rejects.toThrow(/stopping/);
});

it("records a publish that was stopped while filling in as failed", async () => {
  let breakOff!: () => void;
  form.onFill = () => new Promise((_resolve, reject) => (breakOff = () => reject(new Error("Target closed"))));
  browser.close.mockImplementation(async () => breakOff());
  await publisher.publish("p1", "kleinanzeigen");
  await vi.waitFor(() => expect(form.steps).toContain("fill"));
  await publisher.stop();
  expect(form.steps).not.toContain("submit");
  expect(listing()).toMatchObject({ status: "failed", error: expect.stringContaining("stopped") });
  expect(store.row().claim).toBeNull();
});

function boom(): never {
  throw new Error("Boom");
}
