// Sales count in the calendar of Berlin, whatever the time zone of this computer.

const BERLIN = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Berlin",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const DAY = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });
const MONTH = new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" });

/** The calendar date of an instant as YYYY-MM-DD. */
export function berlinDate(instant: string | Date): string {
  return BERLIN.format(new Date(instant));
}

/** No sale is older. An earlier year is a typing mistake. */
export const FIRST_DAY = "2000-01-01";

/** The day of a stored sale. Null when there is none, or what a hand edit in Notion left there
 * is no usable date. The same rule as on the server. */
export function saleDay(sold_at: string | null | undefined): string | null {
  if (!sold_at || Number.isNaN(Date.parse(sold_at))) return null;
  const day = berlinDate(sold_at);
  // Years outside 1000 to 9999 are not written with four digits.
  return /^\d{4}-/.test(day) && day >= FIRST_DAY ? day : null;
}

/** "2026-03-05" as "5 Mar 2026". */
export function formatDay(date: string): string {
  return DAY.format(new Date(date));
}

/** "2026-03" as "March". */
export function monthName(month: string): string {
  return MONTH.format(new Date(`${month}-01`));
}
