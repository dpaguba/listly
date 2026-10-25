import type { Product } from "./types";

/** Whole cents from "12", "12,50" or "12.50". Null for anything else, "1.250,00" included. */
export function parsePrice(text: string): number | null {
  const parts = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(text.trim());
  if (!parts) return null;
  const cents = Number(parts[1]) * 100 + Number((parts[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) ? cents : null;
}

/** 1250 as "12,50". */
export function formatAmount(cents: number): string {
  const size = Math.abs(cents);
  return `${cents < 0 ? "-" : ""}${Math.floor(size / 100)},${String(size % 100).padStart(2, "0")}`;
}

export function formatEuros(cents: number): string {
  return `${formatAmount(cents)} €`;
}

/** What a sold product brought in, and what is asked for any other. */
export function currentPrice({ status, sale, price_cents }: Pick<Product, "status" | "sale" | "price_cents">): number | null {
  return (status === "sold" ? sale?.price_cents : null) ?? price_cents;
}
