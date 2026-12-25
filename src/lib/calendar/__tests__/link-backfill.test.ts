import { describe, expect, it } from "vitest";
import { EMPTY_RECORDS, applyChanges, type MililogRecords } from "@/lib/calendar/records";
import type { CalendarEvent, Duty } from "@/lib/domain/types";
import { applyLinkBackfill, defaultBackfillSince, planLinkBackfill } from "../link-backfill";

let n = 0;
const now = "2026-12-11T00:00:00.000Z";
const opts = { since: "2026-03-20", userId: "u", settings: null, today: "2026-12-11", now, newId: () => `id-${++n}` };

const ev = (over: Partial<CalendarEvent>): CalendarEvent => ({
  id: `ev-${++n}`,
  userId: "u",
  createdAt: now,
  updatedAt: now,
  title: "",
  description: null,
  location: null,
  allDay: true,
  startAt: "2026-04-01T00:00:00+09:00",
  endAt: "2026-04-02T00:00:00+09:00",
  recurrenceRule: null,
  category: "personal",
  linkedTable: null,
  linkedId: null,
  source: "ics_import",
  externalUid: null,
  externalUpdatedAt: null,
  exportToIcs: true,
  ...over,
});

const duty = (over: Partial<Duty>): Duty => ({
  id: `d-${++n}`,
  userId: "u",
  createdAt: now,
  updatedAt: now,
  kind: "duty",
  title: "불침번",
  startAt: "2026-05-01T22:00:00+09:00",
  endAt: "2026-05-02T00:00:00+09:00",
  minutes: null,
  location: null,
  memo: null,
  ...over,
});

describe("캘린더 ↔ 기록 연결 정리", () => {
  const records: MililogRecords = {
    ...EMPTY_RECORDS,
    calendarEvents: [
      ev({ id: "mess", title: "식기근무", startAt: "2026-04-01T06:00:00+09:00", endAt: "2026-04-01T08:00:00+09:00", allDay: false }),
      ev({ id: "leave", title: "정기외박", startAt: "2026-04-10T00:00:00+09:00", endAt: "2026-04-12T00:00:00+09:00" }),
      ev({ id: "dutycat", title: "아무거나", category: "duty" }),
      ev({ id: "exam", title: "체력측정", category: "exam" }),
      ev({ id: "old", title: "당직", startAt: "2026-03-19T00:00:00+09:00", endAt: "2026-03-20T00:00:00+09:00" }),
      ev({ id: "general", title: "면회" }),
      ev({ id: "rec", title: "식기", recurrenceRule: "FREQ=WEEKLY" }),
      ev({ id: "linked", title: "당직", category: "duty", linkedTable: "duties", linkedId: "d-linked" }),
      ev({ id: "orphan", title: "위병소", category: "duty", linkedTable: "duties", linkedId: "gone" }),
    ],
    duties: [duty({ id: "d-linked" }), duty({ id: "d-free", kind: "mess_duty", title: "점심 식기" }), duty({ id: "d-old", startAt: "2026-01-01T22:00:00+09:00" })],
  };

  it("기준일 이후의 연결 안 된 일정·기록만 골라요", () => {
    const plan = planLinkBackfill(records, "2026-03-20");
    const keys = plan.items.map((i) => i.key).sort();
    expect(keys).toEqual(["duties:d-free", "event:dutycat", "event:exam", "event:leave", "event:mess", "event:orphan"].sort());
    expect(plan.skippedRecurring).toBe(1);
    const mess = plan.items.find((i) => i.key === "event:mess");
    expect(mess).toMatchObject({ direction: "to_record", cls: "duty:mess_duty" });
    expect(plan.items.find((i) => i.key === "event:leave")).toMatchObject({ cls: "leave:overnight" });
    expect(plan.items.find((i) => i.key === "event:dutycat")).toMatchObject({ cls: "duty:duty" });
    expect(plan.items.find((i) => i.key === "event:exam")).toMatchObject({ cls: "exam:physical" });
  });

  it("적용하면 양쪽이 연결되고, 다시 계획하면 남는 게 없어요", () => {
    const plan = planLinkBackfill(records, "2026-03-20");
    const changes = applyLinkBackfill(records, plan.items, opts);
    const after = applyChanges(records, changes);
    const messEv = after.calendarEvents.find((e) => e.id === "mess")!;
    expect(messEv).toMatchObject({ category: "duty", linkedTable: "duties" });
    expect(after.duties.find((d) => d.id === messEv.linkedId)).toMatchObject({ kind: "mess_duty", title: "식기근무" });
    expect(after.calendarEvents.filter((e) => e.linkedId === "d-free")).toHaveLength(1);
    expect(planLinkBackfill(after, "2026-03-20").items).toEqual([]);
  });

  it("당직으로 잘못 들어간 식기 기록을 식기로 바로잡고 연결 일정도 고쳐요", () => {
    const base: MililogRecords = {
      ...EMPTY_RECORDS,
      calendarEvents: [ev({ id: "e-mess", title: "식기", category: "duty", linkedTable: "duties", linkedId: "d-mess" })],
      duties: [
        duty({ id: "d-mess", title: "식기" }),
        duty({ id: "d-memo", title: "당직", memo: "아침 식기 당번" }),
        duty({ id: "d-real", title: "불침번" }),
      ],
    };
    const plan = planLinkBackfill(base, "2026-03-20");
    const fixes = plan.items.filter((i) => i.direction === "fix_kind").map((i) => i.key).sort();
    expect(fixes).toEqual(["fix:d-memo", "fix:d-mess"]);
    const after = applyChanges(base, applyLinkBackfill(base, plan.items, opts));
    expect(after.duties.find((d) => d.id === "d-mess")?.kind).toBe("mess_duty");
    expect(after.duties.find((d) => d.id === "d-memo")?.kind).toBe("mess_duty");
    expect(after.duties.find((d) => d.id === "d-real")?.kind).toBe("duty");
    // 일정이 없던 기록은 바로잡으면서 일정을 한 번만 만들어요
    expect(after.calendarEvents.filter((e) => e.linkedId === "d-memo")).toHaveLength(1);
    expect(after.calendarEvents.filter((e) => e.linkedId === "d-mess")).toHaveLength(1);
    expect(planLinkBackfill(after, "2026-03-20").items).toEqual([]);
  });

  it("기본 기준일은 오늘 이전의 가장 가까운 3월 20일", () => {
    expect(defaultBackfillSince("2026-12-11")).toBe("2026-03-20");
    expect(defaultBackfillSince("2026-03-19")).toBe("2025-03-20");
  });
});
