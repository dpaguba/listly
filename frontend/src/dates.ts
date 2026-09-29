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

/** "2026-03-05" as "05.03.2026", the way it is typed. */
export function writeDay(date: string): string {
  return date.split("-").toReversed().join(".");
}

/** The day somebody typed, as YYYY-MM-DD. Takes 05.03.2026, 5.3.2026, 05032026 and a pasted 2026-03-05.
 * Null for anything else, and for a day the calendar does not have. */
export function parseDay(text: string): string | null {
  const typed = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$|^(\d{2})(\d{2})(\d{4})$/.exec(text.trim());
  const pasted = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
  const [year, month, day] = pasted
    ? pasted.slice(1)
    : typed
      ? [typed[3] ?? typed[6], typed[2] ?? typed[5], typed[1] ?? typed[4]]
      : [];
  if (!year || !month || !day) return null;
  const date = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  const instant = new Date(date);
  // 31 February would become a day in March.
  return !Number.isNaN(instant.getTime()) && dayOf(instant) === date ? date : null;
}

// Days as YYYY-MM-DD are counted in UTC, where every day has 24 hours.
const dayOf = (instant: Date) => instant.toISOString().slice(0, 10);

export function addDays(date: string, days: number): string {
  const instant = new Date(date);
  instant.setUTCDate(instant.getUTCDate() + days);
  return dayOf(instant);
}

/** The same day of another month, or the last one there when that month is shorter. */
export function addMonths(date: string, months: number): string {
  const first = new Date(`${date.slice(0, 7)}-01`);
  first.setUTCMonth(first.getUTCMonth() + months);
  const last = new Date(first);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  first.setUTCDate(Math.min(Number(date.slice(8)), last.getUTCDate()));
  return dayOf(first);
}

/** 0 for Monday to 6 for Sunday. */
export function weekday(date: string): number {
  return (new Date(date).getUTCDay() + 6) % 7;
}
