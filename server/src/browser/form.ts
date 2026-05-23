import type { Condition, ListingPlatform, PriceType } from "../model.js";

/** What goes into the form on the platform. */
export interface ListingDraft {
  title: string;
  description: string;
  /** Null only when the item is given away. */
  priceCents: number | null;
  priceType: PriceType;
  /** Absolute paths, in order. */
  photos: string[];
  /** Names from the top level down. */
  categoryPath: string[];
  brand: string | null;
  color: string | null;
  size: string | null;
  material: string | null;
  condition: Condition | null;
  directBuy: boolean;
  postalCode: string | null;
}

/** Tells the person what is going on. With `waiting` it is their turn. */
export type Report = (text: string, waiting?: boolean) => void;

export interface Filled {
  /** Optional fields that could not be set, one sentence each. */
  notes: string[];
  /** Required fields that are still empty, by the name the form gives them. */
  missing: string[];
}

export type Outcome =
  | { kind: "published"; url: string | null }
  /** The form is still open and shows these errors, so nothing was created. */
  | { kind: "rejected"; errors: string[] }
  /** It may be online. */
  | { kind: "unknown" };

/** One listing form in its own browser tab. */
export interface ListingForm {
  /** Fills in everything and checks it. Throws when a field does not hold what it should. */
  fill(draft: ListingDraft, report: Report): Promise<Filled>;
  /** Throws unless the form can be submitted right now. Clicks nothing. */
  ready(): Promise<void>;
  /** The click that publishes. After it only `outcome` can tell what happened. */
  submit(): Promise<void>;
  /** Waits without a time limit. With `byPerson` form errors do not end it, as they can be corrected. */
  outcome(options: { byPerson: boolean }): Promise<Outcome>;
  /** Whether the person sent the form on their own while it was being filled in. Null: certainly not. */
  sent(): Outcome | null;
  /** Keeps a picture of the page on this computer, for finding out what went wrong. */
  keepEvidence(): Promise<void>;
  close(): Promise<void>;
}

export interface PublishingBrowser {
  openForm(platform: ListingPlatform): Promise<ListingForm>;
  close(): Promise<void>;
}
