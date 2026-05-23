import type { Page } from "playwright";
import { RefusedError } from "../claim.js";
import { PLATFORM_LABELS } from "../labels.js";
import type { ListingPlatform } from "../model.js";
import type { OneAtATime } from "../one-at-a-time.js";
import { refreshCategories } from "./categories.js";
import type { ListlyBrowser } from "./context.js";

const SIGN_IN_PAGES: Record<ListingPlatform, string> = {
  kleinanzeigen: "https://www.kleinanzeigen.de/m-einloggen.html",
  vinted: "https://www.vinted.de/",
};

/** What the person does with the platforms outside of publishing. */
export interface Sessions {
  /** Opens the browser. The person signs in there by hand. */
  openSignIn(platform: ListingPlatform): Promise<void>;
  /** Closes the browser, which saves the session in its profile. */
  finishSignIn(platform: ListingPlatform): Promise<void>;
  /** Returns the number of categories. */
  refreshCategories(platform: ListingPlatform): Promise<number>;
}

export function createSessions(deps: {
  browser: ListlyBrowser;
  work: OneAtATime;
  categoriesDir: string;
  refresh?: (page: Page, platform: ListingPlatform, dir: string) => Promise<number>;
}): Sessions {
  const { browser, work, refresh = refreshCategories } = deps;
  let signingIn: ListingPlatform | null = null;

  return {
    async openSignIn(platform) {
      const end = work.begin(`waiting for you to finish signing in to ${PLATFORM_LABELS[platform]}`);
      let page: Page;
      try {
        page = await browser.openPage(platform);
      } catch (error) {
        end();
        throw error;
      }
      signingIn = platform;
      browser.whenClosed(platform, () => {
        signingIn = null;
        end();
      });
      // The window is open, so the person can also go there by hand.
      await page.goto(SIGN_IN_PAGES[platform], { waitUntil: "domcontentloaded" }).catch(() => {});
    },

    async finishSignIn(platform) {
      if (signingIn !== platform) throw new RefusedError("Open the sign-in page first");
      await browser.close();
    },

    async refreshCategories(platform) {
      const end = work.begin(`reading the categories of ${PLATFORM_LABELS[platform]}`);
      try {
        return await refresh(await browser.openPage(platform), platform, deps.categoriesDir);
      } finally {
        await browser.close().catch(() => {});
        end();
      }
    },
  };
}
