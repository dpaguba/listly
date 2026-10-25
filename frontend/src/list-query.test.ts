import { describe, expect, it } from "vitest";

import { listPath, readQuery, search, sorted, type ListQuery } from "./list-query";
import type { Product } from "./types";

const product = (title: string, price_cents: number | null = null, brand: string | null = null) =>
  ({ title, price_cents, brand }) as Product;
const titles = (products: Product[]) => products.map(({ title }) => title);

describe("the address of the list", () => {
  it.each<[string, ListQuery]>([
    ["/", { status: "", text: "", sort: "newest" }],
    ["/?status=sold", { status: "sold", text: "", sort: "newest" }],
    ["/?status=ready&q=nike+air&sort=dearest", { status: "ready", text: "nike air", sort: "dearest" }],
  ])("%s", (path, query) => {
    expect(listPath(query)).toBe(path);
    expect(readQuery(path.slice(1))).toEqual(query);
  });

  it("ignores what it does not know", () => {
    expect(readQuery("?status=lost&sort=toString")).toEqual({ status: "", text: "", sort: "newest" });
  });
});

describe("searching", () => {
  const products = [product("Kopfhörer Sony"), product("Air Jordan 1", null, "Nike"), product("Weiße Vase")];

  it.each([
    ["", ["Kopfhörer Sony", "Air Jordan 1", "Weiße Vase"]],
    ["KOPFHORER", ["Kopfhörer Sony"]],
    ["jordan nike", ["Air Jordan 1"]],
    ["weisse", ["Weiße Vase"]],
    ["nike sony", []],
  ])("for %j finds %j", (text, found) => {
    expect(titles(search(products, text))).toEqual(found);
  });
});

describe("sorting", () => {
  const products = [product("b", 200), product("c"), product("a", 100), product("Ä", 300)];

  it.each([
    ["newest", ["b", "c", "a", "Ä"]],
    ["oldest", ["Ä", "a", "c", "b"]],
    ["cheapest", ["a", "b", "Ä", "c"]],
    ["dearest", ["Ä", "b", "a", "c"]],
    ["title", ["a", "Ä", "b", "c"]],
  ] as const)("%s", (sort, order) => {
    expect(titles(sorted(products, sort))).toEqual(order);
    expect(titles(products)).toEqual(["b", "c", "a", "Ä"]);
  });

  it.each(["newest", "oldest", "cheapest", "dearest", "title"] as const)(
    "puts the sold and then the thrown away below the rest by %s",
    (sort) => {
      const products = (["discarded", "sold", "ready", "discarded", "published", "sold", "draft"] as const).map(
        (status, i) => ({ ...product(`${i}`, i * 100), status, sale: null }) as Product,
      );
      const order = sorted(products, sort).map(({ status }) => status);
      expect(order.slice(3)).toEqual(["sold", "sold", "discarded", "discarded"]);
    },
  );
});
