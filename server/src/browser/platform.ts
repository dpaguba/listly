import type { Locator, Page, Request } from "playwright";
import type { Filled, ListingDraft, Report } from "./form.js";

/** What Listly knows about the listing form of one platform. */
export interface PlatformForm {
  /** Opens the form in this tab and fills it in. Calls `opened` once the form itself is there. */
  fill(page: Page, draft: ListingDraft, report: Report, opened: () => void): Promise<Filled>;
  submitButton(page: Page): Locator;
  /** Matches the errors the form shows, and nothing once the form is gone. */
  errors: string;
  /** Whether this address is reached only after a listing was created, and the link to it. */
  confirmedBy(address: URL): { url: string | null } | null;
  /** The same for a confirmation that shows only in the page. */
  confirmedOn?(page: Page): Promise<{ url: string | null } | null>;
  /** Whether this request sends the form. */
  isSubmission(request: Request): boolean;
}
