import { describe, expect, it } from "vitest";
import { createServiceSettings } from "@/lib/military";
import type { CalendarEvent, Duty, Leave, PromotionExam } from "@/lib/domain/types";
import { buildIcs, collectFeedEvents, escapeText, foldLine } from "../ics-build";
import { parseIcs } from "../ics-parse";
import { EMPTY_RECORDS } from "../records";

const base = { userId: "u", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-02T00:00:00Z" };

const event = (over: Partial<CalendarEvent>): CalendarEvent => ({
  ...base,
  id: "e1",
  title: "면회",
  description: null,
  location: null,
  allDay: false,
  startAt: "2026-04-04T13:00:00+09:00",
  endAt: "2026-04-04T16:00:00+09:00",
  recurrenceRule: null,
  category: "personal",
  linkedTable: null,
  linkedId: null,
  source: "mililog",
  externalUid: null,
  externalUpdatedAt: null,
  exportToIcs: true,
  ...over,
});

const leave: Leave = {
  ...base,
  id: "l1",
  type: "reward",
  status: "approved",
  direction: "used",
  days: 2,
  hours: null,
  startDate: "2026-04-10",
  endDate: "2026-04-11",
  meritConversionId: null,
  reason: null,
  memo: null,
};
const duty: Duty = {
  ...base,
  id: "d1",
  kind: "overtime",
  title: "",
  startAt: "2026-04-05T18:00:00+09:00",
  endAt: "2026-04-05T20:00:00+09:00",
  minutes: 120,
  location: null,
  memo: null,
};
const exam: PromotionExam = {
  ...base,
  id: "x1",
  subject: "physical",
  targetRank: "corporal",
  takenOn: "2026-04-20",
  grade: "first",
  passed: true,
  score: null,
  memo: null,
};

describe("text helpers", () => {
  it("escapes special characters", () => {
    expect(escapeText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
  });

  it("folds at 75 bytes without splitting Korean characters", () => {
    const line = `SUMMARY:${"가".repeat(40)}`;
    const folded = foldLine(line);
    const parts = folded.split("\r\n ");
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => new TextEncoder().encode(p).length <= 75)).toBe(true);
    expect(parts.join("")).toBe(line);
  });
});

describe("collectFeedEvents", () => {
  const settings = createServiceSettings("2026-01-15", { earlyPromotion: { corporal: 1 } });

  it("adds service milestones from settings", () => {
    const evs = collectFeedEvents({ settings, records: EMPTY_RECORDS });
    expect(evs.map((e) => e.title)).toEqual(["입대", "일병 진급", "상병 진급", "병장 진급", "전역"]);
    expect(evs.find((e) => e.title === "상병 진급")).toMatchObject({
      startAt: "2026-09-01T00:00:00+09:00",
      description: "조기진급 1개월",
      uid: "promotion-corporal@mililog",
    });
    expect(evs.at(-1)!.startAt).toBe("2027-07-14T00:00:00+09:00");
  });

  it("includes unlinked domain records, skips linked/cancelled/non-exported ones", () => {
    const records = {
      calendarEvents: [
        event({}),
        event({ id: "e2", title: "숨김", exportToIcs: false }),
        event({ id: "e3", title: "연결된 출타", linkedTable: "leaves", linkedId: "l2", category: "leave" }),
      ],
      leaves: [leave, { ...leave, id: "l2" }, { ...leave, id: "l3", status: "cancelled" as const }],
      meritPoints: [],
      duties: [duty],
      promotionExams: [exam],
    };
    const titles = collectFeedEvents({ settings: null, records }).map((e) => e.title);
    expect(titles).toEqual(["면회", "연결된 출타", "초과근무", "포상휴가", "체력 진급시험 (1급)"]);
  });

  it("filters by category", () => {
    const evs = collectFeedEvents({ settings, records: { ...EMPTY_RECORDS, duties: [duty] }, includeCategories: ["duty"] });
    expect(evs).toHaveLength(1);
  });
});

describe("buildIcs", () => {
  const settings = createServiceSettings("2026-01-15");
  const records = {
    ...EMPTY_RECORDS,
    calendarEvents: [
      event({ description: "엄마, 아빠\n점심", location: "면회실" }),
      event({
        id: "e9",
        title: "주간 점호",
        recurrenceRule: "FREQ=WEEKLY;COUNT=3",
        exdates: ["2026-04-11T13:00:00+09:00"],
      }),
    ],
    leaves: [leave],
  };
  const text = buildIcs(collectFeedEvents({ settings, records }), { now: "2026-04-01T00:00:00Z" });

  it("produces a valid calendar with CRLF and Seoul timezone", () => {
    expect(text.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(text.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(text).toContain("X-WR-TIMEZONE:Asia/Seoul");
    expect(text).toContain("DTSTART;TZID=Asia/Seoul:20260404T130000");
    expect(text).toContain("DTSTART;VALUE=DATE:20260410\r\nDTEND;VALUE=DATE:20260412");
    expect(text).toContain("DTSTAMP:20260401T000000Z");
    expect(text).toContain("RRULE:FREQ=WEEKLY;COUNT=3");
    expect(text).toContain("EXDATE;TZID=Asia/Seoul:20260411T130000");
    expect(text).toContain("DESCRIPTION:엄마\\, 아빠\\n점심");
  });

  it("round-trips through the parser", () => {
    const parsed = parseIcs(text);
    expect(parsed.events).toHaveLength(5 + 3);
    const visit = parsed.events.find((e) => e.uid === "e1@mililog")!;
    expect(visit).toMatchObject({
      summary: "면회",
      description: "엄마, 아빠\n점심",
      location: "면회실",
      startAt: "2026-04-04T13:00:00+09:00",
      endAt: "2026-04-04T16:00:00+09:00",
      allDay: false,
    });
    const discharge = parsed.events.find((e) => e.uid === "discharge@mililog")!;
    expect(discharge).toMatchObject({ allDay: true, startAt: "2027-07-14T00:00:00+09:00", endAt: "2027-07-15T00:00:00+09:00" });
    expect(parsed.events.find((e) => e.uid === "e9@mililog")!.exdates).toEqual(["2026-04-11T13:00:00+09:00"]);
  });
});

describe("matchesEtag", () => {
  it("같은 값·약한 비교·여러 값·*를 맞다고 봐요", async () => {
    const { matchesEtag } = await import("../feed");
    expect(matchesEtag('"abc"', '"abc"')).toBe(true);
    expect(matchesEtag('W/"abc"', '"abc"')).toBe(true);
    expect(matchesEtag('"x", "abc"', '"abc"')).toBe(true);
    expect(matchesEtag("*", '"abc"')).toBe(true);
    expect(matchesEtag('"abd"', '"abc"')).toBe(false);
    expect(matchesEtag(null, '"abc"')).toBe(false);
  });
});
