import { describe, expect, it } from "vitest";
import { expandOccurrences } from "../recurrence";
import { buildRRule, defaultRepeat, describeRepeat, repeatFromRule } from "../repeat";

describe("일정 반복 설정 ↔ RRULE", () => {
  it("반복 안 함은 null", () => {
    expect(buildRRule(defaultRepeat("2026-12-15"), "2026-12-15")).toBeNull();
  });

  it("매주 화·목, 날짜까지 (한국 그날 끝까지 포함)", () => {
    const rule = buildRRule(
      { ...defaultRepeat("2026-12-15"), freq: "WEEKLY", weekdays: [4, 2], end: "until", until: "2027-01-07" },
      "2026-12-15",
    );
    expect(rule).toBe("FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20270107T145959Z");
    const back = repeatFromRule(rule, "2026-12-15");
    expect(back).toMatchObject({ freq: "WEEKLY", weekdays: [2, 4], end: "until", until: "2027-01-07" });
    expect(describeRepeat(back as Exclude<typeof back, "custom">)).toBe("매주 화·목 · 2027. 1. 7.까지");
  });

  it("2개월마다 5회", () => {
    const rule = buildRRule({ ...defaultRepeat("2026-12-15"), freq: "MONTHLY", interval: 2, end: "count", count: 5 }, "2026-12-15");
    expect(rule).toBe("FREQ=MONTHLY;INTERVAL=2;COUNT=5");
    expect(repeatFromRule(rule, "2026-12-15")).toMatchObject({ freq: "MONTHLY", interval: 2, end: "count", count: 5 });
  });

  it("폼으로 못 나타내는 가져온 규칙은 custom", () => {
    expect(repeatFromRule("FREQ=MONTHLY;BYDAY=2MO", "2026-12-14")).toBe("custom");
    expect(repeatFromRule("FREQ=YEARLY;BYMONTH=3;BYMONTHDAY=20", "2026-03-20")).toBe("custom");
    expect(repeatFromRule("FREQ=HOURLY", "2026-03-20")).toBe("custom");
  });

  it("만든 규칙이 실제로 그 날짜들로 펼쳐져요", () => {
    const rule = buildRRule(
      { ...defaultRepeat("2026-12-15"), freq: "WEEKLY", weekdays: [2], end: "until", until: "2026-12-29" },
      "2026-12-15",
    )!;
    const dates = expandOccurrences(
      { startAt: "2026-12-15T09:00:00+09:00", endAt: "2026-12-15T10:00:00+09:00", recurrenceRule: rule },
      "2026-12-01",
      "2027-01-31",
    ).map((o) => o.startAt.slice(0, 10));
    expect(dates).toEqual(["2026-12-15", "2026-12-22", "2026-12-29"]);
  });
});
