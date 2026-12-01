import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { Browser, Page } from "playwright";
import { pace } from "../src/browser/page-actions.js";
import { PageForm } from "../src/browser/page-form.js";
import { vinted } from "../src/browser/vinted.js";
import { launchChrome, makeDraft, openTab } from "./browser.js";

const HOME = "https://www.vinted.de";
const LEAF = "Sneaker & Sportschuhe";

vi.setConfig({ testTimeout: 30_000 });

let browser: Browser;
let page: Page;
let form: PageForm;
beforeAll(async () => {
  pace.scale = 0;
  browser = await launchChrome();
});
afterAll(() => browser.close());
beforeEach(async () => {
  page = await openTab(browser, { "/items/new": "vinted-form.html", "/items/7200000042-nike-air-jordan-1": "ka-confirmation.html" });
  form = new PageForm(page, vinted);
});
afterEach(() => page.context().close());

const fill = (changes = {}) => form.fill(makeDraft({ priceCents: 1250, ...changes }), vi.fn());

/** Vinted itself suggests a category from the photos and the title. */
const suggest = (category: string) =>
  page.addInitScript((name) => {
    if (!location.search) history.replaceState(null, "", `?category=${encodeURIComponent(name)}`);
  }, category);

it("fills in the text, the photos and the price with cents", async () => {
  await suggest(LEAF);
  expect(await fill()).toEqual({ notes: [], missing: [], category: null });
  expect(await page.locator("#title").inputValue()).toBe("Nike Air Jordan 1");
  expect(await page.locator("#description").inputValue()).toContain("Versand möglich.");
  expect(await page.locator("#price").inputValue()).toBe("12,50 €");
  expect(await page.locator("[data-testid^=image-wrapper-]").count()).toBe(2);
});

it("names what Listly cannot choose on Vinted", async () => {
  expect((await fill()).missing).toEqual([`Kategorie (${makeDraft().categoryPath.join(" > ")})`]);
});

it("leaves the category to the person when the product has none", async () => {
  await suggest(LEAF);
  expect((await fill({ categoryPath: [] })).missing).toEqual(["Kategorie"]);
});

it("does not take a suggested category that is another one", async () => {
  await suggest("Bücher");
  expect((await fill()).missing).toEqual([expect.stringMatching(/Kategorie/)]);
});

it("takes the page of the new item as the sign of success", async () => {
  await suggest(LEAF);
  await fill();
  await form.ready();
  await form.submit();
  expect(await form.outcome({ byPerson: false })).toEqual({
    kind: "published",
    url: `${HOME}/items/7200000042-nike-air-jordan-1`,
  });
});

it("returns the errors of the form", async () => {
  await fill();
  await form.submit();
  expect(await form.outcome({ byPerson: false })).toEqual({ kind: "rejected", errors: ["Wähle eine Unterkategorie"] });
});

it("does not take another page of Vinted for a success", async () => {
  await suggest(LEAF);
  await fill();
  await page.goto("about:blank");
  const outcome = form.outcome({ byPerson: false });
  await page.close();
  expect(await outcome).toEqual({ kind: "unknown" });
});

it("does not take the page of an item for a success when nothing was submitted", async () => {
  await suggest(LEAF);
  await fill();
  const outcome = form.outcome({ byPerson: true });
  await page.goto(`${HOME}/items/7200000042-nike-air-jordan-1`);
  await page.close();
  expect(await outcome).toEqual({ kind: "unknown" });
  expect(form.sent()).toEqual({ kind: "unknown" });
});

it("does not take the page of an item for a success after a refused submission", async () => {
  await suggest(LEAF);
  await page.route("**/api/v2/item_upload/items", (route) => route.fulfill({ status: 400, body: "" }));
  await fill();
  await form.submit();
  await page.waitForURL("**/items/7200000042*");
  await page.close();
  expect(await form.outcome({ byPerson: true })).toEqual({ kind: "unknown" });
});

it.each([
  ["/items/7200000042", "/items/7200000042"],
  ["/items/7200000042-nike-air-jordan-1/", "/items/7200000042-nike-air-jordan-1"],
  ["/items/7200000042/edit", null],
  ["/items/7200000042-nike/edit", null],
  ["/items/new", null],
])("reads the address %s", (pathname, link) => {
  const address = new URL(HOME + pathname);
  expect(vinted.confirmedBy(address, true)).toEqual(link && { url: HOME + link });
  expect(vinted.confirmedBy(address, false)).toBeNull();
});

it("asks to sign in when Vinted leads away from the form", async () => {
  await page.route(`${HOME}/items/new`, (route) =>
    // The browser follows a real redirect without asking the test.
    route.fulfill({ contentType: "text/html", body: "<script>location.href = '/member/signup/select_type'</script>" }),
  );
  await page.route("**/member/signup/**", (route) => route.fulfill({ contentType: "text/html", body: "Anmelden" }));
  await expect(fill()).rejects.toThrow("Sign in to Vinted in Settings first");
});

it("asks to sign in when Vinted leads on to Google", async () => {
  await page.route(`${HOME}/items/new`, (route) =>
    route.fulfill({ contentType: "text/html", body: "<script>location.href = 'https://accounts.google.com/v3/signin/identifier'</script>" }),
  );
  await page.route("https://accounts.google.com/**", (route) => route.fulfill({ contentType: "text/html", body: "Anmelden" }));
  await expect(fill()).rejects.toThrow("Sign in to Vinted in Settings first");
});
