import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Product } from "../src/model.js";
import { buildPrompt, draftChanges, parseDraft } from "../src/prompt.js";

const FIXTURES = path.join(import.meta.dirname, "fixtures");
const fixture = (name: string) => readFile(path.join(FIXTURES, name), "utf8");

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "listly-categories-"));
});
afterEach(() => rm(dir, { recursive: true }));

const product = (photoCount: number, notes: string | null = null): Pick<Product, "photos" | "notes"> => ({
  notes,
  photos: Array.from({ length: photoCount }, (_, i) => ({ key: `${i}`, name: `${i}.jpg`, url: "" })),
});

const PRIVATE = { private_seller: true };

const addTree = (platform: string) => copyFile(path.join(FIXTURES, `${platform}.json`), path.join(dir, `${platform}.json`));

describe("buildPrompt", () => {
  it("matches the fixture without category trees", async () => {
    expect(await buildPrompt(product(4), dir, PRIVATE)).toBe(await fixture("prompt-no-trees.txt"));
  });

  it("matches the fixture for one photo", async () => {
    expect(await buildPrompt(product(1), dir, PRIVATE)).toBe(await fixture("prompt-no-trees-one-photo.txt"));
  });

  it("matches the fixture with category trees and notes", async () => {
    await addTree("kleinanzeigen");
    await addTree("vinted");
    const prompt = await buildPrompt(product(3, "Größe L, kleiner Fleck am Ärmel"), dir, PRIVATE);
    expect(prompt).toBe(await fixture("prompt-with-trees.txt"));
  });

  it("treats blank notes as no notes", async () => {
    expect(await buildPrompt(product(4, "  \n "), dir, PRIVATE)).toBe(await fixture("prompt-no-trees.txt"));
  });

  it("says nothing of a private sale for a business, and is the same otherwise", async () => {
    const prompt = await buildPrompt(product(4), dir, { private_seller: false });
    expect(prompt).not.toMatch(/privatverkauf|privater|garantie/i);
    expect(prompt).toContain('Pflichtsatz am Ende (eigene Zeile): "Versand möglich, Käufer zahlt."\n');
    const same = (text: string) => text.split("\n").filter((line) => !/^Du bist|Pflichts/.test(line));
    expect(same(prompt)).toEqual(same(await fixture("prompt-no-trees.txt")));
  });

  it("shows only the tree that exists", async () => {
    await addTree("kleinanzeigen");
    const prompt = await buildPrompt(product(2), dir, PRIVATE);
    expect(prompt).toContain("KLEINANZEIGEN-KATEGORIEN");
    expect(prompt).not.toContain("VINTED-KATEGORIEN");
    expect(prompt).toContain('"vinted_category_path": "null wenn keine Kategorien geladen"');
  });

  it.each(["{ not json", '{"roots": "none"}'])("ignores a damaged tree file: %s", async (content) => {
    await writeFile(path.join(dir, "vinted.json"), content);
    expect(await buildPrompt(product(4), dir, PRIVATE)).toBe(await fixture("prompt-no-trees.txt"));
  });
});

const answer = {
  title: "Levis 501 Jeans W32 L32 dunkelblau",
  category_hint: "Herren Kleidung > Jeans",
  kleinanzeigen_category_path: "Mode & Beauty > Herrenbekleidung > Jeans",
  vinted_category_path: "Herren > Jeans",
  brand: "Levis",
  size: "W32 L32",
  color: "dunkelblau",
  material: "Baumwolle",
  condition: "sehr_gut",
  price_suggestion_eur: 45,
  price_type: "festpreis",
  description: "Zwei Jahre getragen, keine Löcher, Saum unbeschädigt.",
};
const withField = (changes: object) => JSON.stringify({ ...answer, ...changes });

describe("parseDraft", () => {
  it("reads a complete answer", () => {
    expect(parseDraft(JSON.stringify(answer))).toEqual(answer);
  });

  it.each([
    ["```json\n", "\n```"],
    ["```JSON\n", "\n```\n"],
    ["```\n", "\n```"],
    ["\n ", " \n"],
  ])("removes %j and %j around the answer", (before, after) => {
    expect(parseDraft(before + JSON.stringify(answer) + after)).toEqual(answer);
  });

  it("refuses text around the JSON", () => {
    expect(() => parseDraft(`Hier ist das JSON:\n${JSON.stringify(answer)}`)).toThrow(
      "Could not read that as JSON. Copy Claude's whole answer, with nothing around it.",
    );
  });

  it.each(["[1, 2]", "null", '"text"'])("refuses %s, which is not an object", (raw) => {
    expect(() => parseDraft(raw)).toThrow("Expected a JSON object with the listing fields.");
  });

  it.each([
    [{ title: "ab" }, "title: at least 3 characters"],
    [{ title: "a".repeat(81) }, "title: at most 80 characters"],
    [{ title: undefined }, "title: required"],
    [{ title: 5 }, "title: expected a string"],
    [{ description: "a".repeat(19) }, "description: at least 20 characters"],
    [{ brand: ["Levis"] }, "brand: expected a string or null"],
    [{ condition: "wie neu" }, "condition: one of neu, neuwertig, sehr_gut, gut, in_ordnung, defekt"],
    [{ condition: 1 }, "condition: expected a string"],
    [{ price_suggestion_eur: "45 Euro" }, "price_suggestion_eur: expected a number"],
    [{ price_suggestion_eur: -5 }, "price_suggestion_eur: expected a price of 0 or more"],
    [{ price_suggestion_eur: 1e300 }, "price_suggestion_eur: too large"],
    [{ price_type: "verhandelbar" }, "price_type: one of vb, festpreis, zu_verschenken"],
    [{ price_type: 1 }, "price_type: expected a string"],
  ])("names the problem in %j", (changes, issue) => {
    expect(() => parseDraft(withField(changes))).toThrow(
      `That JSON does not match the expected shape:\n• ${issue}`,
    );
  });

  it("takes a price type of null as vb", () => {
    expect(parseDraft(withField({ price_type: null })).price_type).toBe("vb");
  });

  it("names every problem at once", () => {
    expect(() => parseDraft(withField({ title: "ab", description: "kurz", condition: "wie neu" }))).toThrow(
      /• title: .*\n• .*\n• /,
    );
  });

  it("counts characters, so an emoji is one", () => {
    expect(parseDraft(withField({ title: "👕".repeat(80) })).title).toBe("👕".repeat(80));
    expect(() => parseDraft(withField({ title: "👕👕" }))).toThrow("at least 3 characters");
  });

  it("accepts missing and null optional fields and defaults the price type", () => {
    const { title, description } = answer;
    const empty = {
      category_hint: null,
      kleinanzeigen_category_path: null,
      vinted_category_path: null,
      brand: null,
      size: null,
      color: null,
      material: null,
      condition: null,
      price_suggestion_eur: null,
    };
    const expected = { title, description, ...empty, price_type: "vb" };
    expect(parseDraft(JSON.stringify({ title, description }))).toEqual(expected);
    expect(parseDraft(JSON.stringify({ title, description, ...empty }))).toEqual(expected);
  });
});

describe("draftChanges", () => {
  it("fills the product and both listings", () => {
    expect(draftChanges(parseDraft(JSON.stringify(answer)))).toEqual({
      fields: {
        title: answer.title,
        brand: "Levis",
        size: "W32 L32",
        color: "dunkelblau",
        material: "Baumwolle",
        condition: "sehr_gut",
        category: "Herren Kleidung > Jeans",
        price_cents: 4500,
      },
      listings: {
        kleinanzeigen: {
          title: answer.title,
          description: answer.description,
          category_path: "Mode & Beauty > Herrenbekleidung > Jeans",
          price_type: "festpreis",
        },
        // Vinted has no price type.
        vinted: { title: answer.title, description: answer.description, category_path: "Herren > Jeans" },
      },
    });
  });

  it.each([
    [19.99, 1999],
    [45.5, 4550],
    [null, null],
  ])("turns %s euros into %s cents", (euros, cents) => {
    expect(draftChanges(parseDraft(withField({ price_suggestion_eur: euros }))).fields.price_cents).toBe(cents);
  });
});
