import { describe, expect, it } from "vitest";

import { formatEuros, parsePrice } from "./money";

describe("a typed price", () => {
  it.each([
    ["12", 1200],
    ["12,50", 1250],
    ["12.50", 1250],
    [" 0 ", 0],
    ["0,1", 10],
    ["19,99", 1999],
    ["1250", 125000],
  ])("reads %j as %i cents", (text, cents) => {
    expect(parsePrice(text)).toBe(cents);
  });

  it.each(["", "1.250,00", "1,250.00", "1.250", "-5", "12,", ",50", "12 €", "zwölf", "1e3", "99999999999999999"])(
    "refuses %j",
    (text) => {
      expect(parsePrice(text)).toBeNull();
    },
  );
});

describe("an amount", () => {
  it.each([
    [1250, "12,50 €"],
    [0, "0,00 €"],
    [5, "0,05 €"],
    [125000, "1250,00 €"],
    // Only a hand edit in Notion can make one.
    [-50, "-0,50 €"],
  ])("shows %i cents as %s", (cents, text) => {
    expect(formatEuros(cents)).toBe(text);
  });
});
