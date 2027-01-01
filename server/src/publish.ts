// Publishing one product, from the claim to the saved result. "failed" is written only when the
// form was certainly not sent. Whenever that is in doubt, the listing becomes "check".
import { isDeepStrictEqual } from "node:util";
import type { Filled, ListingDraft, ListingForm, Outcome, PublishingBrowser, Report } from "./browser/form.js";
import {
  acquire,
  AlreadyOnlineError,
  confirmStillMine,
  isClaimOf,
  isOffline,
  listingOf,
  RefusedError,
  settleClaim,
} from "./claim.js";
import type { ProductEvents } from "./events.js";
import { PLATFORM_LABELS } from "./labels.js";
import { firstLine, messageFor } from "./messages.js";
import type { ListingPatch, ListingPlatform, Product, ProductStore } from "./model.js";
import type { OneAtATime } from "./one-at-a-time.js";
import type { PhotoCache } from "./photo-cache.js";
import type { Settings, SettingsStore } from "./settings.js";

/** What this computer is doing with a product, or why it could not save the result. */
export interface Progress {
  platform: ListingPlatform;
  /** "waiting": the person has to do something in the browser window. */
  state: "working" | "waiting" | "error";
  text: string;
}

/** Puts a product on a platform through the browser on this computer. */
export interface Publisher {
  /** Resolves once the product is claimed. The rest goes on, see `progress`. */
  publish(productId: string, platform: ListingPlatform): Promise<void>;
  isBusy(): boolean;
  /** An error is dropped once `product` shows that it is out of date. */
  progress(product: Product): Progress | null;
  /** Ends a claim by hand, whoever it belongs to. */
  release(productId: string): Promise<Product>;
  /** Settles the claims an earlier run on this computer left behind. */
  recover(): Promise<void>;
  /** Resolves when nothing is being published. */
  finished(): Promise<void>;
  /** Closes the browser and saves how far the running publish got. */
  stop(): Promise<void>;
}

export interface PublisherDeps {
  store: ProductStore;
  photoCache: Pick<PhotoCache, "ensureCached">;
  settings: Pick<SettingsStore, "read">;
  browser: PublishingBrowser;
  events: Pick<ProductEvents, "emit">;
  user: string;
  work: OneAtATime;
  log?: (text: string) => void;
}

/** The title field of Kleinanzeigen takes no more. */
const KLEINANZEIGEN_TITLE_LENGTH = 65;

export function createPublisher(deps: PublisherDeps): Publisher {
  const { store, browser, events, user, work, log = console.log } = deps;
  /** `holds` tells whether it is still true for the product as it is now. */
  const progress = new Map<string, { shown: Progress; holds: (now: Product) => boolean }>();
  let running: Promise<void> = Promise.resolve();
  let publishing: string | null = null;
  let stopping = false;

  function show(id: string, next: Progress | null, holds: (now: Product) => boolean = () => true): void {
    if (next) progress.set(id, { shown: next, holds });
    else progress.delete(id);
    events.emit(id);
  }

  async function readSettings(): Promise<Settings> {
    const { settings, damaged } = await deps.settings.read();
    if (damaged) {
      throw new RefusedError(
        "The settings file is damaged, so Listly does not know whether to stop before submitting. Open Settings and save them again.",
      );
    }
    return settings;
  }

  /** The last look before the form is sent or handed over. Returns the settings as they are now. */
  async function confirmFilledIn(filledIn: Product, platform: ListingPlatform, settings: Settings): Promise<Settings> {
    const now = await confirmStillMine(store, filledIn.id, user, platform);
    const current = await readSettings();
    const content = (product: Product, by: Settings) => toDraft(product, platform, by, product.photos.map(({ key }) => key));
    if (!isDeepStrictEqual(content(now, current), content(filledIn, settings))) {
      throw new RefusedError("The product or the settings changed while the form was being filled in. Nothing was submitted. Publish it again.");
    }
    return current;
  }

  async function run(product: Product, platform: ListingPlatform, settings: Settings): Promise<void> {
    const { id } = product;
    const name = PLATFORM_LABELS[platform];
    const say: Report = (text, waiting = false) => {
      log(`[${platform}] ${text}`);
      show(id, { platform, state: waiting ? "waiting" : "working", text });
    };

    let form: ListingForm | null = null;
    /** From here on the form may have been sent, whatever error comes. */
    let handedOver = false;
    let notes: string[] = [];
    let outcome: Outcome | null = null;
    let failure: Error | null = null;

    try {
      const reason = whyIncomplete(product, platform);
      if (reason) throw new Error(reason);
      say("Fetching the photos");
      const photos = await deps.photoCache.ensureCached(product);
      say("Opening the browser");
      if (stopping) throw new Error("stopped");
      form = await browser.openForm(platform);
      const filled = await form.fill(toDraft(product, platform, settings, photos), say);
      notes = filled.notes;

      let byPerson = settings.stop_before_submit || (await readSettings()).stop_before_submit;
      if (!byPerson) {
        if (filled.category) throw new Error(`${filled.category} Nothing was submitted.`);
        if (filled.missing.length > 0) {
          throw new Error(`${name} requires these fields, and they are still empty: ${filled.missing.join(", ")}.`);
        }
        await form.ready();
      }
      const current = await confirmFilledIn(product, platform, settings);
      byPerson ||= current.stop_before_submit;
      handedOver = true;

      if (byPerson) {
        say(personsTurn(name, filled), true);
        outcome = await form.outcome({ byPerson: true });
      } else {
        say(`Submitting. If ${name} asks something in the browser window, answer it there.`);
        // Even a click that ends in an error may have arrived.
        await form.submit().catch((error: Error) => log(`[${platform}] submit: ${firstLine(error)}`));
        outcome = await form.outcome({ byPerson: false });
      }
    } catch (error) {
      failure = stopping ? new Error("Listly was stopped before the form was submitted.") : (error as Error);
      log(`[${platform}] ${firstLine(failure)}`);
    }

    if (outcome?.kind !== "published") await form?.keepEvidence().catch(() => {});
    // An open form could still be sent after it was called failed.
    await form?.close().catch(() => {});
    await browser.close().catch(() => {});
    if (!outcome || outcome.kind === "rejected") outcome = form?.sent() ?? outcome;
    if (!outcome && handedOver) outcome = { kind: "unknown" };

    if (!outcome) await saveFailure(id, platform, failure!);
    else if (outcome.kind === "rejected") {
      await saveFailure(id, platform, new Error(`${name} did not accept the form: ${outcome.errors.join(" ")}`));
    } else {
      await saveSent(id, platform, outcome, notes);
    }
  }

  /** The form was certainly not sent. */
  async function saveFailure(id: string, platform: ListingPlatform, failure: Error): Promise<void> {
    const text = firstLine(failure);
    try {
      const product = await store.get(id);
      if (!product || !isClaimOf(product, user, platform)) {
        // It is somebody else's now, and so is what the listing says.
        show(id, { platform, state: "error", text }, (now) => product !== null && isUnchanged(now, product, platform));
        return;
      }
      const { status } = listingOf(product, platform);
      const taken = failure instanceof AlreadyOnlineError || status === "published" || status === "check";
      if (!taken) await store.patchListing(id, platform, { status: "failed", error: text });
      const released = await store.setClaim(id, null);
      show(id, taken ? { platform, state: "error", text } : null, (now) => isUnchanged(now, released, platform));
    } catch (error) {
      const unsaved = `Nothing was submitted (${text}), but this could not be saved: ${messageFor(error as Error)}`;
      show(id, { platform, state: "error", text: unsaved }, (now) => isClaimOf(now, user, platform));
    }
  }

  /** The form was sent, or may have been. If saving that fails, the claim stays, so that nobody
   * publishes the product again before a person has looked. */
  async function saveSent(
    id: string,
    platform: ListingPlatform,
    outcome: Exclude<Outcome, { kind: "rejected" }>,
    notes: string[],
  ): Promise<void> {
    const name = PLATFORM_LABELS[platform];
    try {
      let product: Product;
      if (outcome.kind === "published") {
        const listing: ListingPatch = {
          status: "published",
          external_url: outcome.url,
          posted_at: new Date().toISOString(),
          error: notes.join("\n") || null,
        };
        product = await store.patchListing(id, platform, listing);
        if (isOffline(product)) product = await store.patch(id, { status: "published" });
      } else {
        const current = await store.get(id);
        if (!current) throw new Error("the product no longer exists");
        product = current;
        if (listingOf(product, platform).status !== "published") {
          const error = `It is not known whether the listing was created. Look on ${name}.`;
          product = await store.patchListing(id, platform, { status: "check", error });
        }
      }
      if (isClaimOf(product, user, platform)) await store.setClaim(id, null);
      show(id, null);
    } catch (error) {
      const state = outcome.kind === "published" ? `is online on ${name}` : `may be online on ${name}`;
      const link = outcome.kind === "published" && outcome.url ? ` (${outcome.url})` : "";
      const text = `This product ${state}${link}, but that could not be saved: ${messageFor(error as Error)} Do not publish it again. Release it, then answer the question about the listing.`;
      // The claim may be the other person's by now, and they have to know this too.
      show(id, { platform, state: "error", text }, (now) => now.claim !== null);
    }
  }

  return {
    async publish(productId, platform) {
      if (stopping) throw new RefusedError("Listly is stopping");
      const end = work.begin("publishing a product");
      try {
        const settings = await readSettings();
        const before = await store.get(productId);
        if (!before) throw new RefusedError("This product no longer exists");
        const reason = whyIncomplete(before, platform);
        // What is already online or claimed is the better answer, and `acquire` gives it.
        if (reason && !before.claim && isPublishable(before, platform)) throw new RefusedError(reason);
        publishing = productId;
        const product = await acquire(store, productId, platform, user);

        progress.delete(productId);
        running = run(product, platform, settings).finally(() => {
          publishing = null;
          end();
        });
      } catch (error) {
        publishing = null;
        end();
        throw error;
      }
    },

    isBusy: () => work.isBusy(),

    progress(product) {
      const kept = progress.get(product.id);
      if (!kept) return null;
      if (kept.holds(product)) return kept.shown;
      progress.delete(product.id);
      return null;
    },

    async release(productId) {
      if (publishing === productId) {
        throw new RefusedError("This product is being published on this computer. Close the browser tab to end that.");
      }
      const product = await store.get(productId);
      if (!product) throw new RefusedError("This product no longer exists");
      if (!product.claim) throw new RefusedError("Nobody is publishing this product");
      const settled = await settleClaim(store, product);
      show(productId, null);
      return settled;
    },

    async recover() {
      const end = work.begin("checking what an earlier run left behind");
      try {
        for (const product of await store.list()) {
          if (product.claim?.by !== user) continue;
          await settleClaim(store, product);
          events.emit(product.id);
        }
      } finally {
        end();
      }
    },

    finished: () => running,

    async stop() {
      stopping = true;
      await browser.close();
      await running;
    },
  };
}

function isUnchanged(now: Product, before: Product, platform: ListingPlatform): boolean {
  return isDeepStrictEqual(now.claim, before.claim) && listingOf(now, platform).status === listingOf(before, platform).status;
}

function isPublishable(product: Product, platform: ListingPlatform): boolean {
  const { status } = listingOf(product, platform);
  return status === "pending" || status === "failed";
}

function descriptionOf(product: Product, platform: ListingPlatform): string {
  const own = listingOf(product, platform).description?.trim();
  return own || product.listings.find(({ description }) => description?.trim())?.description?.trim() || "";
}

function whyIncomplete(product: Product, platform: ListingPlatform): string | null {
  if (product.status === "sold") return "This product is sold.";
  if (product.status === "discarded") return "This product was thrown away. Bring it back first.";
  const name = PLATFORM_LABELS[platform];
  const listing = listingOf(product, platform);
  const title = product.title.trim();
  const free = platform === "kleinanzeigen" && listing.price_type === "zu_verschenken";

  const missing = [
    !title && "a title",
    !descriptionOf(product, platform) && "a description",
    !free && !(product.price_cents && product.price_cents > 0) && "a price",
    product.photos.length === 0 && "a photo",
    // On Vinted the person chooses it in the form.
    platform === "kleinanzeigen" && categoryOf(listing.category_path).length === 0 && `a ${name} category (press Refresh categories in Settings, then get a new answer from Claude)`,
  ].filter(Boolean);
  if (missing.length > 0) return `Before publishing, this product needs: ${missing.join(", ")}.`;

  if (platform === "kleinanzeigen") {
    if (free && product.price_cents) {
      return "Kleinanzeigen would give this product away, but it has a price. Clear the price or change the price type.";
    }
    if (!free && product.price_cents! % 100 !== 0) {
      return "Kleinanzeigen takes whole euros only. Change the price, Listly does not round it for you.";
    }
    if (title.length > KLEINANZEIGEN_TITLE_LENGTH) {
      return `The title has ${title.length} characters. Kleinanzeigen takes at most ${KLEINANZEIGEN_TITLE_LENGTH}.`;
    }
  }
  return null;
}

function toDraft(product: Product, platform: ListingPlatform, settings: Settings, photos: string[]): ListingDraft {
  const listing = listingOf(product, platform);
  const { brand, color, size, material, condition } = product;
  return {
    title: product.title.trim(),
    description: descriptionOf(product, platform),
    priceCents: product.price_cents,
    priceType: listing.price_type ?? "vb",
    photos,
    categoryPath: categoryOf(listing.category_path),
    brand,
    color,
    size,
    material,
    condition,
    directBuy: settings.direct_buy,
    postalCode: settings.seller_postal_code,
  };
}

function categoryOf(path: string | null): string[] {
  return (path ?? "")
    .split(">")
    .map((name) => name.trim())
    .filter(Boolean);
}

function personsTurn(name: string, { notes, missing, category }: Filled): string {
  const parts = [`The form is filled in. Check it in the browser window and submit it there. To stop, close the tab.`];
  if (category) parts.push(`${category} Change it there and check the fields below it.`);
  if (missing.length > 0) parts.push(`${name} still requires: ${missing.join(", ")}.`);
  return [...parts, ...notes].join(" ");
}
