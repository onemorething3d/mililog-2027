import { describe, expect, it } from "vitest";
import { createServiceSettings } from "@/lib/military";
import { buildAgenda, monthGrid } from "../agenda";
import { classifyText } from "../classify";
import { parseIcs } from "../ics-parse";
import { planImport } from "../import";
import { EMPTY_RECORDS, applyChanges } from "../records";
import { TIMETREE_ICS } from "./fixtures";

describe("monthGrid", () => {
  it("starts on Sunday and ends on Saturday", () => {
    const g = monthGrid(2026, 2); // 2026-02-01 is Sunday, 02-28 Saturday
    expect(g[0]).toBe("2026-02-01");
    expect(g.at(-1)).toBe("2026-02-28");
    expect(g).toHaveLength(28);
    const may = monthGrid(2026, 5); // 05-01 Friday
    expect(may[0]).toBe("2026-04-26");
    expect(may.length % 7).toBe(0);
  });

  it("starts on Monday and ends on Sunday when weekStartsOn is 1", () => {
    const feb = monthGrid(2026, 2, 1); // 02-01 Sunday → previous Monday 01-26
    expect(feb[0]).toBe("2026-01-26");
    expect(feb.at(-1)).toBe("2026-03-01");
    expect(feb).toHaveLength(35);
    const jun = monthGrid(2026, 6, 1); // 06-01 Monday, 06-30 Tuesday
    expect(jun[0]).toBe("2026-06-01");
    expect(jun.at(-1)).toBe("2026-07-05");
    for (let i = 0; i < jun.length; i += 7) expect(new Date(`${jun[i]}T00:00:00Z`).getUTCDay()).toBe(1);
  });
});

describe("buildAgenda", () => {
  const cal = parseIcs(TIMETREE_ICS);
  let n = 0;
  const { changes } = planImport(
    EMPTY_RECORDS,
    cal.events.map((event) => ({ event, cls: classifyText(event.summary).value })),
    {
      source: "timetree",
      userId: "local",
      settings: null,
      today: "2026-06-01",
      now: "2026-06-01T00:00:00Z",
      newId: () => `id-${++n}`,
    },
  );
  const records = applyChanges(EMPTY_RECORDS, changes);
  const agenda = buildAgenda(createServiceSettings("2026-01-15"), records, "2026-05-01", "2026-06-30");

  it("spreads multi-day all-day events over each day", () => {
    for (const d of ["2026-05-12", "2026-05-13", "2026-05-14"]) {
      expect(agenda.get(d)?.map((i) => i.title)).toContain("1차 정기휴가(연가)");
    }
    expect(agenda.get("2026-05-15")).toBeUndefined();
  });

  it("shows overnight timed events on both days with partial times", () => {
    expect(agenda.get("2026-05-20")?.[0].timeLabel).toBe("22:00–");
    expect(agenda.get("2026-05-21")?.[0].timeLabel).toBe("–06:00");
  });

  it("hides personal events (only military schedules stay)", () => {
    expect([...agenda.values()].some((items) => items.some((i) => i.title === "개인 정비"))).toBe(false);
  });

  it("expands recurrences and includes computed milestones (read-only)", () => {
    // 반복 펼치기는 군대 일정(전투휴무로 바꾼 같은 반복 일정)으로 확인해요
    const asRest = { ...records, calendarEvents: records.calendarEvents.map((e) => (e.title === "개인 정비" ? { ...e, category: "rest" as const } : e)) };
    const restAgenda = buildAgenda(createServiceSettings("2026-01-15"), asRest, "2026-05-01", "2026-06-30");
    const weekly = [...restAgenda.entries()].filter(([, items]) => items.some((i) => i.title === "개인 정비")).map(([d]) => d);
    expect(weekly.sort()).toEqual(["2026-06-01", "2026-06-08", "2026-06-10"]);
    const none = buildAgenda(createServiceSettings("2026-02-02"), EMPTY_RECORDS, "2026-05-01", "2026-05-31");
    expect(none.get("2026-05-01")?.[0]).toMatchObject({ title: "일병 진급", eventId: null, category: "promotion" });
  });

  it("links items back to stored events", () => {
    const item = agenda.get("2026-06-15")!.find((i) => i.title.startsWith("사격"))!;
    expect(item.eventId).toBe(records.calendarEvents.find((e) => e.externalUid === "tt-exam-1")!.id);
  });
});
