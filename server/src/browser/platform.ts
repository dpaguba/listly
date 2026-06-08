import type { Locator, Page, Request } from "playwright";
import type { Filled, ListingDraft, Report } from "./form.js";

/** What Listly knows about the listing form of one platform. */
export interface PlatformForm {
  /** Opens the form in this tab and fills it in. Calls `opened` once the form itself is there. */
  fill(page: Page, draft: ListingDraft, report: Report, opened: () => void): Promise<Filled>;
  submitButton(page: Page): Locator;
  /** Matches the errors the form shows, and nothing once the form is gone. */
  errors: string;
  /** Whether this address means that a listing was created, and the link to it. `submitted` tells
   * whether the form was sent from this tab and not refused. */
  confirmedBy(address: URL, submitted: boolean): { url: string | null } | null;
  /** The same for a confirmation that shows only in the page. */
  confirmedOn?(page: Page): Promise<boolean>;
  /** The link to the new listing, from the loaded confirmation page. */
  linkOn?(page: Page): Promise<string | null>;
  /** Whether this request sends the form. */
  isSubmission(request: Request): boolean;
}
