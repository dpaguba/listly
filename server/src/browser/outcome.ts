import type { Page } from "playwright";
import type { Outcome } from "./form.js";
import type { PlatformForm } from "./platform.js";

const LOOK_EVERY_MS = 250;

/** Whether the form left the page. "none" also when the site clearly refused it, and "unsure" when
 * it may have arrived, whatever the answer was. */
export type Submission = "none" | "sending" | "unsure";

interface Options {
  /** Form errors do not end the wait, as the person can correct them. */
  byPerson?: boolean;
  submission?: () => Submission;
  /** For the platform, see `confirmedBy`. */
  submitted?: () => boolean;
}

/** Looks at the page until it shows what became of the form, or until the tab is closed.
 * There is no time limit: a slow answer must not look like a failure. */
export async function waitForOutcome(
  page: Page,
  platform: PlatformForm,
  { byPerson = false, submission = () => "none", submitted = () => false }: Options = {},
): Promise<Outcome> {
  let crashed = false;
  const onCrash = () => void (crashed = true);
  page.once("crash", onCrash);
  try {
    while (!page.isClosed() && !crashed) {
      try {
        const confirmed = platform.confirmedBy(new URL(page.url()), submitted());
        if (confirmed || (await platform.confirmedOn?.(page))) {
          return { kind: "published", url: confirmed?.url ?? (await linkOn(page, platform)) };
        }
        const errors = byPerson ? [] : await visibleErrors(page, platform);
        // Read after the errors, because the form can be sent while Listly looks for them. While it
        // is on its way, an error says nothing about it.
        const state = submission();
        if (errors.length > 0 && state === "none") return { kind: "rejected", errors };
        if (errors.length > 0 && state === "unsure") return { kind: "unknown" };
      } catch {
        // The page is changing or closing. The next look tells which.
      }
      await new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS));
    }
    return { kind: "unknown" };
  } finally {
    page.off("crash", onCrash);
  }
}

export async function visibleErrors(page: Page, platform: PlatformForm): Promise<string[]> {
  const texts = await page.locator(platform.errors).filter({ visible: true }).allInnerTexts();
  return [...new Set(texts.map((text) => text.replace(/\s+/g, " ").trim()).filter(Boolean))];
}

/** The title comes before the rest of the page. Without a link the listing is online all the same. */
async function linkOn(page: Page, platform: PlatformForm): Promise<string | null> {
  try {
    await page.waitForLoadState("domcontentloaded");
    return (await platform.linkOn?.(page)) ?? null;
  } catch {
    return null;
  }
}
