import { describe, expect, it } from "vitest";
import type { ISODate } from "@/lib/military";
import type { AgendaItem } from "../agenda";
import { monthGrid } from "../agenda";
import { hiddenCounts, layoutMonth } from "../month-layout";

function item(key: string, first: ISODate, last: ISODate, allDay = true): AgendaItem {
  return {
    key,
    eventId: null,
    event: null,
    title: key,
    category: "personal",
    allDay,
    startAt: `${first}T00:00:00+09:00`,
    endAt: null,
    recurring: false,
    timeLabel: allDay ? "종일" : "09:00",
    occurrenceKey: key,
    spanFirst: first,
    spanLast: last,
  };
}

function agendaOf(items: AgendaItem[]): Map<ISODate, AgendaItem[]> {
  const map = new Map<ISODate, AgendaItem[]>();
  for (const it of items) {
    for (let d = new Date(`${it.spanFirst}T00:00:00Z`); d <= new Date(`${it.spanLast}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
      const iso = d.toISOString().slice(0, 10);
      map.set(iso, [...(map.get(iso) ?? []), it]);
    }
  }
  return map;
}

describe("layoutMonth", () => {
  const grid = monthGrid(2026, 12); // 2026-11-29(일) ~ 2027-01-02(토)

  it("draws a multi-day event as one bar per week and splits across weeks", () => {
    const weeks = layoutMonth(grid, agendaOf([item("leave", "2026-12-04", "2026-12-08")]));
    const first = weeks[0].bars;
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ startCol: 5, endCol: 6, continuesBefore: false, continuesAfter: true, kind: "bar" });
    expect(weeks[1].bars[0]).toMatchObject({ startCol: 0, endCol: 2, continuesBefore: true, continuesAfter: false });
  });

  it("stacks overlapping events into separate lanes, longer bars first", () => {
    const weeks = layoutMonth(
      grid,
      agendaOf([item("short", "2026-12-15", "2026-12-15", false), item("long", "2026-12-14", "2026-12-17")]),
    );
    const bars = weeks[2].bars;
    expect(bars.find((b) => b.key.startsWith("long"))?.lane).toBe(0);
    expect(bars.find((b) => b.key.startsWith("short"))).toMatchObject({ lane: 1, kind: "chip" });
    expect(weeks[2].laneCount).toBe(2);
  });

  it("reuses a free lane and counts hidden events per day", () => {
    const weeks = layoutMonth(
      grid,
      agendaOf([
        item("a", "2026-12-20", "2026-12-21"),
        item("b", "2026-12-23", "2026-12-23"),
        item("c", "2026-12-20", "2026-12-20", false),
        item("d", "2026-12-20", "2026-12-20", false),
      ]),
    );
    const w = weeks[3];
    expect(w.bars.find((b) => b.key.startsWith("b"))?.lane).toBe(0);
    expect(w.laneCount).toBe(3);
    expect(hiddenCounts(w, 2)).toEqual([1, 0, 0, 0, 0, 0, 0]);
  });
});

describe("layoutMonth (월요일 시작)", () => {
  const grid = monthGrid(2026, 12, 1); // 2026-11-30(월) ~ 2027-01-03(일)

  it("splits a bar at the Sunday→Monday boundary instead of Saturday→Sunday", () => {
    expect(grid[0]).toBe("2026-11-30");
    // 12-04(금) ~ 12-08(화): 일요일 시작이면 토/일에서 갈리지만 월요일 시작이면 일/월에서 갈려요.
    const weeks = layoutMonth(grid, agendaOf([item("leave", "2026-12-04", "2026-12-08")]));
    expect(weeks[0].bars[0]).toMatchObject({ startCol: 4, endCol: 6, continuesBefore: false, continuesAfter: true });
    expect(weeks[1].bars[0]).toMatchObject({ startCol: 0, endCol: 1, continuesBefore: true, continuesAfter: false });
  });

  it("keeps a Saturday–Sunday weekend event in one bar", () => {
    const weeks = layoutMonth(grid, agendaOf([item("weekend", "2026-12-12", "2026-12-13")]));
    expect(weeks[1].bars).toHaveLength(1);
    expect(weeks[1].bars[0]).toMatchObject({ startCol: 5, endCol: 6, continuesBefore: false, continuesAfter: false });
    expect(weeks[2].bars).toHaveLength(0);
  });
});

describe("layoutMonth (붙여쓴 출타)", () => {
  const grid = monthGrid(2026, 12); // 2026-11-29(일) ~ 2027-01-02(토)
  const chained = (key: string, first: ISODate, last: ISODate, idx: number, size: number): AgendaItem => ({
    ...item(key, first, last),
    category: "leave",
    chainId: "chain-1",
    chainIndex: idx,
    chainSize: size,
  });

  it("붙여쓴 출타를 같은 줄에 틈 없이 맞붙여 그려요", () => {
    const weeks = layoutMonth(
      grid,
      agendaOf([
        item("other", "2026-12-14", "2026-12-15"),
        chained("a", "2026-12-15", "2026-12-16", 0, 2),
        chained("b", "2026-12-17", "2026-12-18", 1, 2),
      ]),
    );
    const bars = weeks[2].bars;
    const a = bars.find((x) => x.key.startsWith("a"))!;
    const b = bars.find((x) => x.key.startsWith("b"))!;
    expect(a.lane).toBe(b.lane);
    expect(a).toMatchObject({ startCol: 2, endCol: 3, joinBefore: false, joinAfter: true });
    expect(b).toMatchObject({ startCol: 4, endCol: 5, joinBefore: true, joinAfter: false });
  });

  it("앞 출타 복귀일과 다음 출타 시작일이 겹치면 앞 막대를 하루 줄여 이어요", () => {
    const weeks = layoutMonth(
      grid,
      agendaOf([chained("a", "2026-12-14", "2026-12-16", 0, 2), chained("b", "2026-12-16", "2026-12-18", 1, 2)]),
    );
    const bars = weeks[2].bars;
    expect(bars.find((x) => x.key.startsWith("a"))).toMatchObject({ startCol: 1, endCol: 2, lane: 0, joinAfter: true });
    expect(bars.find((x) => x.key.startsWith("b"))).toMatchObject({ startCol: 3, endCol: 5, lane: 0, joinBefore: true });
  });

  it("주가 바뀌어도 붙여쓴 출타가 이어진다고 표시해요", () => {
    // 12-12(토)로 끝나는 출타 다음 12-13(일)부터 이어지는 출타
    const weeks = layoutMonth(
      grid,
      agendaOf([chained("a", "2026-12-10", "2026-12-12", 0, 2), chained("b", "2026-12-13", "2026-12-14", 1, 2)]),
    );
    expect(weeks[1].bars[0]).toMatchObject({ endCol: 6, joinAfter: true, continuesAfter: false });
    expect(weeks[2].bars[0]).toMatchObject({ startCol: 0, joinBefore: true, continuesBefore: false });
  });

  it("묶음이 아닌 일정은 이어 붙이지 않아요", () => {
    const weeks = layoutMonth(grid, agendaOf([item("a", "2026-12-14", "2026-12-15"), item("b", "2026-12-16", "2026-12-17")]));
    for (const bar of weeks[2].bars) expect(bar).toMatchObject({ joinBefore: false, joinAfter: false });
  });
});
