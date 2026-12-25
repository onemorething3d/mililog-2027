/**
 * 월간 달력 배치: 주마다 일정을 막대(여러 날·종일)와 칩(시간 일정)으로 나누고 줄(lane)을 정해요.
 * Google·Apple 캘린더 월간 보기처럼 여러 날 일정은 한 줄로 이어 그려요. 순수 함수예요.
 */
import type { ISODate } from "@/lib/military";
import type { AgendaItem } from "./agenda";

export interface MonthBar {
  key: string;
  item: AgendaItem;
  /** 주 안의 시작·끝 칸 (0=일 … 6=토) */
  startCol: number;
  endCol: number;
  lane: number;
  /** 지난주부터 이어짐 / 다음 주로 이어짐 */
  continuesBefore: boolean;
  continuesAfter: boolean;
  /** 종일·여러 날 일정이면 막대, 아니면(하루 안 시간 일정) 칩 */
  kind: "bar" | "chip";
  /** 붙여쓴 연속 출타: 앞·뒤 출타 막대와 같은 줄에 맞붙어 이어져요 */
  joinBefore: boolean;
  joinAfter: boolean;
}

export interface WeekLayout {
  dates: ISODate[];
  bars: MonthBar[];
  laneCount: number;
}

/** 막대·칩 가운데 보이는 줄(maxLanes) 밖이라 숨은 개수를 칸마다 */
export function hiddenCounts(week: WeekLayout, maxLanes: number): number[] {
  const counts = new Array<number>(week.dates.length).fill(0);
  for (const b of week.bars) {
    if (b.lane < maxLanes) continue;
    for (let c = b.startCol; c <= b.endCol; c++) counts[c]++;
  }
  return counts;
}

type Seg = { item: AgendaItem; start: number; end: number; order: number; kind: MonthBar["kind"]; joinBefore: boolean; joinAfter: boolean };

/**
 * 붙여쓴 출타 묶음을 한 단위로 모아요. 묶음 안 막대는 같은 줄에 이어 그리고,
 * 앞 출타 복귀일과 다음 출타 시작일이 겹치는 날은 앞 막대를 하루 줄여 맞붙여요.
 */
function groupUnits(list: Seg[]): Seg[][] {
  const units: Seg[][] = [];
  const byChain = new Map<string, Seg[]>();
  for (const s of list) {
    const id = s.kind === "bar" ? s.item.chainId : undefined;
    if (!id) {
      units.push([s]);
      continue;
    }
    const unit = byChain.get(id);
    if (unit) unit.push(s);
    else {
      const u = [s];
      byChain.set(id, u);
      units.push(u);
    }
  }
  const out: Seg[][] = [];
  for (const u of units) {
    if (u.length < 2) {
      out.push(u);
      continue;
    }
    u.sort((a, b) => (a.item.chainIndex ?? 0) - (b.item.chainIndex ?? 0) || a.start - b.start);
    const joined: Seg[] = [u[0]];
    for (const seg of u.slice(1)) {
      const prev = joined[joined.length - 1];
      if (seg.start <= prev.end) {
        // 겹치는 날: 앞 막대를 줄이고, 그래도 안 되면 뒤 막대를 미뤄요.
        if (seg.start - 1 >= prev.start) prev.end = seg.start - 1;
        else if (prev.end + 1 <= seg.end) seg.start = prev.end + 1;
        else {
          out.push([seg]);
          continue;
        }
      }
      if (seg.start !== prev.end + 1) {
        out.push([seg]);
        continue;
      }
      prev.joinAfter = true;
      seg.joinBefore = true;
      joined.push(seg);
    }
    out.push(joined);
  }
  // 주 경계: 묶음의 앞(뒤) 출타가 지난주(다음 주)에 맞닿아 있으면 그쪽으로 이어져요.
  for (const u of out) {
    const first = u[0];
    const last = u[u.length - 1];
    const idx = (x: Seg) => x.item.chainIndex ?? 0;
    const size = (x: Seg) => x.item.chainSize ?? 1;
    if (first.item.chainId && first.start === 0 && idx(first) > 0) first.joinBefore = true;
    if (last.item.chainId && last.end === 6 && idx(last) < size(last) - 1) last.joinAfter = true;
  }
  return out;
}

export function layoutMonth(grid: ISODate[], agenda: Map<ISODate, AgendaItem[]>): WeekLayout[] {
  const weeks: WeekLayout[] = [];
  for (let w = 0; w < grid.length; w += 7) {
    const dates = grid.slice(w, w + 7);
    const segs = new Map<string, { item: AgendaItem; start: number; end: number; order: number }>();
    let order = 0;
    dates.forEach((date, col) => {
      for (const item of agenda.get(date) ?? []) {
        const seg = segs.get(item.occurrenceKey);
        if (seg) seg.end = col;
        else segs.set(item.occurrenceKey, { item, start: col, end: col, order: order++ });
      }
    });

    const list: Seg[] = [...segs.values()].map((s) => {
      const multiDay = s.item.spanFirst !== s.item.spanLast;
      return { ...s, kind: (s.item.allDay || multiDay ? "bar" : "chip") as MonthBar["kind"], joinBefore: false, joinAfter: false };
    });
    const units = groupUnits(list).map((segs) => ({
      segs,
      kind: segs[0].kind,
      start: Math.min(...segs.map((x) => x.start)),
      end: Math.max(...segs.map((x) => x.end)),
      order: Math.min(...segs.map((x) => x.order)),
    }));
    // 막대 먼저(긴 것부터), 그다음 칩. 같으면 시작 칸·원래 순서.
    units.sort(
      (a, b) =>
        Number(a.kind === "chip") - Number(b.kind === "chip") ||
        b.end - b.start - (a.end - a.start) ||
        a.start - b.start ||
        a.order - b.order,
    );

    const lanes: boolean[][] = [];
    const bars: MonthBar[] = units.flatMap((u) => {
      let lane = 0;
      while (lanes[lane] && lanes[lane].slice(u.start, u.end + 1).some(Boolean)) lane++;
      lanes[lane] ??= new Array<boolean>(7).fill(false);
      for (let c = u.start; c <= u.end; c++) lanes[lane][c] = true;
      return u.segs.map((s) => ({
        key: `${s.item.occurrenceKey}|${dates[0]}`,
        item: s.item,
        startCol: s.start,
        endCol: s.end,
        lane,
        continuesBefore: s.item.spanFirst < dates[s.start],
        continuesAfter: s.item.spanLast > dates[s.end],
        kind: s.kind,
        joinBefore: s.joinBefore,
        joinAfter: s.joinAfter,
      }));
    });
    weeks.push({ dates, bars, laneCount: lanes.length });
  }
  return weeks;
}
