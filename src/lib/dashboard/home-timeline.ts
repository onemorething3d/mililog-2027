/**
 * 홈 타임라인: 휴가·외출·출장·근무·일정과 진급·전역 같은 이정표를 날짜 축 하나에 모아요.
 * 화면(HomeTimeline)은 이 결과를 레인별 막대로 그리고, 끌기·확대·축소로 둘러봐요.
 */
import { MILITARY_REST_RE, isMilitaryCalendarEvent } from "@/lib/calendar/classify";
import type { MililogRecords } from "@/lib/calendar/records";
import { eventDateSpan, kstTimeOf, parseInstant } from "@/lib/calendar/time";
import type { Duty, Leave } from "@/lib/domain/types";
import { addDays, diffDays, type ISODate, type TimelineItem } from "@/lib/military";
import { isActualUsedLeave, leaveTitle } from "@/lib/tracker";

export type HomeLane = "leave" | "outing" | "trip" | "duty" | "event";

export const HOME_LANES: readonly { lane: HomeLane; label: string }[] = [
  { lane: "leave", label: "휴가" },
  { lane: "outing", label: "외출" },
  { lane: "trip", label: "출장" },
  { lane: "duty", label: "근무" },
  { lane: "event", label: "휴무" },
];

export interface HomeTimelineEvent {
  id: string;
  lane: HomeLane;
  title: string;
  /** 첫날·마지막 날 (포함) */
  start: ISODate;
  end: ISODate;
  /** 시간이 있는 근무·일정이면 "09:00" 같은 시작 시각 */
  time?: string | null;
  /** 이 일정을 고치는 화면 */
  href: string;
  /** 예정(확정 전) 출타 */
  tentative?: boolean;
  /** 붙여 쓴 출타를 하나로 합친 일정이면 그 안의 일정들 (날짜 순) */
  parts?: HomeTimelineEvent[];
}

export interface HomeMilestone {
  id: string;
  date: ISODate;
  label: string;
  kind: TimelineItem["kind"];
}

export interface HomeTimelineData {
  from: ISODate;
  to: ISODate;
  events: HomeTimelineEvent[];
  milestones: HomeMilestone[];
  /** 레인 순서 (일정이 있는 레인만, 휴가·근무는 비어도 보여요) */
  lanes: HomeLane[];
}

/** 기본 범위: 오늘 앞 45일 ~ 뒤 180일 */
export const HOME_TIMELINE_BEFORE = 45;
export const HOME_TIMELINE_AFTER = 180;

function overlaps(start: ISODate, end: ISODate, from: ISODate, to: ISODate): boolean {
  return start <= to && end >= from;
}

function leaveEvent(l: Leave): HomeTimelineEvent | null {
  if (!isActualUsedLeave(l) || l.status === "cancelled" || !l.startDate) return null;
  const end = l.endDate && l.endDate >= l.startDate ? l.endDate : l.startDate;
  return {
    id: `leave:${l.id}`,
    lane: l.type === "outing" ? "outing" : "leave",
    title: leaveTitle(l),
    start: l.startDate,
    end,
    href: "/leave",
    tentative: l.status === "planned",
  };
}

const DUTY_TITLE: Record<Duty["kind"], string> = {
  duty: "근무",
  mess_duty: "식기근무",
  business_trip: "출장",
  overtime: "초과근무",
};

function dutyEvent(d: Duty): HomeTimelineEvent {
  const span = eventDateSpan({ allDay: false, startAt: d.startAt, endAt: d.endAt });
  return {
    id: `duty:${d.id}`,
    lane: d.kind === "business_trip" ? "trip" : "duty",
    title: d.title?.trim() || DUTY_TITLE[d.kind],
    start: span.first,
    end: span.last < span.first ? span.first : span.last,
    time: d.kind === "business_trip" ? null : kstTimeLabel(d.startAt),
    href: "/duty",
  };
}

function kstTimeLabel(iso: string): string | null {
  const ms = parseInstant(iso);
  return Number.isFinite(ms) ? kstTimeOf(ms) : null;
}

/** 기록 묶음에서 [from, to]에 걸친 일정과 이정표를 뽑아요. */
export function buildHomeTimeline(
  records: MililogRecords,
  milestones: TimelineItem[],
  today: ISODate,
  range: { before?: number; after?: number } = {},
): HomeTimelineData {
  const from = addDays(today, -(range.before ?? HOME_TIMELINE_BEFORE));
  const to = addDays(today, range.after ?? HOME_TIMELINE_AFTER);
  const events: HomeTimelineEvent[] = [];

  for (const l of records.leaves) {
    const ev = leaveEvent(l);
    if (ev && overlaps(ev.start, ev.end, from, to)) events.push(ev);
  }
  for (const d of records.duties) {
    const ev = dutyEvent(d);
    if (overlaps(ev.start, ev.end, from, to)) events.push(ev);
  }
  // 직접 만든·가져온 군대 쉬는 날 (휴무·미출근·전투휴무). 개인 일정은 그리지 않아요.
  // 다른 기록에서 생긴 일정과 반복 일정은 빼요: 출타·근무는 위에서 그려요.
  for (const e of records.calendarEvents) {
    if (e.linkedTable || e.recurrenceRule || !isMilitaryCalendarEvent(e)) continue;
    if (e.category !== "rest" && !MILITARY_REST_RE.test(e.title)) continue;
    const span = eventDateSpan(e);
    if (!overlaps(span.first, span.last, from, to)) continue;
    events.push({
      id: `event:${e.id}`,
      lane: "event",
      title: e.title,
      start: span.first,
      end: span.last < span.first ? span.first : span.last,
      time: e.allDay ? null : kstTimeLabel(e.startAt),
      href: "/calendar",
    });
  }

  const merged = mergeOutingRuns(events);
  merged.sort((a, b) => a.start.localeCompare(b.start) || b.end.localeCompare(a.end) || a.id.localeCompare(b.id));

  const ms: HomeMilestone[] = milestones
    .filter((m) => m.date >= from && m.date <= to)
    .map((m) => ({ id: `ms:${m.kind}:${m.date}`, date: m.date, label: m.label, kind: m.kind }));

  const used = new Set(merged.flatMap((e) => (e.parts ?? [e]).map((p) => p.lane)));
  const lanes = HOME_LANES.map((l) => l.lane).filter((l) => l === "leave" || l === "duty" || used.has(l));
  return { from, to, events: merged, milestones: ms, lanes };
}

/** 한 레인 안에서 겹치는 막대를 줄(row)로 나눠요. 반환: 이벤트 id → 줄 번호, 레인의 줄 수 */
export function packRows(events: HomeTimelineEvent[]): { row: Map<string, number>; rows: number } {
  const ends: ISODate[] = [];
  const row = new Map<string, number>();
  for (const e of [...events].sort((a, b) => a.start.localeCompare(b.start))) {
    let r = ends.findIndex((end) => end < e.start);
    if (r === -1) {
      r = ends.length;
      ends.push(e.end);
    } else ends[r] = e.end;
    row.set(e.id, r);
  }
  return { row, rows: Math.max(1, ends.length) };
}

/** 오늘 이후(진행 중 포함) 가까운 일정 n개 */
export function upcomingEvents(events: HomeTimelineEvent[], today: ISODate, n = 4): HomeTimelineEvent[] {
  return events.filter((e) => e.end >= today).slice(0, n);
}

/** "D-3", "오늘", "진행 중", "3일 전" */
export function relativeLabel(e: Pick<HomeTimelineEvent, "start" | "end">, today: ISODate): string {
  if (e.start <= today && e.end >= today) return e.start === today && e.end === today ? "오늘" : "진행 중";
  const d = diffDays(today, e.start);
  if (d > 0) return `D-${d}`;
  return `${-diffDays(today, e.end)}일 전`;
}

/**
 * 한 줄 타임라인 이름표 자리 정하기: 줄 위 1칸 → 줄 아래 1칸 → 위 2칸 → 아래 2칸 순서로,
 * 앞 이름표와 겹치지 않는 첫 자리에 놓아요. 들어갈 자리가 없으면 -1 (이름표 없이 점만).
 * 자리 번호: 0 = 위 1, 1 = 아래 1, 2 = 위 2, 3 = 아래 2.
 */
export function layoutLabels(items: { id: string; x: number; width: number }[], slots = 4, gap = 8): Map<string, number> {
  const ends = Array.from({ length: slots }, () => -Infinity);
  const out = new Map<string, number>();
  for (const it of [...items].sort((a, b) => a.x - b.x)) {
    const slot = ends.findIndex((end) => end + gap <= it.x);
    out.set(it.id, slot);
    if (slot >= 0) ends[slot] = it.x + it.width;
  }
  return out;
}

/**
 * 확대 단계(LOD): 줄이면 중요한 것만, 키우면 한 단계씩 더 보여요.
 * 1단계 휴가 → 2단계 외출·출장 → 3단계 근무·일정. 전체 보기(끝까지 축소)에서는 일정을 모두 숨기고 복무 그래프만 남겨요.
 */
export const LANE_TIER: Record<HomeLane, 1 | 2 | 3> = { leave: 1, outing: 2, trip: 2, duty: 3, event: 3 };
/** 단계별로 점·마디가 보이기 시작하는 하루 너비(px) */
export const TIER_NODE_PX: Record<1 | 2 | 3, number> = { 1: 1.2, 2: 5, 3: 9 };
/** 단계별로 이름표가 보이기 시작하는 하루 너비(px) */
export const TIER_LABEL_PX: Record<1 | 2 | 3, number> = { 1: 4, 2: 8, 3: 12 };

export function eventLod(lane: HomeLane, pxPerDay: number, overview = false): { node: boolean; label: boolean } {
  if (overview) return { node: false, label: false };
  const tier = LANE_TIER[lane];
  return { node: pxPerDay >= TIER_NODE_PX[tier], label: pxPerDay >= TIER_LABEL_PX[tier] };
}

/** 단계 문턱 앞뒤로 서서히 나타나는 폭 (옥타브, 로그 배율). 0.5 = 문턱의 ±1/4 옥타브 동안 0 → 1 */
export const LOD_FADE_OCTAVES = 0.5;

/** 문턱(th) 기준 0~1 부드러운 비율: 하루 너비가 바뀌는 대로 끊김 없이 이어져요. */
export function lodRamp(pxPerDay: number, th: number): number {
  if (!(pxPerDay > 0)) return 0;
  const t = Math.log2(pxPerDay / th) / LOD_FADE_OCTAVES + 0.5;
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c); // smoothstep
}

/**
 * 프레임마다 쓰는 연속 LOD: 점·마디(node)와 이름표(label)의 불투명도 0~1.
 * eventLod와 같은 문턱을 쓰지만, 문턱을 지날 때 툭 바뀌지 않고 하루 너비를 따라 서서히 바뀌어요.
 */
export function lodAlpha(lane: HomeLane, pxPerDay: number, overview = false): { node: number; label: number } {
  if (overview) return { node: 0, label: 0 };
  const tier = LANE_TIER[lane];
  return { node: lodRamp(pxPerDay, TIER_NODE_PX[tier]), label: lodRamp(pxPerDay, TIER_LABEL_PX[tier]) };
}

/** 점·마디 불투명도만 (lodAlpha().node와 같아요). 캔버스가 프레임마다 일정마다 부르니 객체를 만들지 않아요. */
export function lodNodeAlpha(lane: HomeLane, pxPerDay: number, overview = false): number {
  return overview ? 0 : lodRamp(pxPerDay, TIER_NODE_PX[LANE_TIER[lane]]);
}

/**
 * 이름표 자리를 한 번만, 전체 일정으로 정해요 — 확대·축소나 LOD로 이웃이 나타나고 사라져도 자리가 바뀌지 않아요.
 *
 * 일정마다 "이름표가 보이기 시작하는 하루 너비(labelPx)"를 정하고, 그 너비에서 이름표가 차지하는 날짜 구간
 * [cd - lead/p, cd + (width - lead)/p]으로 겹침을 봐요. 하루 너비가 커지면 구간은 cd 쪽으로 줄어들기만 하니,
 * 이 너비에서 겹치지 않으면 더 키워도 절대 겹치지 않아요. 서서히 나타나는 시작점(문턱 × 2^-LOD_FADE_OCTAVES/2)으로
 * 재서 나타나는 동안에도 겹치지 않아요. 기본 문턱에서 자리가 없으면 문턱을 두 배씩 올려(더 키워야 이름표가 보여요)
 * 다시 찾고, 가장 크게 키워도(maxPx) 없으면 -1(이름표 없이 점만)이에요.
 * 반환: id → { slot (0 = 위 1, 1 = 아래 1, 2 = 위 2, 3 = 아래 2, -1 = 없음), labelPx }
 */
export function assignLabelSlots(
  items: { id: string; lane: HomeLane; cd: number; width: number }[],
  { slots = 4, gap = 8, lead = 5, maxPx = 64 }: { slots?: number; gap?: number; lead?: number; maxPx?: number } = {},
): Map<string, { slot: number; labelPx: number }> {
  const taken: { lo: number; hi: number }[][] = Array.from({ length: slots }, () => []);
  const out = new Map<string, { slot: number; labelPx: number }>();
  const fadeStart = Math.pow(2, -LOD_FADE_OCTAVES / 2);
  const order = [...items].sort((a, b) => LANE_TIER[a.lane] - LANE_TIER[b.lane] || a.cd - b.cd || a.id.localeCompare(b.id));
  for (const it of order) {
    const base = TIER_LABEL_PX[LANE_TIER[it.lane]];
    // 문턱 후보: 기본 → ×2 → … → 가장 크게 키웠을 때 다 보이는 문턱(cap)
    const cap = maxPx * Math.pow(2, -LOD_FADE_OCTAVES / 2);
    const tries: number[] = [];
    for (let th = base; th < cap; th *= 2) tries.push(th);
    tries.push(Math.max(base, cap));
    let found = { slot: -1, labelPx: base };
    for (const th of tries) {
      const p = th * fadeStart;
      const lo = it.cd - lead / p;
      const hi = it.cd + (it.width - lead + gap) / p;
      const slot = taken.findIndex((list) => list.every((r) => hi <= r.lo || lo >= r.hi));
      if (slot >= 0) {
        taken[slot].push({ lo, hi });
        found = { slot, labelPx: th };
        break;
      }
    }
    out.set(it.id, found);
  }
  return out;
}

/** 출타(휴가·외출·출장) 레인 */
export const OUTING_LANES: readonly HomeLane[] = ["leave", "outing", "trip"];

/**
 * 이어지는 출타 묶음: 출타 일정끼리 날짜가 겹치거나 바로 다음 날로 이어지면 한 묶음이에요.
 * 그래프는 묶음을 끊기지 않는 한 막대로 그려요. 일정이 둘 이상인 묶음만 돌려줘요.
 */
export function outingRuns(events: HomeTimelineEvent[]): { start: ISODate; end: ISODate; ids: string[] }[] {
  const list = events.filter((e) => OUTING_LANES.includes(e.lane)).sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  const runs: { start: ISODate; end: ISODate; ids: string[] }[] = [];
  for (const e of list) {
    const cur = runs[runs.length - 1];
    if (cur && e.start <= addDays(cur.end, 1)) {
      if (e.end > cur.end) cur.end = e.end;
      cur.ids.push(e.id);
    } else runs.push({ start: e.start, end: e.end, ids: [e.id] });
  }
  return runs.filter((r) => r.ids.length > 1);
}

/**
 * 붙여 쓴 출타(휴가·외출·출장)를 일정 하나로 합쳐요: 날짜가 겹치거나 바로 다음 날로 이어지면
 * 타임라인에는 막대 하나·이름표 하나로 올라가고, 누르면 합친 기간과 그 안의 일정(parts)을 보여요.
 * 혼자인 출타와 다른 레인 일정은 그대로 둬요.
 */
export function mergeOutingRuns(events: HomeTimelineEvent[]): HomeTimelineEvent[] {
  const runs = outingRuns(events);
  if (runs.length === 0) return [...events];
  const byId = new Map(events.map((e) => [e.id, e]));
  const inRun = new Set(runs.flatMap((r) => r.ids));
  const out = events.filter((e) => !inRun.has(e.id));
  for (const r of runs) {
    const parts = r.ids.map((id) => byId.get(id)!);
    // 가장 중요한 레인(휴가 → 외출·출장)을 따라 보이는 단계가 정해져요
    const lane = parts.reduce((best, p) => (LANE_TIER[p.lane] < LANE_TIER[best] ? p.lane : best), parts[0].lane);
    const hrefs = new Set(parts.map((p) => p.href));
    out.push({
      id: `run:${r.ids.join("+")}`,
      lane,
      title: mergedTitle(parts.map((p) => p.title)),
      start: r.start,
      end: r.end,
      href: hrefs.size === 1 ? parts[0].href : "/leave",
      tentative: parts.every((p) => p.tentative),
      parts,
    });
  }
  return out;
}

/** 합친 출타 이름: 같은 이름은 한 번만, 둘까지는 "연가 + 포상휴가", 셋 이상은 "연가 외 2" */
function mergedTitle(titles: string[]): string {
  const uniq = [...new Set(titles)];
  if (uniq.length === 1) return uniq[0];
  if (uniq.length === 2) return `${uniq[0]} + ${uniq[1]}`;
  return `${uniq[0]} 외 ${uniq.length - 1}`;
}

/** 이정표 짧은 이름 (복무 그래프 아래 작은 글씨): 입대·일병·상병·병장·전역 */
export function milestoneShort(m: Pick<HomeMilestone, "kind" | "label">): string {
  if (m.kind === "enlistment") return "입대";
  if (m.kind === "discharge") return "전역";
  return m.label.replace(/\s*진급$/, "");
}
