import { describe, expect, it } from "vitest";
import { expandOccurrences, parseRRule } from "../recurrence";

const starts = (xs: { startAt: string }[]) => xs.map((x) => x.startAt);

describe("parseRRule", () => {
  it("reads common parts", () => {
    expect(parseRRule("FREQ=MONTHLY;INTERVAL=2;BYDAY=-1FR;COUNT=5")).toMatchObject({
      freq: "MONTHLY",
      interval: 2,
      count: 5,
      byDay: [{ weekday: 5, ordinal: -1 }],
    });
    expect(parseRRule("FREQ=HOURLY")).toBeNull();
  });
});

describe("expandOccurrences", () => {
  it("returns a single non-recurring event only when it overlaps", () => {
    const ev = { startAt: "2026-05-12T00:00:00+09:00", endAt: "2026-05-15T00:00:00+09:00", recurrenceRule: null };
    expect(expandOccurrences(ev, "2026-05-14", "2026-05-31")).toHaveLength(1);
    expect(expandOccurrences(ev, "2026-05-15", "2026-05-31")).toHaveLength(0);
  });

  it("expands weekly BYDAY with COUNT and EXDATE", () => {
    const ev = {
      startAt: "2026-06-01T06:30:00+09:00",
      endAt: "2026-06-01T07:30:00+09:00",
      recurrenceRule: "FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4",
      exdates: ["2026-06-03T06:30:00+09:00"],
    };
    expect(starts(expandOccurrences(ev, "2026-06-01", "2026-06-30"))).toEqual([
      "2026-06-01T06:30:00+09:00",
      "2026-06-08T06:30:00+09:00",
      "2026-06-10T06:30:00+09:00",
    ]);
    expect(expandOccurrences(ev, "2026-06-01", "2026-06-30")[0].endAt).toBe("2026-06-01T07:30:00+09:00");
  });

  it("respects UNTIL (date-only is inclusive)", () => {
    const ev = { startAt: "2026-01-01T09:00:00+09:00", endAt: null, recurrenceRule: "FREQ=DAILY;UNTIL=20260103" };
    expect(expandOccurrences(ev, "2026-01-01", "2026-01-31")).toHaveLength(3);
    const utc = { ...ev, recurrenceRule: "FREQ=DAILY;UNTIL=20260102T000000Z" }; // = 01-02 09:00 KST
    expect(expandOccurrences(utc, "2026-01-01", "2026-01-31")).toHaveLength(2);
  });

  it("skips months without the day (monthly on the 31st)", () => {
    const ev = { startAt: "2026-01-31T00:00:00+09:00", endAt: "2026-02-01T00:00:00+09:00", recurrenceRule: "FREQ=MONTHLY;COUNT=3" };
    expect(starts(expandOccurrences(ev, "2026-01-01", "2026-12-31")).map((s) => s.slice(0, 10))).toEqual([
      "2026-01-31",
      "2026-03-31",
      "2026-05-31",
    ]);
  });

  it("handles monthly ordinal weekdays and negative month days", () => {
    const lastFri = { startAt: "2026-01-30T18:00:00+09:00", endAt: null, recurrenceRule: "FREQ=MONTHLY;BYDAY=-1FR" };
    expect(starts(expandOccurrences(lastFri, "2026-02-01", "2026-03-31")).map((s) => s.slice(0, 10))).toEqual([
      "2026-02-27",
      "2026-03-27",
    ]);
    const lastDay = { startAt: "2026-01-31T00:00:00+09:00", endAt: null, recurrenceRule: "FREQ=MONTHLY;BYMONTHDAY=-1" };
    expect(starts(expandOccurrences(lastDay, "2026-02-01", "2026-02-28"))[0].slice(0, 10)).toBe("2026-02-28");
  });

  it("expands yearly (birthdays) and only within range", () => {
    const ev = { startAt: "2000-03-15T00:00:00+09:00", endAt: "2000-03-16T00:00:00+09:00", recurrenceRule: "FREQ=YEARLY" };
    expect(starts(expandOccurrences(ev, "2026-03-01", "2026-03-31"))).toEqual(["2026-03-15T00:00:00+09:00"]);
  });

  it("includes multi-day occurrences that started before the range", () => {
    const ev = { startAt: "2026-01-30T00:00:00+09:00", endAt: "2026-02-02T00:00:00+09:00", recurrenceRule: "FREQ=MONTHLY;COUNT=2" };
    expect(starts(expandOccurrences(ev, "2026-02-01", "2026-02-28"))).toEqual(["2026-01-30T00:00:00+09:00"]);
  });
});
