// The "Anzeige aufgeben" form of Kleinanzeigen, as of December 2026. The fields are custom
// controls: a combobox or a dialog, next to a hidden input "attributeMap[<field>]" with the value.
import type { Locator, Page } from "playwright";
import type { Condition, PriceType } from "../model.js";
import type { Filled, ListingDraft, Report } from "./form.js";
import { acceptCookies, humanType, jitter, unlessSignIn } from "./page-actions.js";
import type { PlatformForm } from "./platform.js";

export const KLEINANZEIGEN_START = "https://www.kleinanzeigen.de/p-anzeige-aufgeben.html";
export const CATEGORY_LINKS = "a.category-selection-list-item-link";
export const KLEINANZEIGEN_COOKIES = "#gdpr-banner-accept";

const CONFIRMATION = "/p-anzeige-aufgeben-bestaetigung.html";
const TITLE = "#ad-title";
const DESCRIPTION = "#ad-description";
const PRICE = "#ad-price-amount";
const PRICE_TYPE = "#ad-price-type";
const POSTAL_CODE = "#ad-zip-code";
const THUMBNAIL = 'img[alt="Bild zur Anzeige"]';
/** The hidden input holds what is sent. It is missing where only radio buttons are shown. */
const DIRECT_BUY_VALUE = 'form input[type="hidden"][name="buyNow"]';
const UPLOADS = ["/p-bild-hochladen.html", "/p-dokument-hochladen.json"];

const PRICE_TYPES: Record<PriceType, string> = {
  vb: "VB",
  festpreis: "Festpreis",
  zu_verschenken: "Zu verschenken",
};

/** The site has fewer steps than Listly. The first name it offers is taken. */
const CONDITIONS: Record<Condition, string[]> = {
  neu: ["Neu"],
  neuwertig: ["Neuwertig", "Sehr Gut"],
  sehr_gut: ["Sehr Gut"],
  gut: ["Gut"],
  in_ordnung: ["In Ordnung"],
  defekt: ["Defekt"],
};

export const kleinanzeigen: PlatformForm = {
  fill,
  submitButton: (page) => page.locator("form").getByRole("button", { name: "Anzeige aufgeben", exact: true }),
  errors: 'form [id$="-error"], form .text-critical',

  confirmedBy(address) {
    if (address.pathname !== CONFIRMATION) return null;
    return { url: adUrl(address.searchParams.get("adId")) };
  },

  async confirmedOn(page) {
    return /Anzeige geht bald online/i.test(await page.title());
  },

  async linkOn(page) {
    return adUrl(/\badId: *["']?(\d+)/.exec(await page.content())?.[1]);
  },

  isSubmission(request) {
    const { hostname, pathname } = new URL(request.url());
    if (request.method() !== "POST" || hostname !== "www.kleinanzeigen.de") return false;
    return pathname.includes(".submitListing") || (pathname.startsWith("/p-") && !UPLOADS.includes(pathname));
  },
};

function adUrl(id: string | null | undefined): string | null {
  return id && /^\d+$/.test(id) ? `https://www.kleinanzeigen.de/s-anzeige/${id}` : null;
}

async function fill(page: Page, draft: ListingDraft, report: Report, opened: () => void): Promise<Filled> {
  report("Opening the form on Kleinanzeigen");
  await openKleinanzeigen(page);
  const chosenBy = await chooseCategory(page, draft.categoryPath, report);
  opened();

  const notes: string[] = [];
  report(`Adding ${draft.photos.length} photos`);
  await addPhotos(page, draft.photos);

  report("Filling in the form");
  await humanType(page.locator(TITLE), draft.title);
  await jitter(800, 1500);
  await humanType(page.locator(DESCRIPTION), draft.description);
  await jitter(500, 1000);
  await setAttributes(page, draft, notes);
  await setPrice(page, draft);
  await setShipping(page, !isPickupOnly(draft));
  await setDirectBuy(page, draft, notes);
  if (draft.postalCode && (await page.locator(POSTAL_CODE).inputValue()) !== draft.postalCode) {
    await page.locator(POSTAL_CODE).fill(draft.postalCode);
    await jitter(400, 800);
  }

  report("Checking the form");
  await verify(page, draft);
  const missing = (await attributesOf(page)).filter(({ required, value }) => required && !value).map(({ name }) => name);
  // What the person chose in this run is right by definition.
  const category = chosenBy === "person" ? null : await categoryProblem(page, draft.categoryPath);
  return { notes, missing, category };
}

/** Opens the first page of a new ad, which is the choice of the category or the form itself. */
export async function openKleinanzeigen(page: Page): Promise<void> {
  await acceptCookies(page, KLEINANZEIGEN_COOKIES);
  await page.goto(KLEINANZEIGEN_START, { waitUntil: "domcontentloaded" });
  await unlessSignIn(page, "Kleinanzeigen", page.locator(`${TITLE}, ${CATEGORY_LINKS}`).first().waitFor());
}

export interface CategoryLink {
  /** Position among all links of the page. */
  index: number;
  name: string;
  /** IDs from the top level down, such as 153/158/sandalen. */
  path: string;
  isParent: boolean;
}

export async function categoryLinks(page: Page): Promise<CategoryLink[]> {
  const links = await page
    .locator(CATEGORY_LINKS)
    .evaluateAll((all) => all.map((link) => ({ text: link.textContent ?? "", href: link.getAttribute("href") ?? "" })));
  return links.map(({ text, href }, index) => {
    const query = new URLSearchParams(href.slice(href.indexOf("?")));
    return { index, name: text.trim(), path: query.get("path") ?? "", isParent: query.get("isParent") === "true" };
  });
}

/** Every level is a column of its own, and all open columns stay on the page. */
export function childrenOf(links: CategoryLink[], parent: string): CategoryLink[] {
  const prefix = parent ? `${parent}/` : "";
  return links.filter(({ path }) => path.startsWith(prefix) && path !== parent && !path.slice(prefix.length).includes("/"));
}

async function chooseCategory(page: Page, names: string[], report: Report): Promise<"site" | "listly" | "person"> {
  const title = page.locator(TITLE);
  if (await title.isVisible()) return "site";

  if (await clickThrough(page, names)) {
    await jitter(300, 600);
    await page.locator('form[action$="/p-anzeige-aufgeben-schritt2.html"] button[type="submit"]').click();
    await title.waitFor();
    return "listly";
  }
  report(
    `Listly could not find the category "${names.join(" > ")}". Choose it in the browser window and press Weiter. Listly goes on by itself.`,
    true,
  );
  // No time limit: this ends when the form appears or the tab is closed.
  await title.waitFor({ timeout: 0 });
  return "person";
}

/** Says how the category in the form differs from the wanted one, or returns null. */
async function categoryProblem(page: Page, wanted: string[]): Promise<string | null> {
  const shown = await categoryOf(page, wanted);
  if (shown.length === 0) return `Listly cannot read the category in the form. It should be "${wanted.join(" > ")}".`;
  if (shown.length === wanted.length && shown.every((name, level) => isSame(name, wanted[level]!))) return null;
  return `The form shows the category "${shown.join(" > ")}" instead of "${wanted.join(" > ")}".`;
}

/** The form shows the last level as a field of its own, mostly called "Art". Under another name it
 * is recognised only by holding the wanted value. */
async function categoryOf(page: Page, wanted: string[]): Promise<string[]> {
  const line = page.locator("#ad-category-path");
  if ((await line.count()) !== 1) return [];
  const names = (await line.innerText()).split(">").map(tidy).filter(Boolean);
  if (names.length === 0) return [];

  const attributes = (await attributesOf(page)).filter(({ value }) => value);
  const kind = attributes.find(({ name }) => /^art$/i.test(name));
  if (kind) return [...names, await shownIn(page, kind.field)];
  if (names.length === wanted.length - 1) {
    for (const { field } of attributes) {
      const shown = await shownIn(page, field);
      if (isSame(shown, wanted.at(-1)!)) return [...names, shown];
    }
  }
  return names;
}

/** What the person sees in the field, which is not the value that is sent. */
async function shownIn(page: Page, field: string): Promise<string> {
  const box = page.locator(`input[type="hidden"][name="attributeMap[${field}]"]`).locator("..");
  const typed = box.locator('input[role="combobox"]');
  if ((await typed.count()) > 0) return tidy(await typed.first().inputValue());
  const button = box.locator("button");
  return (await button.count()) > 0 ? tidy(await button.first().innerText()) : "";
}

/** Returns whether a complete category is chosen now. */
async function clickThrough(page: Page, names: string[]): Promise<boolean> {
  let parent = "";
  for (const [level, name] of names.entries()) {
    const matches = childrenOf(await categoryLinks(page), parent).filter((link) => isSame(link.name, name));
    const [match] = matches;
    const isLast = level === names.length - 1;
    if (!match || matches.length > 1 || match.isParent === isLast) return false;
    await jitter(400, 800);
    await page.locator(CATEGORY_LINKS).nth(match.index).click();
    parent = match.path;
    if (match.isParent) await page.locator(`${CATEGORY_LINKS}[href*="path=${parent}/"]`).first().waitFor();
  }
  return names.length > 0;
}

/** The input is in the page before the site listens to it, and files set that early are dropped.
 * So they are set again, but only when nothing at all has happened. */
async function addPhotos(page: Page, photos: string[]): Promise<void> {
  const input = page.locator('form input[type="file"]').first();
  const thumbnails = page.locator(THUMBNAIL);
  if ((await thumbnails.count()) > 0) throw new Error("The form already contained photos from an earlier try. Remove them on Kleinanzeigen first.");

  let uploading = false;
  page.on("request", (request) => {
    if (UPLOADS.includes(new URL(request.url()).pathname)) uploading = true;
  });
  for (let attempt = 1; ; attempt++) {
    await input.setInputFiles(photos);
    const appeared = await thumbnails.first().waitFor({ state: "attached", timeout: 3_000 }).then(() => true, () => false);
    if (appeared || uploading) break;
    if (attempt === 5) throw new Error("Kleinanzeigen did not take the photos");
    // Without this, choosing the same files again is not a change.
    await input.setInputFiles([]);
  }
  await page
    .waitForFunction(
      ({ selector, count }) =>
        [...document.querySelectorAll<HTMLImageElement>(selector)].filter((image) => image.complete && image.naturalWidth > 0)
          .length >= count,
      { selector: THUMBNAIL, count: photos.length },
      { timeout: 30_000 + 10_000 * photos.length },
    )
    .catch((error: Error) => {
      if (page.isClosed()) throw error;
      throw new Error("Kleinanzeigen did not show all photos");
    });
}

interface Attribute {
  /** Name of the hidden input, such as schuhe_herren.brand. */
  field: string;
  name: string;
  value: string;
  required: boolean;
}

async function attributesOf(page: Page): Promise<Attribute[]> {
  const found = await page.locator("form label[for]").evaluateAll((labels) =>
    labels.flatMap((label) => {
      const field = (label as HTMLLabelElement).htmlFor;
      const input = document.querySelector<HTMLInputElement>(`input[type="hidden"][name="attributeMap[${field}]"]`);
      return input ? [{ field, label: label.textContent ?? "", value: input.value }] : [];
    }),
  );
  return found.map(({ field, label, value }) => ({
    field,
    name: label.replace(/\(optional\)|\*|Erforderlich/g, "").trim(),
    value,
    // The site marks what is required, and most other fields carry no mark at all.
    required: /\*|Erforderlich/.test(label),
  }));
}

async function setAttributes(page: Page, draft: ListingDraft, notes: string[]): Promise<void> {
  const { color, size, material, condition } = draft;
  const brandIsRequired = (await attributesOf(page)).some(({ name, required }) => required && /^marke$/i.test(name));
  const brand = draft.brand?.trim() || (brandIsRequired ? "Sonstige" : null);
  const iPhone = iPhoneIn(draft.title);
  const storage = iPhone && /\b\d+ ?[GT]B\b/i.exec(`${draft.title} ${size ?? ""}`)?.[0];
  const battery = batteryIn(draft.description);
  const wanted: { label: RegExp; value: string | null; choose: (options: string[]) => string | undefined }[] = [
    { label: /^marke$/i, value: brand, choose: (options) => findSame(options, brand!) },
    { label: /^farbe$/i, value: color, choose: (options) => findColor(options, color!) },
    { label: /^(größe|kleidergröße|schuhgröße)$/i, value: size, choose: (options) => findSize(options, size!) },
    { label: /^material$/i, value: material, choose: (options) => findSame(options, material!) },
    {
      label: /^zustand$/i,
      value: condition && CONDITIONS[condition][0]!,
      choose: (options) => CONDITIONS[condition!].map((name) => findSame(options, name)).find(Boolean),
    },
    { label: /^modell$/i, value: iPhone, choose: (options) => findSame(options, iPhone!) },
    { label: /^speicher\b/i, value: storage ?? null, choose: (options) => findSame(options, storage!) },
    { label: /^betriebssystem$/i, value: iPhone && "iOS", choose: (options) => findSame(options, "iOS") },
    { label: /^akkuzustand$/i, value: battery === null ? null : `${battery}%`, choose: (options) => findBattery(options, battery!) },
  ];
  for (const { label, value, choose } of wanted) {
    if (!value?.trim()) continue;
    const attribute = (await attributesOf(page)).find(({ name }) => label.test(name));
    if (!attribute) continue;
    const { name, field } = attribute;
    const chosen = await setAttribute(page, field, value, choose).catch((error: Error) => {
      if (page.isClosed()) throw error;
      return null;
    });
    if (!chosen) notes.push(`${name}: "${value}" could not be set.`);
    else if (isSame(chosen, "Sonstige") && !isSame(value, "Sonstige")) {
      notes.push(`${name}: "${value}" is not on the list, so Sonstige was chosen.`);
    }
    await jitter(300, 700);
  }
}

/** Returns the option that is set now, or null. */
async function setAttribute(
  page: Page,
  field: string,
  value: string,
  choose: (options: string[]) => string | undefined,
): Promise<string | null> {
  const input = page.locator(`input[type="hidden"][name="attributeMap[${field}]"]`);
  const box = input.locator("..");
  const typed = box.locator('input[role="combobox"]');
  const chooseOrOther = (options: string[]) => choose(options) ?? findSame(options, "Sonstige");
  let chosen: string | null;

  if (await box.locator('button[aria-haspopup="dialog"]').count()) {
    chosen = await chooseInDialog(page, box.locator('button[aria-haspopup="dialog"]'), chooseOrOther);
  } else if (await typed.count()) {
    // The list shows only what matches the text, and "Levis" is written "Levi's" there.
    chosen = null;
    for (const text of [value, value.slice(0, 3)]) {
      await humanType(typed, text);
      chosen = await chooseOption(page, choose);
      if (chosen) break;
    }
    if (!chosen) {
      await humanType(typed, "Sonstige");
      chosen = await chooseOption(page, (options) => findSame(options, "Sonstige"));
    }
    if (!chosen) await typed.fill("");
  } else {
    await box.locator('button[role="combobox"]').click();
    chosen = await chooseOption(page, chooseOrOther);
  }
  if (!chosen) return null;
  const isSet = await page
    .waitForFunction((name) => !!document.querySelector<HTMLInputElement>(`input[name="${name}"]`)?.value, `attributeMap[${field}]`, {
      timeout: 3_000,
    })
    .then(() => true, () => false);
  return isSet ? chosen : null;
}

/** Clicks an entry of the list that is open now. Closes the list when none fits. */
async function chooseOption(page: Page, choose: (options: string[]) => string | undefined): Promise<string | null> {
  const options = page.getByRole("option").filter({ visible: true });
  await options.first().waitFor({ timeout: 3_000 }).catch(() => {});
  await jitter(200, 400);
  const texts = (await options.allInnerTexts()).map(tidy);
  const chosen = choose(texts);
  if (chosen === undefined) {
    await page.keyboard.press("Escape");
    return null;
  }
  await options.nth(texts.indexOf(chosen)).click();
  return chosen;
}

async function chooseInDialog(page: Page, trigger: Locator, choose: (options: string[]) => string | undefined): Promise<string | null> {
  await trigger.click();
  const dialog = page.getByRole("dialog").filter({ visible: true });
  const labels = dialog.locator("label");
  await labels.first().waitFor({ timeout: 3_000 });
  await jitter(200, 400);
  const texts = (await labels.allInnerTexts()).map(tidy);
  const chosen = choose(texts);
  if (chosen === undefined) {
    await dialog.getByRole("button", { name: "Abbrechen" }).click();
    return null;
  }
  await labels.nth(texts.indexOf(chosen)).click();
  await dialog.getByRole("button", { name: "Bestätigen" }).click();
  await dialog.waitFor({ state: "hidden" });
  return chosen;
}

async function setPrice(page: Page, { priceType, priceCents }: ListingDraft): Promise<void> {
  const wanted = PRICE_TYPES[priceType];
  if (!isSame(await priceTypeOf(page), wanted)) {
    await page.locator(PRICE_TYPE).click();
    await chooseOption(page, (options) => findSame(options, wanted));
    await jitter(300, 600);
  }
  if (priceType !== "zu_verschenken") {
    await page.locator(PRICE).fill(String(priceCents! / 100));
    await jitter(300, 600);
  }
}

function priceTypeOf(page: Page): Promise<string> {
  return page.locator(`${PRICE_TYPE}-selected-option`).innerText();
}

/** The description says it at the start of a sentence or after a comma, as the buyer reads it. */
function isPickupOnly({ description }: ListingDraft): boolean {
  return description.split(/[.!?\n]/).some((sentence) => asksForPickup(sentence) && !offersShipping(sentence));
}

function asksForPickup(sentence: string): boolean {
  return (
    /(?:^|[^\p{L}\p{N}\s])\s*(?:bitte |leider )?nur (?:an |für |zur )?(?:selbst)?abhol(?:ung|er)\b/iu.test(sentence) ||
    /(?:^|[^\p{L}\p{N}\s])\s*(?:leider )?kein versand(?: möglich)?\s*(?:$|[,;)]|(?:da|weil|wegen)\s)/iu.test(sentence) ||
    /(?:^|[^\p{L}\p{N}\s])\s*versand (?:(?:ist|leider) )*nicht möglich\s*(?:$|[,;)])/iu.test(sentence)
  );
}

/** "Oder Versand" and "Versand auch möglich", but not "kein Versand" or "Versand nicht möglich". */
function offersShipping(sentence: string): boolean {
  return (
    /\b(?:oder|und|auch) (?:(?!kein)\S+ ){0,2}versand/i.test(sentence) ||
    /(?<!kein )\bversand (?:(?!nicht)\S+ ){0,2}möglich/i.test(sentence)
  );
}

/** Not every category offers shipping. */
async function setShipping(page: Page, wanted: boolean): Promise<void> {
  const id = shippingId(wanted);
  const choice = page.locator(`#${id}`);
  if ((await choice.count()) === 0 || (await choice.isChecked())) return;
  await page.locator(`label[for="${id}"]`).click();
  await jitter(300, 600);
}

function shippingId(wanted: boolean): string {
  return `ad-shipping-enabled-${wanted ? "yes" : "no"}`;
}

/** "Direkt kaufen" is a checkbox or a pair of radio buttons, depending on the ad. The inputs are
 * invisible, only their labels can be clicked. */
async function setDirectBuy(page: Page, { directBuy: wanted, priceType }: ListingDraft, notes: string[]): Promise<void> {
  const state = await directBuyOf(page);
  // Not every category offers it, nor does an ad without shipping. The ad is wanted all the same.
  if (state === null && wanted && priceType !== "zu_verschenken") {
    notes.push("Direkt kaufen is not offered for this ad, so it was published without it.");
  }
  if (state === null || state === wanted) return;
  const isCheckbox = (await page.locator("#ad-buy-now-condensed").count()) > 0;
  await page.locator(`label[for="${isCheckbox ? "ad-buy-now-condensed" : `ad-buy-now-${wanted}`}"]`).click();
  await jitter(300, 600);
}

/** Null when the form does not offer it. Throws when it does, but in a way Listly does not know,
 * because it is switched on by default. */
async function directBuyOf(page: Page): Promise<boolean | null> {
  const checkbox = page.locator("#ad-buy-now-condensed");
  const radios = page.locator('#ad-buy-now input[type="radio"]');
  const hidden = page.locator(DIRECT_BUY_VALUE);
  const sent = (await hidden.count()) > 0 ? await hidden.first().inputValue() : null;

  let shown: boolean | null = null;
  if ((await checkbox.count()) > 0) shown = await checkbox.isChecked();
  else if ((await radios.count()) > 0) {
    if (await page.locator("#ad-buy-now-true").isChecked()) shown = true;
    else if (await page.locator("#ad-buy-now-false").isChecked()) shown = false;
  } else {
    const mentioned = await page.locator("form").getByText("Direkt kaufen").filter({ visible: true }).count();
    if (mentioned === 0 && sent !== "true") return null;
  }
  if (shown === null || (sent !== null && sent !== String(shown))) {
    throw new Error("Listly cannot tell whether Direkt kaufen is on or off, because the form has changed.");
  }
  return shown;
}

/** Reads everything back that must be right, because the site can change or cut what was typed. */
async function verify(page: Page, draft: ListingDraft): Promise<void> {
  const wrong: string[] = [];
  const check = (name: string, found: string, wanted: string) => {
    if (found !== wanted) wrong.push(`${name} is "${shorten(found)}" instead of "${shorten(wanted)}"`);
  };
  const lines = (text: string) => text.replace(/\r\n/g, "\n").trim();

  check("the title", (await page.locator(TITLE).inputValue()).trim(), draft.title);
  check("the description", lines(await page.locator(DESCRIPTION).inputValue()), lines(draft.description));
  check("the price type", tidy(await priceTypeOf(page)), PRICE_TYPES[draft.priceType]);
  if (draft.priceType !== "zu_verschenken") {
    check("the price", (await page.locator(PRICE).inputValue()).replace(/[.\s]/g, ""), String(draft.priceCents! / 100));
  }
  check("the number of photos", String(await page.locator(THUMBNAIL).count()), String(draft.photos.length));
  if (draft.postalCode && (await page.locator(POSTAL_CODE).inputValue()) !== draft.postalCode) {
    // Without the values, as errors are logged and saved in Notion.
    wrong.push("the postal code is not the one from the settings");
  }

  if (isPickupOnly(draft)) {
    const shipping = page.locator(`#${shippingId(true)}`);
    if ((await shipping.count()) > 0 && (await shipping.isChecked())) wrong.push("shipping is offered although it is pickup only");
  }

  const directBuy = await directBuyOf(page);
  if (directBuy !== null && directBuy !== draft.directBuy) {
    wrong.push(`Direkt kaufen could not be switched ${draft.directBuy ? "on" : "off"}`);
  }
  if ((await page.locator('input[name="articles"]:checked').count()) > 0) wrong.push("a paid option is selected");

  if (wrong.length > 0) throw new Error(`The form does not hold what it should: ${wrong.join("; ")}.`);
}

function tidy(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function shorten(text: string): string {
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
}

/** Without case, punctuation and accents, so that "levis" finds "Levi's". */
function plain(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function isSame(a: string, b: string): boolean {
  return plain(a) === plain(b);
}

function findSame(options: string[], value: string): string | undefined {
  return options.find((option) => tidy(option).toLowerCase() === tidy(value).toLowerCase()) ?? options.find((option) => isSame(option, value));
}

/** "Rot/Weiß" is mainly red, and "dunkelblau" is a blue. */
function findColor(options: string[], value: string): string | undefined {
  value = value.replace(/^(space )?gr[ae]y$/i, "Grau");
  const first = value.split(/[/,&+]| und /)[0]!;
  return findSame(options, value) ?? findSame(options, first) ?? options.find((option) => plain(option) && plain(first).endsWith(plain(option)));
}

function iPhoneIn(title: string): string | null {
  const [found] = /\biPhone (\d+[a-z]?|XS|XR|X|SE)( Pro Max| Pro| Plus| mini| Air| Max)?\b/i.exec(title) ?? [];
  return found ?? null;
}

/** What may stand between "Akku" and its percentage. Any other word can mean charging or something else. */
const BATTERY_WORDS =
  "[:=(–-]|kapazität|zustand|gesundheit|maximale?|max\\.?|eine|ist|hat|liegt|beträgt|steht|bei|mit|von|noch|aktuell|ca\\.?|etwa|rund|des|iphones?|geräts|handys";
/** What may follow it, so that "100% geladen" and "100% funktionsfähig" are not taken. */
const BATTERY_END = "$|[^\\p{L}\\p{N}\\s]|\\n|und |laut |(?:der |maximale[rn]? |max\\. )*(?:akku|batterie)?-?(?:kapazität|gesundheit)|maximal\\b";
const BATTERY = new RegExp(`(?:batterie|akku)[ns]?(?:\\s*(?:${BATTERY_WORDS}))*\\s*(\\d{1,3}) ?%(?=\\s*(?:${BATTERY_END}))`, "iu");

/** "Batterie hat 90% maximale Kapazität" is 90. */
function batteryIn(description: string): number | null {
  const [, percent] = BATTERY.exec(description) ?? [];
  return percent && Number(percent) <= 100 ? Number(percent) : null;
}

/** The options are ranges: "Neu (100%)", "Gut (85 – 94%)" and "Schwach (< 80%)". */
function findBattery(options: string[], percent: number): string | undefined {
  return options.find((option) => {
    const [, below, from, to] = /\((<)? ?(\d+)(?:\D+(\d+))?%\)/.exec(option) ?? [];
    if (!from) return false;
    return below ? percent < Number(from) : percent >= Number(from) && percent <= Number(to ?? from);
  });
}

/** "EUR 39" is size 39, "XS" and "34" are "XS (34)", and 37 is "< 40" where the list starts at 40. */
function findSize(options: string[], value: string): string | undefined {
  const simple = (text: string) =>
    tidy(text)
      .toLowerCase()
      .replace(/^(größe|gr)(?![a-zäöüß])[.:]?\s*/, "")
      .replace(/^eur?\s*(?=\d)/, "")
      .replace(",", ".");
  const size = simple(value);
  const number = /^\d+(\.\d+)?$/.test(size) ? Number(size) : null;
  return (
    options.find((option) => simple(option) === size) ??
    options.find((option) => /^(\S+) \((\d+)\)$/.exec(simple(option))?.slice(1).includes(size)) ??
    options.find((option) => {
      const [, sign, limit] = /^([<>]) ?(\d+(?:\.\d+)?)$/.exec(simple(option)) ?? [];
      return number !== null && limit && (sign === "<" ? number < Number(limit) : number > Number(limit));
    })
  );
}
