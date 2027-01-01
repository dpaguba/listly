import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { Browser, Page } from "playwright";
import { refreshCategories } from "../src/browser/categories.js";
import { pace } from "../src/browser/page-actions.js";
import { buildPrompt } from "../src/prompt.js";
import { launchChrome, openTab } from "./browser.js";
import { makeProduct } from "./memory-store.js";

vi.setConfig({ testTimeout: 30_000 });

let browser: Browser;
let page: Page;
let dir: string;
beforeAll(async () => {
  pace.scale = 0;
  browser = await launchChrome();
});
afterAll(() => browser.close());
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "listly-categories-"));
  page = await openTab(browser, { "/p-anzeige-aufgeben.html": "ka-category.html" });
});
afterEach(async () => {
  await page.context().close();
  await rm(dir, { recursive: true });
});
const saved = async (name: string) => JSON.parse(await readFile(path.join(dir, `${name}.json`), "utf8"));

/** Vinted answers its page and the list of its categories. */
async function vintedAnswers(status: number, body: unknown) {
  await page.route("https://www.vinted.de/**", (route) =>
    new URL(route.request().url()).pathname === "/api/v2/catalogs"
      ? route.fulfill({ status, json: body })
      : route.fulfill({ contentType: "text/html", body: "Vinted" }),
  );
}

it("walks through every level of Kleinanzeigen", async () => {
  expect(await refreshCategories(page, "kleinanzeigen", dir)).toBe(10);
  const { platform, scrapedAt, roots } = await saved("kleinanzeigen");
  expect(platform).toBe("kleinanzeigen");
  expect(Date.parse(scrapedAt)).not.toBeNaN();
  expect(roots.map((root: { name: string }) => root.name)).toEqual(["Elektronik", "Mode & Beauty"]);
  expect(roots[1].children[1]).toEqual({
    name: "Herrenschuhe",
    path: "Mode & Beauty > Herrenschuhe",
    children: [
      { name: "Sandalen", path: "Mode & Beauty > Herrenschuhe > Sandalen" },
      { name: "Sneaker & Sportschuhe", path: "Mode & Beauty > Herrenschuhe > Sneaker & Sportschuhe" },
    ],
  });
  expect(await buildPrompt(makeProduct(), dir, { private_seller: true })).toContain("Sandalen");
});

it("reads the categories of Vinted", async () => {
  await vintedAnswers(200, { catalogs: [{ id: 5, title: "Herren", catalogs: [{ id: 1231, title: "Schuhe", catalogs: [] }] }] });
  expect(await refreshCategories(page, "vinted", dir)).toBe(2);
  expect((await saved("vinted")).roots).toEqual([
    { name: "Herren", id: 5, path: "Herren", children: [{ name: "Schuhe", id: 1231, path: "Herren > Schuhe" }] },
  ]);
});

it.each([
  [401, {}, /Sign in to Vinted/],
  [200, { something: "else" }, /unexpected/],
  [200, { catalogs: [] }, /unexpected/],
])("keeps the old file when Vinted answers with %s %j", async (status, body, reason) => {
  await writeFile(path.join(dir, "vinted.json"), '"old"');
  await vintedAnswers(status, body);
  await expect(refreshCategories(page, "vinted", dir)).rejects.toThrow(reason);
  expect(await saved("vinted")).toBe("old");
});
