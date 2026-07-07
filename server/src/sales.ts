// What was sold, when and for how much. Money is in whole cents. Days, months and years are
// the ones of Berlin, whatever the time zone of the computer.
import type { Photo, Product, RecordedSale } from "./model.js";

export interface SoldItem {
  id: string;
  title: string;
  photo: Pick<Photo, "key" | "name"> | null;
  price_cents: number | null;
  /** YYYY-MM-DD */
  date: string | null;
  platform: RecordedSale["platform"];
  sold_by: string | null;
}

export interface Summary {
  /** Only months with sales, newest first. */
  months: { month: string; count: number; total_cents: number }[];
  year_total_cents: number;
  year_count: number;
}

const BERLIN = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The calendar date of an instant as YYYY-MM-DD. */
export function berlinDate(instant: string | Date): string {
  return BERLIN.format(new Date(instant));
}

/** No sale is older. An earlier year is a typing mistake. */
export const FIRST_DAY = "2000-01-01";

/** The day of a stored sale. Null when there is none, or what a hand edit left there is no
 * usable date: such a sale must stay reachable, so that it can be corrected. */
export function saleDay(sold_at: string | null | undefined): string | null {
  if (!sold_at || Number.isNaN(Date.parse(sold_at))) return null;
  const day = berlinDate(sold_at);
  // Years outside 1000 to 9999 are not written with four digits.
  return /^\d{4}-/.test(day) && day >= FIRST_DAY ? day : null;
}

/** Newest first, those without a date last. */
export function salesOf(products: Product[]): SoldItem[] {
  return products
    .filter((product) => product.status === "sold")
    .map(({ id, title, photos: [photo], sale }) => ({
      id,
      title,
      photo: photo ? { key: photo.key, name: photo.name } : null,
      price_cents: sale?.price_cents ?? null,
      date: saleDay(sale?.sold_at),
      platform: sale?.platform ?? null,
      sold_by: sale?.sold_by ?? null,
    }))
    .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
}

/** The years with sales, newest first. */
export function yearsOf(products: Product[]): number[] {
  const years = salesOf(products).flatMap(({ date }) => (date ? [Number(date.slice(0, 4))] : []));
  return [...new Set(years)];
}

/** Without a year, the newest one with sales. A sale without a price counts but adds nothing. */
export function summarize(products: Product[], year = yearsOf(products)[0]): Summary {
  const summary: Summary = { months: [], year_total_cents: 0, year_count: 0 };
  for (const { date, price_cents } of salesOf(products)) {
    if (!date || Number(date.slice(0, 4)) !== year) continue;
    const month = date.slice(0, 7);
    let last = summary.months.at(-1);
    if (last?.month !== month) summary.months.push((last = { month, count: 0, total_cents: 0 }));
    last.count += 1;
    last.total_cents += price_cents ?? 0;
    summary.year_count += 1;
    summary.year_total_cents += price_cents ?? 0;
  }
  return summary;
}
