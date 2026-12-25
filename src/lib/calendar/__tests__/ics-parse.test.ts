import { describe, expect, it } from "vitest";
import { isTimeTreeCalendar, parseContentLine, parseDuration, parseIcs, parseIcsDate, unfoldLines } from "../ics-parse";
import { TIMETREE_ICS } from "./fixtures";

describe("line handling", () => {
  it("unfolds continuation lines and strips BOM", () => {
    expect(unfoldLines("﻿A:b\r\n c\r\n\td\r\nE:f")).toEqual(["A:bcd", "E:f"]);
  });

  it("parses params with quoted colons", () => {
    expect(parseContentLine('DTSTART;TZID="Asia/Seoul":20260101T090000')).toEqual({
      name: "DTSTART",
      params: { TZID: "Asia/Seoul" },
      value: "20260101T090000",
    });
    expect(parseContentLine("NO-COLON")).toBeNull();
  });

  it("parses durations", () => {
    expect(parseDuration("PT1H30M")).toBe(90 * 60_000);
    expect(parseDuration("P1D")).toBe(86_400_000);
    expect(parseDuration("P1W")).toBe(7 * 86_400_000);
    expect(parseDuration("bogus")).toBeNull();
  });
});

describe("date values", () => {
  it("treats VALUE=DATE as KST midnight", () => {
    expect(parseIcsDate("20260512", { VALUE: "DATE" }, null)).toEqual({
      dateOnly: true,
      date: "2026-05-12",
      iso: "2026-05-12T00:00:00+09:00",
    });
  });

  it("converts UTC and other zones to KST", () => {
    expect(parseIcsDate("20260607T050000Z", {}, null)?.iso).toBe("2026-06-07T14:00:00+09:00");
    expect(parseIcsDate("20260607T090000", { TZID: "America/New_York" }, null)?.iso).toBe("2026-06-07T22:00:00+09:00");
    expect(parseIcsDate("20260107T090000", { TZID: "America/New_York" }, null)?.iso).toBe("2026-01-07T23:00:00+09:00");
    // Outlook 이름, 알 수 없는 시간대, 시간대 없는 시각 → 한국 시간
    expect(parseIcsDate("20260101T090000", { TZID: "Korea Standard Time" }, null)?.iso).toBe("2026-01-01T09:00:00+09:00");
    expect(parseIcsDate("20260101T090000", { TZID: "Mars/Olympus" }, null)?.iso).toBe("2026-01-01T09:00:00+09:00");
    expect(parseIcsDate("20260101T090000", {}, null)?.iso).toBe("2026-01-01T09:00:00+09:00");
  });

  it("uses X-WR-TIMEZONE for floating times", () => {
    expect(parseIcsDate("20260101T090000", {}, "UTC")?.iso).toBe("2026-01-01T18:00:00+09:00");
  });

  it("rejects invalid dates", () => {
    expect(parseIcsDate("20260230", {}, null)).toBeNull();
    expect(parseIcsDate("2026-01-01", {}, null)).toBeNull();
  });
});

describe("parseIcs (TimeTree export)", () => {
  const cal = parseIcs(TIMETREE_ICS);

  it("reads calendar metadata and detects TimeTree", () => {
    expect(cal.prodId).toContain("TimeTree");
    expect(cal.calendarName).toBe("우리 캘린더");
    expect(isTimeTreeCalendar(cal)).toBe(true);
  });

  it("skips cancelled events and ignores VALARM properties", () => {
    expect(cal.skippedCancelled).toBe(1);
    expect(cal.events.map((e) => e.uid)).toEqual(["tt-annual-1", "tt-duty-1", "tt-weekly-1", "tt-outing-1", "tt-exam-1"]);
    expect(cal.events[0].description).toBe("집, 가족 여행\n둘째 줄");
  });

  it("keeps all-day spans with exclusive end", () => {
    const ev = cal.events[0];
    expect(ev.allDay).toBe(true);
    expect(ev.startAt).toBe("2026-05-12T00:00:00+09:00");
    expect(ev.endAt).toBe("2026-05-15T00:00:00+09:00");
    expect(ev.lastModified).toBe("2026-05-02T12:15:00+09:00");
  });

  it("unfolds summaries and keeps TZID times", () => {
    const ev = cal.events[1];
    expect(ev.summary).toBe("불침번 근무 (2번초)");
    expect(ev.startAt).toBe("2026-05-20T22:00:00+09:00");
    expect(ev.endAt).toBe("2026-05-21T06:00:00+09:00");
    expect(ev.location).toBe("생활관");
  });

  it("computes end from DURATION and keeps RRULE/EXDATE", () => {
    const ev = cal.events.find((e) => e.uid === "tt-weekly-1")!;
    expect(ev.endAt).toBe("2026-06-01T07:30:00+09:00");
    expect(ev.recurrenceRule).toBe("FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4");
    expect(ev.exdates).toEqual(["2026-06-03T06:30:00+09:00"]);
  });

  it("defaults all-day without DTEND to one day", () => {
    const ev = cal.events.find((e) => e.uid === "tt-exam-1")!;
    expect(ev.endAt).toBe("2026-06-16T00:00:00+09:00");
  });

  it("splits RECURRENCE-ID overrides out of the master", () => {
    const text = [
      "BEGIN:VCALENDAR",
      "BEGIN:VEVENT",
      "UID:r1",
      "DTSTART;TZID=Asia/Seoul:20260105T090000",
      "RRULE:FREQ=DAILY;COUNT=3",
      "SUMMARY:점호",
      "END:VEVENT",
      "BEGIN:VEVENT",
      "UID:r1",
      "RECURRENCE-ID;TZID=Asia/Seoul:20260106T090000",
      "DTSTART;TZID=Asia/Seoul:20260106T100000",
      "SUMMARY:점호(늦춤)",
      "END:VEVENT",
      "END:VCALENDAR",
    ].join("\n");
    const { events } = parseIcs(text);
    expect(events).toHaveLength(2);
    expect(events[0].exdates).toEqual(["2026-01-06T09:00:00+09:00"]);
    expect(events[1].uid).toBe("r1#2026-01-06T09:00:00+09:00");
    expect(events[1].recurrenceRule).toBeNull();
  });

  it("warns on non-calendar input and events without DTSTART", () => {
    expect(parseIcs("hello").warnings[0]).toContain("iCalendar");
    const r = parseIcs("BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:x\nEND:VEVENT\nEND:VCALENDAR");
    expect(r.events).toHaveLength(0);
    expect(r.warnings).toHaveLength(1);
  });

  it("makes a stable fallback UID when missing", () => {
    const text = "BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART;VALUE=DATE:20260101\nSUMMARY:신정\nEND:VEVENT\nEND:VCALENDAR";
    expect(parseIcs(text).events[0].uid).toBe(parseIcs(text).events[0].uid);
    expect(parseIcs(text).events[0].uid).toMatch(/^generated-/);
  });
});
