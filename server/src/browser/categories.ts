// Reads the category trees of the platforms into data/categories. It only looks at the site.
import { randomUUID } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Page } from "playwright";
import { z } from "zod";
import type { ListingPlatform } from "../model.js";
import { CATEGORY_LINKS, categoryLinks, childrenOf, openKleinanzeigen } from "./kleinanzeigen.js";
import { jitter } from "./page-actions.js";

/** The prompt reads this shape. */
interface CategoryNode {
  name: string;
  id?: number;
  /** All names from the top level down, joined with " > ". */
  path: string;
  children?: CategoryNode[];
}

/** Replaces the saved tree once the new one is complete. Returns the number of categories. */
export async function refreshCategories(page: Page, platform: ListingPlatform, dir: string): Promise<number> {
  const roots = platform === "kleinanzeigen" ? await readKleinanzeigen(page) : await readVinted(page);
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, `${platform}.json`);
  const partial = `${file}.${randomUUID()}.part`;
  await writeFile(partial, JSON.stringify({ platform, scrapedAt: new Date().toISOString(), roots }, null, 2));
  await rename(partial, file);
  return count(roots);
}

function count(nodes: CategoryNode[]): number {
  return nodes.reduce((sum, { children = [] }) => sum + 1 + count(children), 0);
}

async function readKleinanzeigen(page: Page): Promise<CategoryNode[]> {
  await openKleinanzeigen(page);
  if ((await page.locator(CATEGORY_LINKS).count()) === 0) {
    throw new Error("Kleinanzeigen opened the form instead of the categories. Try again.");
  }
  return readColumn(page, "", []);
}

/** Opens each entry of a column in turn. The columns before it stay on the page. */
async function readColumn(page: Page, parent: string, trail: string[]): Promise<CategoryNode[]> {
  const nodes: CategoryNode[] = [];
  for (const { path: ids, name, isParent } of childrenOf(await categoryLinks(page), parent)) {
    const names = [...trail, name];
    const node: CategoryNode = { name, path: names.join(" > ") };
    if (isParent) {
      const link = (await categoryLinks(page)).find((each) => each.path === ids)!;
      await jitter(150, 350);
      await page.locator(CATEGORY_LINKS).nth(link.index).click();
      await page.locator(`${CATEGORY_LINKS}[href*="path=${ids}/"]`).first().waitFor();
      node.children = await readColumn(page, ids, names);
    }
    nodes.push(node);
  }
  return nodes;
}

interface Catalog {
  id: number;
  title: string;
  catalogs?: Catalog[] | null;
}

const CatalogSchema: z.ZodType<Catalog> = z.lazy(() =>
  z.object({ id: z.number(), title: z.string(), catalogs: z.array(CatalogSchema).nullish() }),
);
const CatalogsSchema = z.object({ catalogs: z.array(CatalogSchema).nonempty() });

/** The page itself asks, so that the request carries the session. */
async function readVinted(page: Page): Promise<CategoryNode[]> {
  await page.goto("https://www.vinted.de/", { waitUntil: "domcontentloaded" });
  const { status, body } = await page.evaluate(async () => {
    const response = await fetch("/api/v2/catalogs", {
      headers: { accept: "application/json", "x-requested-with": "XMLHttpRequest" },
      credentials: "include",
    });
    return { status: response.status, body: (await response.json().catch(() => null)) as unknown };
  });
  if (status === 401 || status === 403) throw new Error("Sign in to Vinted in Settings first");
  const parsed = CatalogsSchema.safeParse(body);
  if (!parsed.success) throw new Error(`Vinted sent an unexpected answer instead of its categories (status ${status})`);
  return parsed.data.catalogs.map((catalog) => toNode(catalog, []));
}

function toNode({ id, title, catalogs }: Catalog, trail: string[]): CategoryNode {
  const names = [...trail, title];
  const node: CategoryNode = { name: title, id, path: names.join(" > ") };
  if (catalogs && catalogs.length > 0) node.children = catalogs.map((child) => toNode(child, names));
  return node;
}
