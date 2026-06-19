import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "playwright";
import type { ListingDraft } from "../src/browser/form.js";

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "browser");

/** The Chrome that Listly needs anyway, without a window. It knows no address, so that a request a
 * test forgot to answer cannot reach the real sites. */
export const launchChrome = (): Promise<Browser> =>
  chromium.launch({ channel: "chrome", args: ["--host-resolver-rules=MAP * ~NOTFOUND"] });

/** A tab that gets the given files by URL path. Nothing else is answered, so no test uses the network. */
export async function openTab(browser: Browser, files: Record<string, string>): Promise<Page> {
  const context = await browser.newContext();
  await context.route("**/*", async (route) => {
    const { pathname } = new URL(route.request().url());
    const file = files[pathname];
    if (file) await route.fulfill({ contentType: "text/html; charset=utf-8", body: await readFile(path.join(FIXTURES, file)) });
    else if (route.request().method() === "POST") await route.fulfill({ body: "" });
    else await route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5_000);
  return page;
}

export function makeDraft(changes: Partial<ListingDraft> = {}): ListingDraft {
  return {
    title: "Nike Air Jordan 1",
    description: "Ungetragen, mit Karton.\n\nVersand möglich.",
    priceCents: 11200,
    priceType: "festpreis",
    photos: [fileURLToPath(import.meta.url), path.join(FIXTURES, "ka-form.html")],
    categoryPath: ["Mode & Beauty", "Herrenschuhe", "Sneaker & Sportschuhe"],
    brand: "Nike",
    color: "Rot",
    size: "EUR 39",
    material: null,
    condition: "neu",
    directBuy: false,
    postalCode: "10115",
    ...changes,
  };
}
