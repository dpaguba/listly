import { expect, it } from "vitest";

import { currentPrice } from "./money";

const SALE = { price_cents: 12000, sold_at: null, platform: null, sold_by: null };

it.each([
  ["the asked price while it is for sale", { status: "published", sale: null, price_cents: 13500 }, 13500],
  ["the price of the sale once it is sold", { status: "sold", sale: SALE, price_cents: 13500 }, 12000],
  ["a sale for nothing as nothing", { status: "sold", sale: { ...SALE, price_cents: 0 }, price_cents: 13500 }, 0],
  ["the asked price when the sale has none", { status: "sold", sale: { ...SALE, price_cents: null }, price_cents: 13500 }, 13500],
] as const)("shows %s", (_name, product, expected) => {
  expect(currentPrice(product)).toBe(expected);
});
