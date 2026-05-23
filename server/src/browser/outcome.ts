import type { Page } from "playwright";
import type { Outcome } from "./form.js";
import type { PlatformForm } from "./platform.js";

const LOOK_EVERY_MS = 250;

interface Options {
  /** Form errors do not end the wait, as the person can correct them. */
  byPerson?: boolean;
  /** While the form is on its way, an error on the page says nothing about it. */
  sending?: () => boolean;
}

/** Looks at the page until it shows what became of the form, or until the tab is closed.
 * There is no time limit: a slow answer must not look like a failure. */
export async function waitForOutcome(
  page: Page,
  platform: PlatformForm,
  { byPerson = false, sending = () => false }: Options = {},
): Promise<Outcome> {
  let crashed = false;
  const onCrash = () => void (crashed = true);
  page.once("crash", onCrash);
  try {
    while (!page.isClosed() && !crashed) {
      try {
        const confirmed = await confirmation(page, platform);
        if (confirmed) return { kind: "published", url: confirmed.url };
        const errors = byPerson || sending() ? [] : await visibleErrors(page, platform);
        // The form can be sent between the two looks.
        if (errors.length > 0 && !sending()) return { kind: "rejected", errors };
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

async function confirmation(page: Page, platform: PlatformForm): Promise<{ url: string | null } | null> {
  const byAddress = platform.confirmedBy(new URL(page.url()));
  if (byAddress?.url) return byAddress;
  return (await platform.confirmedOn?.(page)) ?? byAddress;
}
