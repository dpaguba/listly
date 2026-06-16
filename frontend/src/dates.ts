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

/** "2026-03-05" as "5 Mar 2026". */
export function formatDay(date: string): string {
  return DAY.format(new Date(date));
}

/** "2026-03" as "March". */
export function monthName(month: string): string {
  return MONTH.format(new Date(`${month}-01`));
}
