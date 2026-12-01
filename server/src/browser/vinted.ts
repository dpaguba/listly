// The "Artikel verkaufen" form of Vinted, as of May 2026. Listly fills in the photos, the texts and
// the price. The category and the fields that depend on it are left to the person.
import type { Page } from "playwright";
import type { Filled, ListingDraft, Report } from "./form.js";
import { acceptCookies, humanType, jitter, unlessSignIn } from "./page-actions.js";
import type { PlatformForm } from "./platform.js";

const FORM = "https://www.vinted.de/items/new";
const FILE_INPUT = 'input[data-testid="add-photos-input"]';
const THUMBNAIL = '[data-testid="media-upload-grid"] [data-testid^="image-wrapper-"] img';

export const vinted: PlatformForm = {
  fill,
  submitButton: (page) => page.locator('[data-testid="upload-form-save-button"]'),
  errors: '.web_ui__Validation__validation[role="alert"]',

  // Every item has such an address, so it counts only after the form was sent.
  confirmedBy({ hostname, origin, pathname }, submitted) {
    const [, item] = /^(\/items\/\d+(?:-[^/]*)?)\/?$/.exec(pathname) ?? [];
    return submitted && hostname === "www.vinted.de" && item ? { url: origin + item } : null;
  },

  isSubmission: (request) => request.method() === "POST" && /\/item_upload\/items\/?$/.test(new URL(request.url()).pathname),
};

async function fill(page: Page, draft: ListingDraft, report: Report, opened: () => void): Promise<Filled> {
  report("Opening the form on Vinted");
  await acceptCookies(page, "button#onetrust-accept-btn-handler");
  await page.goto(FORM, { waitUntil: "domcontentloaded" });
  await unlessSignIn(page, "Vinted", page.locator(FILE_INPUT).waitFor({ state: "attached" }));
  opened();

  report(`Adding ${draft.photos.length} photos`);
  const thumbnails = page.locator(THUMBNAIL);
  if ((await thumbnails.count()) > 0) throw new Error("The form already contained photos from an earlier try. Remove them on Vinted first.");
  await addPhotos(page, draft.photos);

  report("Filling in the form");
  await humanType(page.locator("#title"), draft.title);
  await jitter(500, 1000);
  await humanType(page.locator("#description"), draft.description);
  await jitter(500, 1000);
  const price = (draft.priceCents! / 100).toFixed(2).replace(".", ",");
  await page.locator("#price").fill(price);
  await page.locator("#price").blur();
  await jitter(500, 1000);

  report("Checking the form");
  await verify(page, draft, price);
  return { notes: [], missing: await missingFields(page, draft.categoryPath), category: null };
}

/** Set again only when nothing at all has happened, as the page may not have listened yet. */
async function addPhotos(page: Page, photos: string[]): Promise<void> {
  const thumbnails = page.locator(THUMBNAIL);
  for (let attempt = 1; ; attempt++) {
    await page.locator(FILE_INPUT).setInputFiles(photos);
    if (await thumbnails.first().waitFor({ state: "attached", timeout: 10_000 }).then(() => true, () => false)) break;
    if (attempt === 2) throw new Error("Vinted did not take the photos");
    await page.locator(FILE_INPUT).setInputFiles([]);
  }
  await thumbnails.nth(photos.length - 1).waitFor({ state: "attached", timeout: 30_000 + 10_000 * photos.length });
}

async function verify(page: Page, draft: ListingDraft, price: string): Promise<void> {
  const wrong: string[] = [];
  const lines = (text: string) => text.replace(/\r\n/g, "\n").trim();
  if ((await page.locator("#title").inputValue()).trim() !== draft.title) wrong.push("the title");
  if (lines(await page.locator("#description").inputValue()) !== lines(draft.description)) wrong.push("the description");
  const shown = (await page.locator("#price").inputValue()).replace(/[^\d,]/g, "");
  if (shown !== price) wrong.push(`the price (${shown || "empty"} instead of ${price})`);
  const count = await page.locator(THUMBNAIL).count();
  if (count !== draft.photos.length) wrong.push(`the number of photos (${count} instead of ${draft.photos.length})`);
  if (wrong.length > 0) throw new Error(`The form does not hold what it should: ${wrong.join("; ")}.`);
}

/** Vinted can suggest a category by itself, which may be another one than the product has. */
async function missingFields(page: Page, categoryPath: string[]): Promise<string[]> {
  const missing: string[] = [];
  const category = (await page.locator("#category").inputValue()).trim();
  const wanted = categoryPath.at(-1);
  if (!wanted) missing.push("Kategorie");
  else if (category.toLowerCase() !== wanted.toLowerCase()) missing.push(`Kategorie (${categoryPath.join(" > ")})`);
  for (const [id, name] of [["size", "Größe"], ["condition", "Zustand"]] as const) {
    const field = page.locator(`#${id}`);
    if ((await field.isVisible()) && !(await field.inputValue())) missing.push(name);
  }
  return missing;
}
