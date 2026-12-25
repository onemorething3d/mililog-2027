import { describe, expect, it } from "vitest";
import {
  addDays,
  addMonthsClamped,
  addMonthsToYearMonth,
  daysInMonth,
  diffCalendarMonths,
  diffDays,
  firstOfMonthAfter,
  fromEpochDay,
  isValidISODate,
  parseISODate,
  toEpochDay,
  todayISO,
} from "../date";

describe("date utils", () => {
  it("validates ISO dates including leap years", () => {
    expect(isValidISODate("2026-01-15")).toBe(true);
    expect(isValidISODate("2028-02-29")).toBe(true);
    expect(isValidISODate("2027-02-29")).toBe(false);
    expect(isValidISODate("2026-13-01")).toBe(false);
    expect(isValidISODate("2026-1-1")).toBe(false);
    expect(isValidISODate("")).toBe(false);
    expect(() => parseISODate("2026-02-30")).toThrow(RangeError);
  });

  it("knows month lengths", () => {
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2028, 2)).toBe(29);
    expect(daysInMonth(2100, 2)).toBe(28);
    expect(daysInMonth(2000, 2)).toBe(29);
    expect(daysInMonth(2026, 4)).toBe(30);
  });

  it("round-trips epoch days", () => {
    expect(toEpochDay("1970-01-01")).toBe(0);
    expect(fromEpochDay(toEpochDay("2026-12-10"))).toBe("2026-12-10");
  });

  it("adds and diffs days across months and years", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
    expect(diffDays("2026-01-15", "2027-07-14")).toBe(545);
    expect(diffDays("2027-07-14", "2026-01-15")).toBe(-545);
  });

  it("adds months on year-month and clamps day", () => {
    expect(addMonthsToYearMonth(2026, 11, 2)).toEqual({ year: 2027, month: 1 });
    expect(addMonthsToYearMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
    expect(addMonthsToYearMonth(2026, 1, 18)).toEqual({ year: 2027, month: 7 });
    expect(firstOfMonthAfter("2026-01-15", 2)).toBe("2026-03-01");
    expect(firstOfMonthAfter("2026-12-31", 2)).toBe("2027-02-01");
    expect(addMonthsClamped("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonthsClamped("2027-12-31", 2)).toBe("2028-02-29");
  });

  it("counts calendar months between dates", () => {
    expect(diffCalendarMonths("2026-09-01", "2026-09-30")).toBe(0);
    expect(diffCalendarMonths("2026-09-01", "2026-10-01")).toBe(1);
    expect(diffCalendarMonths("2026-11-20", "2027-02-03")).toBe(3);
  });

  it("returns today in Korea time regardless of host time zone", () => {
    // 2026-12-09 16:00 UTC = 2026-12-10 01:00 KST
    expect(todayISO(new Date("2026-12-09T16:00:00Z"))).toBe("2026-12-10");
    expect(todayISO(new Date("2026-12-09T14:59:59Z"))).toBe("2026-12-09");
    expect(todayISO(new Date("2026-12-09T16:00:00Z"), "UTC")).toBe("2026-12-09");
  });
});
