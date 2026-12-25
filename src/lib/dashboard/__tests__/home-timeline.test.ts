import { describe, expect, it } from "vitest";
import { EMPTY_RECORDS, type MililogRecords } from "@/lib/calendar/records";
import type { CalendarEvent, Duty, Leave } from "@/lib/domain/types";
import { TIER_NODE_PX, assignLabelSlots, buildHomeTimeline, mergeOutingRuns, milestoneShort, outingRuns, eventLod, layoutLabels, lodAlpha, lodNodeAlpha, lodRamp, packRows, relativeLabel, upcomingEvents } from "../home-timeline";

const row = { userId: "local", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-01T00:00:00.000Z" };
const leave = (over: Partial<Leave>): Leave => ({
  ...row,
  id: "l1",
  type: "annual",
  status: "approved",
  direction: "used",
  days: 3,
  hours: null,
  startDate: "2026-12-20",
  endDate: "2026-12-22",
  meritConversionId: null,
  reason: null,
  memo: null,
  ...over,
});
const duty = (over: Partial<Duty>): Duty => ({
  ...row,
  id: "d1",
  kind: "duty",
  title: "불침번",
  startAt: "2026-12-14T13:00:00.000Z",
  endAt: "2026-12-14T15:00:00.000Z",
  minutes: null,
  location: null,
  memo: null,
  ...over,
});
const calEvent = (over: Partial<CalendarEvent>): CalendarEvent => ({
  ...row,
  id: "e1",
  title: "",
  description: null,
  location: null,
  allDay: true,
  startAt: "2026-12-25T00:00:00+09:00",
  endAt: "2026-12-26T00:00:00+09:00",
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

describe("홈 타임라인", () => {
  it("휴가·외출·출장·근무·일정을 레인별로 모으고 계획·취소·범위 밖은 빼요", () => {
    const records: MililogRecords = {
      ...EMPTY_RECORDS,
      leaves: [
        leave({}),
        leave({ id: "l2", type: "outing", days: null, hours: 4, startDate: "2026-12-13", endDate: "2026-12-13" }),
        leave({ id: "l3", status: "cancelled" }),
        leave({ id: "l4", status: "planned", startDate: null, endDate: null, boardMonth: "2027-01" }),
        leave({ id: "l5", startDate: "2028-01-01", endDate: "2028-01-02" }),
      ],
      duties: [duty({}), duty({ id: "d2", kind: "business_trip", title: "", startAt: "2026-12-16T00:00:00.000Z", endAt: "2026-12-17T09:00:00.000Z" })],
      calendarEvents: [
        calEvent({ id: "e1", title: "면회", startAt: "2026-12-25T00:00:00+09:00", endAt: "2026-12-26T00:00:00+09:00", category: "personal" }),
        calEvent({ id: "e2", title: "전투휴무", startAt: "2026-12-26T00:00:00+09:00", endAt: "2026-12-27T00:00:00+09:00", category: "rest" }),
        calEvent({ id: "e3", title: "미출근", startAt: "2026-12-28T00:00:00+09:00", endAt: "2026-12-29T00:00:00+09:00", category: "personal" }),
        calEvent({ id: "e4", title: "친구 생일", startAt: "2026-12-29T00:00:00+09:00", endAt: "2026-12-30T00:00:00+09:00", category: "other" }),
      ],
    };
    const data = buildHomeTimeline(records, [], "2026-12-12");
    expect(data.events.map((e) => [e.lane, e.title, e.start, e.end])).toEqual([
      ["outing", expect.any(String), "2026-12-13", "2026-12-13"],
      ["duty", "불침번", "2026-12-14", "2026-12-14"],
      ["trip", "출장", "2026-12-16", "2026-12-17"],
      ["leave", "연가휴가", "2026-12-20", "2026-12-22"],
      // 개인 일정(면회·친구 생일)은 빼고 군대 쉬는 날(전투휴무·미출근)만 남아요
      ["event", "전투휴무", "2026-12-26", "2026-12-26"],
      ["event", "미출근", "2026-12-28", "2026-12-28"],
    ]);
    expect(data.events[1].time).toBe("22:00");
    expect(data.lanes).toEqual(["leave", "outing", "trip", "duty", "event"]);
  });

  it("빈 기록이면 휴가·근무 레인만 두고 이정표는 범위 안만 보여요", () => {
    const data = buildHomeTimeline(EMPTY_RECORDS, [
      { kind: "promotion", label: "상병", date: "2027-02-01", daysFromToday: 51, status: "upcoming" },
      { kind: "enlistment", label: "입대", date: "2025-01-01", daysFromToday: -700, status: "past" },
    ], "2026-12-12");
    expect(data.lanes).toEqual(["leave", "duty"]);
    expect(data.milestones.map((m) => m.label)).toEqual(["상병"]);
  });

  it("겹치는 막대는 줄을 나눠요", () => {
    const a = { id: "a", lane: "duty" as const, title: "a", start: "2026-12-01", end: "2026-12-03", href: "/duty" };
    const b = { ...a, id: "b", start: "2026-12-02", end: "2026-12-02" };
    const c = { ...a, id: "c", start: "2026-12-04", end: "2026-12-04" };
    const { row: r, rows } = packRows([a, b, c]);
    expect(rows).toBe(2);
    expect([r.get("a"), r.get("b"), r.get("c")]).toEqual([0, 1, 0]);
  });

  it("상대 날짜와 가까운 일정", () => {
    const e = { id: "x", lane: "leave" as const, title: "x", start: "2026-12-15", end: "2026-12-16", href: "/leave" };
    expect(relativeLabel(e, "2026-12-12")).toBe("D-3");
    expect(relativeLabel(e, "2026-12-16")).toBe("진행 중");
    expect(relativeLabel(e, "2026-12-20")).toBe("4일 전");
    expect(upcomingEvents([e], "2026-12-17")).toEqual([]);
  });
});

describe("한 줄 타임라인 이름표 자리", () => {
  it("겹치면 위·아래로 번갈아 놓고, 자리가 없으면 -1", () => {
    const m = layoutLabels(
      [
        { id: "a", x: 0, width: 100 },
        { id: "b", x: 50, width: 100 },
        { id: "c", x: 60, width: 100 },
        { id: "d", x: 70, width: 100 },
        { id: "e", x: 80, width: 100 },
        { id: "f", x: 120, width: 40 },
      ],
      4,
    );
    expect([m.get("a"), m.get("b"), m.get("c"), m.get("d"), m.get("e"), m.get("f")]).toEqual([0, 1, 2, 3, -1, 0]);
  });
});

describe("고정 이름표 자리 (확대해도 안 바뀌어요)", () => {
  const items = [
    { id: "l1", lane: "leave" as const, cd: 10, width: 90 },
    { id: "l2", lane: "leave" as const, cd: 14, width: 90 },
    { id: "d1", lane: "duty" as const, cd: 11, width: 70 },
    { id: "d2", lane: "duty" as const, cd: 12, width: 70 },
    { id: "d3", lane: "duty" as const, cd: 12.5, width: 70 },
    { id: "o1", lane: "outing" as const, cd: 40, width: 80 },
  ];

  it("한 번 정한 자리는 순서·호출과 상관없이 같아요", () => {
    const a = assignLabelSlots(items);
    const b = assignLabelSlots([...items].reverse());
    expect([...a.entries()].sort()).toEqual([...b.entries()].sort());
  });

  it("어느 하루 너비에서든 보이는 이름표끼리 같은 자리에서 겹치지 않아요", () => {
    const m = assignLabelSlots(items);
    for (let px = 1; px <= 64; px *= 1.09) {
      const shown = items.filter((it) => {
        const s = m.get(it.id)!;
        return s.slot >= 0 && lodRamp(px, s.labelPx) > 0;
      });
      for (const a of shown)
        for (const b of shown) {
          if (a.id >= b.id || m.get(a.id)!.slot !== m.get(b.id)!.slot) continue;
          const [l, r] = a.cd <= b.cd ? [a, b] : [b, a];
          expect(l.cd * px - 5 + l.width).toBeLessThanOrEqual(r.cd * px - 5 + 0.001);
        }
    }
  });

  it("문턱에서 자리가 없으면 더 키운 뒤에 이름표를 보여요", () => {
    const m = assignLabelSlots(items);
    expect(m.get("l1")).toEqual({ slot: 0, labelPx: 4 });
    expect(m.get("d3")!.labelPx).toBeGreaterThanOrEqual(12);
  });
});

describe("확대 단계(LOD)", () => {
  it("전체 보기에서는 모두 숨기고, 키울수록 휴가 → 외출·출장 → 근무·일정 순으로 보여요", () => {
    expect(eventLod("leave", 64, true)).toEqual({ node: false, label: false });
    expect(eventLod("leave", 3)).toEqual({ node: true, label: false });
    expect(eventLod("outing", 3).node).toBe(false);
    expect(eventLod("outing", 6)).toEqual({ node: true, label: false });
    expect(eventLod("duty", 6).node).toBe(false);
    expect(eventLod("duty", 10)).toEqual({ node: true, label: false });
    expect(eventLod("duty", 16)).toEqual({ node: true, label: true });
    expect(eventLod("leave", 16)).toEqual({ node: true, label: true });
  });
});

describe("연속 LOD (프레임마다 하루 너비를 따라)", () => {
  it("문턱에서 0.5, 앞뒤 1/4 옥타브 안에서 0 → 1로 끊김 없이 바뀌어요", () => {
    expect(lodRamp(TIER_NODE_PX[2], TIER_NODE_PX[2])).toBeCloseTo(0.5);
    expect(lodRamp(TIER_NODE_PX[2] / Math.pow(2, 0.25), TIER_NODE_PX[2])).toBeCloseTo(0);
    expect(lodRamp(TIER_NODE_PX[2] * Math.pow(2, 0.25), TIER_NODE_PX[2])).toBeCloseTo(1);
    let prev = 0;
    for (let px = 3; px <= 8; px += 0.05) {
      const a = lodRamp(px, TIER_NODE_PX[2]);
      expect(a).toBeGreaterThanOrEqual(prev);
      expect(a - prev).toBeLessThan(0.08);
      prev = a;
    }
  });

  it("eventLod와 같은 쪽에 서고, 전체 보기에서는 모두 0이에요", () => {
    for (const px of [1, 3, 6, 10, 16, 40]) {
      for (const lane of ["leave", "outing", "duty"] as const) {
        const a = lodAlpha(lane, px);
        const b = eventLod(lane, px);
        if (a.node >= 0.99) expect(b.node).toBe(true);
        if (a.node <= 0.01) expect(b.node).toBe(false);
      }
    }
    expect(lodAlpha("leave", 64, true)).toEqual({ node: 0, label: 0 });
  });

  it("lodNodeAlpha는 lodAlpha().node와 같아요 (캔버스가 프레임마다 써요)", () => {
    for (const px of [0.5, 1.2, 3, 5, 9, 16, 64]) {
      for (const lane of ["leave", "outing", "trip", "duty", "event"] as const) {
        expect(lodNodeAlpha(lane, px)).toBe(lodAlpha(lane, px).node);
        expect(lodNodeAlpha(lane, px, true)).toBe(0);
      }
    }
  });
});

describe("이어지는 출타 묶음", () => {
  const ev = (id: string, lane: "leave" | "outing" | "trip" | "duty", start: string, end: string) => ({ id, lane, title: id, start, end, href: "/leave" });
  it("겹치거나 다음 날로 이어지는 출타는 한 묶음, 하루라도 비면 끊겨요", () => {
    const runs = outingRuns([
      ev("a", "leave", "2026-12-15", "2026-12-18"),
      ev("b", "outing", "2026-12-19", "2026-12-19"),
      ev("c", "trip", "2026-12-19", "2026-12-21"),
      ev("d", "leave", "2026-12-23", "2026-12-24"),
      ev("x", "duty", "2026-12-22", "2026-12-22"),
      ev("e", "leave", "2027-01-01", "2027-01-02"),
      ev("f", "leave", "2027-01-02", "2027-01-03"),
    ]);
    expect(runs).toEqual([
      { start: "2026-12-15", end: "2026-12-21", ids: ["a", "b", "c"] },
      { start: "2027-01-01", end: "2027-01-03", ids: ["e", "f"] },
    ]);
  });
  it("붙여 쓴 출타는 일정 하나(막대 하나)로 합치고, 그 안의 일정을 parts로 남겨요", () => {
    const merged = mergeOutingRuns([
      ev("a", "outing", "2026-12-15", "2026-12-15"),
      ev("b", "leave", "2026-12-16", "2026-12-18"),
      ev("x", "duty", "2026-12-17", "2026-12-17"),
      ev("c", "leave", "2026-12-25", "2026-12-26"),
    ]);
    expect(merged.map((e) => [e.id, e.lane, e.title, e.start, e.end])).toEqual([
      ["x", "duty", "x", "2026-12-17", "2026-12-17"],
      ["c", "leave", "c", "2026-12-25", "2026-12-26"],
      ["run:a+b", "leave", "a + b", "2026-12-15", "2026-12-18"],
    ]);
    expect(merged[2].parts?.map((p) => p.id)).toEqual(["a", "b"]);
    expect(merged[2].tentative).toBe(false);
    // 같은 이름은 한 번만, 셋 이상이면 "외 N"
    const same = mergeOutingRuns([ev("p", "leave", "2027-01-01", "2027-01-02"), { ...ev("q", "leave", "2027-01-03", "2027-01-03"), title: "p" }]);
    expect(same.map((e) => e.title)).toEqual(["p"]);
    const three = mergeOutingRuns([ev("p", "leave", "2027-01-01", "2027-01-01"), ev("q", "outing", "2027-01-02", "2027-01-02"), ev("r", "trip", "2027-01-03", "2027-01-03")]);
    expect(three.map((e) => e.title)).toEqual(["p 외 2"]);
  });
  it("타임라인 데이터에서도 붙여 쓴 휴가는 일정 하나예요", () => {
    const data = buildHomeTimeline(
      { ...EMPTY_RECORDS, leaves: [leave({}), leave({ id: "l2", type: "reward", startDate: "2026-12-23", endDate: "2026-12-24" })] },
      [],
      "2026-12-12",
    );
    expect(data.events.map((e) => [e.id, e.start, e.end, e.parts?.length])).toEqual([["run:leave:l1+leave:l2", "2026-12-20", "2026-12-24", 2]]);
  });
  it("이정표 짧은 이름", () => {
    expect(milestoneShort({ kind: "enlistment", label: "입대 · 이병" })).toBe("입대");
    expect(milestoneShort({ kind: "promotion", label: "상병 진급" })).toBe("상병");
    expect(milestoneShort({ kind: "discharge", label: "전역" })).toBe("전역");
  });
});
