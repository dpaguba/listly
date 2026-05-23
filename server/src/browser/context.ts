import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";
import type { ListingPlatform } from "../model.js";
import type { PublishingBrowser } from "./form.js";
import { kleinanzeigen } from "./kleinanzeigen.js";
import { PageForm } from "./page-form.js";
import { vinted } from "./vinted.js";

const FORMS = { kleinanzeigen, vinted };

export interface ListlyBrowser extends PublishingBrowser {
  /** A new tab in the profile of the platform, where the person is signed in. */
  openPage(platform: ListingPlatform): Promise<Page>;
  /** Calls back once when the window of the platform is closed, by whomever. */
  whenClosed(platform: ListingPlatform, listener: () => void): void;
}

export interface BrowserOptions {
  /** Holds one Chrome profile per platform. They contain the sessions and must stay on this computer. */
  profilesDir: string;
  /** For the tests. */
  headless?: boolean;
}

/** The real Chrome with a profile of its own for each platform, separate from the person's own one. */
export function createBrowser({ profilesDir, headless = false }: BrowserOptions): ListlyBrowser {
  /** Also those that are still starting, so that `close` misses none. */
  const open = new Map<ListingPlatform, Promise<BrowserContext>>();

  function contextFor(platform: ListingPlatform): Promise<BrowserContext> {
    let context = open.get(platform);
    if (!context) {
      context = launch(path.join(profilesDir, `${platform}-profile`), headless);
      open.set(platform, context);
      const forget = () => void open.delete(platform);
      context.then((started) => started.once("close", forget), forget);
    }
    return context;
  }

  async function openPage(platform: ListingPlatform): Promise<Page> {
    const context = await contextFor(platform);
    // A context that closes at this moment can leave the call without an answer.
    const closed = new Promise<never>((_resolve, reject) => context.once("close", () => reject(profileInUse())));
    closed.catch(() => {});
    return Promise.race([openTab(context), closed]);
  }

  return {
    openPage,

    async openForm(platform) {
      const page = await openPage(platform);
      return new PageForm(page, FORMS[platform], (shown) => keepEvidence(shown, profilesDir, platform));
    },

    whenClosed(platform, listener) {
      open.get(platform)?.then((context) => context.once("close", listener), () => {});
    },

    async close() {
      await Promise.all([...open.values()].map((starting) => starting.then((context) => context.close(), () => {})));
    },
  };
}

async function openTab(context: BrowserContext): Promise<Page> {
  const page = await context.newPage().catch((error: Error) => {
    throw isProfileInUse(error) ? profileInUse() : error;
  });
  // The empty tab Chrome starts with.
  for (const other of context.pages()) {
    if (other !== page && other.url() === "about:blank") await other.close().catch(() => {});
  }
  await page.bringToFront().catch(() => {});
  return page;
}

async function launch(profile: string, headless: boolean): Promise<BrowserContext> {
  try {
    return await chromium.launchPersistentContext(profile, {
      channel: "chrome",
      headless,
      args: [
        "--disable-blink-features=AutomationControlled",
        "--disable-features=IsolateOrigins,site-per-process",
        "--no-default-browser-check",
        "--no-first-run",
        "--password-store=basic",
        "--use-mock-keychain",
      ],
      ignoreDefaultArgs: ["--enable-automation"],
      locale: "de-DE",
      timezoneId: "Europe/Berlin",
      viewport: { width: 1280, height: 900 },
      // Listly closes the browser itself, after it has saved how far a publish got.
      handleSIGINT: false,
      handleSIGTERM: false,
      handleSIGHUP: false,
    });
  } catch (error) {
    const text = (error as Error).message;
    if (/distribution 'chrome' is not found/i.test(text)) {
      throw new Error("Google Chrome is not installed on this computer. Install it and try again.");
    }
    throw isProfileInUse(error as Error) ? profileInUse() : error;
  }
}

/** A second Chrome on the same profile hands over to the first one and ends right away. */
function isProfileInUse({ message }: Error): boolean {
  return /existing browser session|already in use|ProcessSingleton|SingletonLock|has been closed/i.test(message);
}

function profileInUse(): Error {
  return new Error("Close the Listly Chrome window and try again");
}

/** The page as it was, next to the profiles: it shows the account of the person, so it stays here. */
async function keepEvidence(page: Page, profilesDir: string, platform: ListingPlatform): Promise<void> {
  const dir = path.join(profilesDir, "debug");
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${platform}-${new Date().toISOString().replace(/[:.]/g, "-")}`);
  await page.screenshot({ path: `${file}.png`, fullPage: true });
  await writeFile(`${file}.html`, await page.content());
}
