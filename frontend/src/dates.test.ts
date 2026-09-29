import { describe, expect, it } from "vitest";

import { addDays, addMonths, parseDay, weekday, writeDay } from "./dates";

describe("a typed day", () => {
  it.each([
    ["05.03.2026", "2026-03-05"],
    [" 5.3.2026 ", "2026-03-05"],
    ["05032026", "2026-03-05"],
    ["2026-03-05", "2026-03-05"],
    ["29.02.2024", "2024-02-29"],
    ["31.12.2026", "2026-12-31"],
    ["05.03.0025", "0025-03-05"],
    ["29.02.2026", null],
    ["31.04.2026", null],
    ["00.01.2026", null],
    ["01.13.2026", null],
    ["5.3.26", null],
    ["03/05/2026", null],
    ["2026-02-30", null],
    ["tomorrow", null],
    ["", null],
  ])("%j is %j", (text, day) => {
    expect(parseDay(text)).toBe(day);
  });

  it("is written back the same way", () => {
    expect(writeDay("2026-03-05")).toBe("05.03.2026");
  });
});

describe("counting days", () => {
  it("does not stumble over the change to summer time, a new year or a leap day", () => {
    expect(addDays("2026-03-28", 1)).toBe("2026-03-29");
    expect(addDays("2026-03-29", 1)).toBe("2026-03-30");
    expect(addDays("2026-10-25", 1)).toBe("2026-10-26");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2024-03-01", -1)).toBe("2024-02-29");
  });

  it("stays in the next month when that is shorter", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-03-31", -1)).toBe("2026-02-28");
    expect(addMonths("2026-12-05", 1)).toBe("2027-01-05");
    expect(addMonths("2024-02-29", -12)).toBe("2023-02-28");
  });

  it("starts the week on Monday", () => {
    expect(weekday("2026-12-21")).toBe(0);
    expect(weekday("2026-12-27")).toBe(6);
  });
});
