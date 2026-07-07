import { afterEach, describe, expect, it, vi } from "vitest";
import type { RecordedSale } from "../src/model.js";
import { berlinDate, salesOf, summarize, yearsOf } from "../src/sales.js";
import { makeProduct } from "./memory-store.js";

const sold = (id: string, sale: Partial<RecordedSale> | null) =>
  makeProduct({
    id,
    status: "sold",
    price_cents: 99900,
    sale: sale && { price_cents: 1000, sold_at: "2026-03-05T12:00:00.000Z", platform: "vinted", sold_by: "Mia", ...sale },
  });

afterEach(() => vi.unstubAllEnvs());

describe("the calendar", () => {
  it.each(["UTC", "Pacific/Auckland", "America/Los_Angeles"])("is the one of Berlin on a computer in %s", (zone) => {
    vi.stubEnv("TZ", zone);
    // 23:30 on New Year's Eve in Berlin, and one hour later.
    expect(berlinDate("2025-12-31T22:30:00.000Z")).toBe("2025-12-31");
    expect(berlinDate("2025-12-31T23:30:00.000Z")).toBe("2026-01-01");
    // Summer time.
    expect(berlinDate("2026-06-30T22:30:00.000Z")).toBe("2026-07-01");
    // A date typed into Notion without a time.
    expect(berlinDate("2026-03-05")).toBe("2026-03-05");
  });

  it("keeps a sale at 23:30 on 31 December in that year", () => {
    const products = [sold("a", { sold_at: "2025-12-31T22:30:00.000Z" }), sold("b", { sold_at: "2025-12-31T23:30:00.000Z" })];
    expect(yearsOf(products)).toEqual([2026, 2025]);
    expect(summarize(products, 2025)).toEqual({
      months: [{ month: "2025-12", count: 1, total_cents: 1000 }],
      year_total_cents: 1000,
      year_count: 1,
    });
  });
});

describe("a date typed wrongly into Notion", () => {
  it.each(["0025-03-05T12:00:00.000Z", "1999-12-30", "+010000-01-01T00:00:00.000Z", "soon"])(
    "leaves the sale without one: %s",
    (sold_at) => {
      const products = [sold("a", { sold_at }), sold("b", {})];
      expect(salesOf(products).map(({ id, date }) => [id, date])).toEqual([
        ["b", "2026-03-05"],
        ["a", null],
      ]);
      expect(yearsOf(products)).toEqual([2026]);
      expect(summarize(products)).toMatchObject({ year_count: 1 });
    },
  );

  it("starts with the year 2000", () => {
    expect(yearsOf([sold("a", { sold_at: "1999-12-31T23:30:00.000Z" })])).toEqual([2000]);
  });
});

describe("totals", () => {
  it("add up what was really paid, not what was asked", () => {
    const products = [
      sold("a", { price_cents: 10 }),
      sold("b", { price_cents: 20 }),
      sold("c", { price_cents: 0, sold_at: "2026-11-01T12:00:00.000Z" }),
    ];
    expect(summarize(products, 2026)).toEqual({
      months: [
        { month: "2026-11", count: 1, total_cents: 0 },
        { month: "2026-03", count: 2, total_cents: 30 },
      ],
      year_total_cents: 30,
      year_count: 3,
    });
  });

  it("count a sale without a price, which adds nothing", () => {
    expect(summarize([sold("a", {}), sold("b", { price_cents: null })], 2026)).toMatchObject({
      year_total_cents: 1000,
      year_count: 2,
    });
  });

  it("leave out what has no date, and what is not sold", () => {
    const products = [
      sold("a", { sold_at: null }),
      sold("b", null),
      makeProduct({ id: "c", status: "ready" }),
      sold("d", { sold_at: "2024-01-01T12:00:00.000Z" }),
    ];
    expect(summarize(products, 2026)).toEqual({ months: [], year_total_cents: 0, year_count: 0 });
    expect(yearsOf(products)).toEqual([2024]);
    expect(salesOf(products).map((sale) => [sale.id, sale.date])).toEqual([
      ["d", "2024-01-01"],
      ["a", null],
      ["b", null],
    ]);
  });

  it("are for the newest year unless one is named", () => {
    const products = [sold("a", { sold_at: "2024-01-01T12:00:00.000Z" }), sold("b", {})];
    expect(summarize(products)).toMatchObject({ year_count: 1, months: [{ month: "2026-03" }] });
    expect(summarize([])).toEqual({ months: [], year_total_cents: 0, year_count: 0 });
  });

  it("list the newest sale first, with its photo", () => {
    const products = [sold("a", {}), sold("b", { sold_at: "2026-04-01T12:00:00.000Z", platform: null, sold_by: null })];
    expect(salesOf(products)[0]).toEqual({
      id: "b",
      title: "Nike Air Jordan 1",
      photo: { key: "k1", name: "1.jpg" },
      price_cents: 1000,
      date: "2026-04-01",
      platform: null,
      sold_by: null,
    });
  });
});
