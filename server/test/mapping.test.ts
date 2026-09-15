import type { PageObjectResponse } from "@notionhq/client";
import { describe, expect, it } from "vitest";
import { fromPage, toProperties } from "../src/notion/mapping.js";
import { databaseProperties } from "../src/notion/schema.js";
import { FakeNotion } from "./fake-notion.js";

const title = (text: string) => ({ Title: { title: [{ text: { content: text } }] } });

function row(properties: object): PageObjectResponse {
  return new FakeNotion().addRow(properties as Record<string, unknown>) as PageObjectResponse;
}

describe("a full product", () => {
  const fields = {
    title: "Nike Air Max, 42",
    status: "published",
    price_cents: 1999,
    condition: "sehr_gut",
    brand: "Nike",
    category: "Sneaker",
    color: "Weiß, Rot",
    size: "42",
    material: "Leder",
    notes: "Kleiner Kratzer 👟",
  } as const;
  const ka = {
    title: "Nike Air Max",
    description: "Zeile 1\n\nZeile 2",
    category_path: "Mode & Beauty > Herrenschuhe",
    price_type: "vb",
    status: "check",
    external_url: "https://www.kleinanzeigen.de/s-anzeige/1",
    error: "Tab closed",
    posted_at: "2026-12-20T09:30:00.000Z",
  } as const;
  const vinted = {
    title: "Air Max",
    description: "Kurz",
    category_path: "Men > Shoes",
    price_type: "festpreis",
    status: "sold",
    external_url: "https://www.vinted.de/items/2",
    error: null,
    posted_at: "2026-12-21T09:30:00.000Z",
  } as const;
  const sale = { price_cents: 1750, sold_at: "2026-12-22T22:30:00.000Z", platform: "vinted", sold_by: "Ben" } as const;
  const claim = { by: "Ben", since: "2026-12-22T08:00:00.000Z", platform: "vinted" } as const;

  it("survives toProperties and fromPage", () => {
    const product = fromPage(
      row(
        toProperties({
          fields,
          listings: { kleinanzeigen: ka, vinted },
          sale,
          claim,
          listlyId: "11111111-2222-4333-8444-555555555555",
          createdAt: "2026-08-01T12:00:00.000Z",
        }),
      ),
    );
    expect(product).toMatchObject({
      ...fields,
      currency: "EUR",
      listly_id: "11111111-2222-4333-8444-555555555555",
      created_at: "2026-08-01T12:00:00.000Z",
      sold_at: sale.sold_at,
      photos: [],
    });
    expect(product.sale).toEqual(sale);
    expect(product.claim).toEqual(claim);
    expect(product.listings).toEqual([
      expect.objectContaining({ platform: "kleinanzeigen", product_id: product.id, ...ka }),
      expect.objectContaining({ platform: "vinted", product_id: product.id, ...vinted }),
    ]);
  });
});

describe("long text", () => {
  const chunks = (description: string) => {
    const property = toProperties({ listings: { vinted: { description } } })["Vinted Description"];
    return (property as { rich_text: { text: { content: string } }[] }).rich_text.map((item) => item.text.content);
  };

  it("keeps a 4500-character description whole in chunks of at most 2000", () => {
    const description = "Schöner Schuh. ".repeat(300);
    expect(description).toHaveLength(4500);
    expect(Math.max(...chunks(description).map((chunk) => chunk.length))).toBeLessThanOrEqual(2000);
    const product = fromPage(row(toProperties({ listings: { vinted: { description } } })));
    expect(product.listings[1]!.description).toBe(description);
  });

  it("does not cut an emoji in half", () => {
    const parts = chunks("a".repeat(1999) + "👟" + "b".repeat(10));
    expect(parts.some((part) => /\p{Surrogate}/u.test(part))).toBe(false);
    expect(parts.join("")).toBe("a".repeat(1999) + "👟" + "b".repeat(10));
  });
});

describe("rows filled in by hand", () => {
  it("loads a row with only a title as a draft with two pending listings", () => {
    const product = fromPage(row(title("Lamp")));
    expect(product).toMatchObject({
      title: "Lamp",
      status: "draft",
      price_cents: null,
      condition: null,
      listly_id: null,
      created_at: "2026-12-01T10:00:00.000Z",
      sold_at: null,
      sale: null,
      claim: null,
      photos: [],
    });
    expect(product.listings.map((l) => [l.platform, l.status, l.price_type])).toEqual([
      ["kleinanzeigen", "pending", null],
      ["vinted", "pending", null],
    ]);
  });

  it("falls back to neutral values for unknown select options", () => {
    const select = (name: string) => ({ select: { name } });
    const product = fromPage(
      row({
        Status: select("on hold"),
        Condition: select("like new"),
        "KA Price type": select("auction"),
        "Sale price": { number: 5 },
        "Sale platform": select("ebay"),
      }),
    );
    expect(product).toMatchObject({ title: "", status: "draft", condition: null });
    expect(product.listings[0]!.price_type).toBeNull();
    expect(product.sale).toEqual({ price_cents: 500, sold_at: null, platform: null, sold_by: null });
  });

  it("treats an unknown listing status as possibly online", () => {
    const product = fromPage(row({ "KA Status": { select: { name: "Online!" } } }));
    expect(product.listings.map((l) => l.status)).toEqual(["check", "pending"]);
  });

  it.each([
    ["a name", { "Publishing by": { rich_text: [{ text: { content: "Ben" } }] } }, { by: "Ben" }],
    ["a date", { "Publishing since": { date: { start: "2026-12-24" } } }, { since: "2026-12-24" }],
    ["a platform", { "Publishing on": { select: { name: "vinted" } } }, { platform: "vinted" }],
    ["an unknown platform", { "Publishing on": { select: { name: "ebay" } } }, {}],
  ])("keeps a claim that has only %s", (_, properties, known) => {
    expect(fromPage(row(properties)).claim).toEqual({ by: null, since: null, platform: null, ...known });
  });

  it("reports a sale when only the date is known", () => {
    const product = fromPage(row({ "Sale date": { date: { start: "2026-08-03" } } }));
    expect(product.sale).toEqual({ price_cents: null, sold_at: "2026-08-03", platform: null, sold_by: null });
    expect(product.sold_at).toBe("2026-08-03");
  });

  it("gets times back cut to the minute, as Notion stores them", () => {
    const product = fromPage(row(toProperties({ createdAt: "2026-08-01T12:34:56.789Z" })));
    expect(product.created_at).toBe("2026-08-01T12:34:00.000Z");
  });

  it.each([
    ["only the platform", { "Sale platform": { select: { name: "vinted" } } }, { platform: "vinted" }],
    ["only the seller", { "Sold by": { rich_text: [{ text: { content: "Ben" } }] } }, { sold_by: "Ben" }],
  ])("reports a sale when %s is known", (_, properties, known) => {
    const empty = { price_cents: null, sold_at: null, platform: null, sold_by: null };
    expect(fromPage(row(properties)).sale).toEqual({ ...empty, ...known });
  });

  it("rounds a euro price to whole cents", () => {
    expect(fromPage(row({ Price: { number: 19.99 } })).price_cents).toBe(1999);
    expect(fromPage(row({ Price: { number: 1.005 } })).price_cents).toBe(100);
  });

  it("loads photos with odd names and keeps the key when the signature changes", async () => {
    const notion = new FakeNotion();
    const { id } = notion.addRow();
    notion.addPhotoByHand(id, "../Foto (1).PNG");
    const read = async () => fromPage((await notion.api.pages.retrieve({ page_id: id })) as PageObjectResponse).photos[0]!;
    const first = await read();
    const second = await read();
    expect(first.name).toBe("../Foto (1).PNG");
    expect(first.key).toMatch(/^[0-9a-f]{64}$/);
    expect(second.url).not.toBe(first.url);
    expect(second.key).toBe(first.key);
  });

  it("tells apart external links that differ only in their query", () => {
    const files = [1, 2].map((id) => ({ name: "x", type: "external", external: { url: `https://img.test/image?id=${id}` } }));
    const [first, second] = fromPage(row({ ...title("x"), Photos: { files } })).photos;
    expect(first!.key).not.toBe(second!.key);
  });

  it("loads a photo added as an external link", () => {
    const files = [{ name: "x", type: "external", external: { url: "https://img.test/x.jpg" } }];
    expect(fromPage(row({ Photos: { files } })).photos).toEqual([
      expect.objectContaining({ name: "x", url: "https://img.test/x.jpg" }),
    ]);
  });
});

describe("a changed database", () => {
  const columns = Object.keys(databaseProperties());

  it.each(columns)("refuses to read a row when the column %s was renamed", (name) => {
    const page = row(title("Lamp"));
    page.properties[`${name} (old)`] = page.properties[name]!;
    delete page.properties[name];
    expect(() => fromPage(page)).toThrow(`"${name}" is missing`);
  });

  it.each(columns)("refuses to read a row when the column %s has another type", (name) => {
    const page = row(title("Lamp"));
    page.properties[name] = { id: "x", type: "checkbox", checkbox: false };
    expect(() => fromPage(page)).toThrow(`"${name}" has the type checkbox`);
  });
});

describe("clearing values", () => {
  it("turns null and empty text into empty properties", () => {
    const filled = { brand: "Nike", price_cents: 100, condition: "gut", notes: "x" } as const;
    const cleared = { brand: "", price_cents: null, condition: null, notes: null } as const;
    const product = fromPage(row({ ...toProperties({ fields: filled }), ...toProperties({ fields: cleared }) }));
    expect(product).toMatchObject({ brand: null, price_cents: null, condition: null, notes: null });
  });

  it("keeps a price of zero", () => {
    expect(fromPage(row(toProperties({ fields: { price_cents: 0 } }))).price_cents).toBe(0);
  });
});
