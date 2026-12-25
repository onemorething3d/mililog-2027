"use client";

import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { MililogRecords } from "@/lib/calendar/records";
import {
  HOME_LANES,
  HOME_TIMELINE_BEFORE,
  assignLabelSlots,
  buildHomeTimeline,
  lodNodeAlpha,
  lodRamp,
  milestoneShort,
  relativeLabel,
  upcomingEvents,
  type HomeLane,
  type HomeTimelineEvent,
} from "@/lib/dashboard/home-timeline";
import { addDays, diffDays, parseISODate, type ISODate, type TimelineItem } from "@/lib/military";
import { cn } from "@/lib/utils";

const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];
const MAX_PX = 64;
const DEFAULT_PX = 16;
/** 캔버스 높이와 줄 위치 (이름표는 줄 위·아래 두 칸씩) */
const CANVAS_H = 156;
const LINE_Y = 78;
const SLOT_OFFSET = [-24, 24, -46, 46];
/** 끌 때 위아래로 살짝 따라오는 최대 거리(px) */
const V_PLAY = 14;
/** 전체 보기 양옆 여백(px): 이정표 이름이 가장자리에서 잘리지 않게 */
const OVERVIEW_PAD = 28;
/** 놓은 뒤 미끄러짐이 줄어드는 시간 상수(ms) — iOS 스크롤과 비슷한 감속 */
const MOMENTUM_TAU = 325;

/** 색은 셋만: 출타(휴가·외출·출장)는 한 색, 근무(당직·식기)는 한 색, 휴무(전투휴무·미출근)는 한 색 */
const LANE_COLOR: Record<HomeLane, string> = {
  leave: "var(--cat-leave)",
  outing: "var(--cat-leave)",
  trip: "var(--cat-leave)",
  duty: "var(--cat-duty)",
  event: "var(--cat-rest)",
};
const LANE_LABEL = Object.fromEntries(HOME_LANES.map((l) => [l.lane, l.label])) as Record<HomeLane, string>;

function weekdayOf(iso: ISODate): number {
  const { year, month, day } = parseISODate(iso);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

/** `12. 20. (토)` */
function shortDate(iso: ISODate): string {
  const { month, day } = parseISODate(iso);
  return `${month}. ${day}. (${WEEKDAY[weekdayOf(iso)]})`;
}

/** `12.20` */
function tinyDate(iso: ISODate): string {
  const { month, day } = parseISODate(iso);
  return `${month}.${day}`;
}

function rangeLabel(e: HomeTimelineEvent): string {
  const days = diffDays(e.start, e.end) + 1;
  const base = e.start === e.end ? shortDate(e.start) : `${shortDate(e.start)} – ${shortDate(e.end)} · ${days}일`;
  return e.time ? `${base} · ${e.time}` : base;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
}

/** 이름표 너비 어림 (한글 11px 굵게 ≈ 11px, 날짜 숫자 ≈ 5.5px) */
function estimateLabelWidth(title: string, date: string): number {
  return Math.min(132, title.length * 11 + date.length * 5.5 + 18);
}

/** 끝으로 갈수록 덜 따라오는 고무줄: 0 → 0, 무한 → ±max */
function rubber(d: number, max = V_PLAY): number {
  return Math.sign(d) * max * (1 - Math.exp(-Math.abs(d) / (max * 3)));
}

/** 끝까지 줄였을 때 하루 너비: 전체 기간이 화면 너비에 딱 맞아요 */
function minPxOf(w: number, days: number): number {
  return w > 0 ? Math.min(DEFAULT_PX, Math.max(1, w - 2 * OVERVIEW_PAD) / days) : 1;
}

/** CSS cubic-bezier와 같은 시간 곡선 (캔버스 애니메이션이 CSS 전환과 같은 느낌이 나게) */
function cubicBezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const e = ((ax * t + bx) * t + cx) * t - x;
      const d = (3 * ax * t + 2 * bx) * t + cx;
      if (Math.abs(e) < 1e-5 || Math.abs(d) < 1e-6) break;
      t = Math.min(1, Math.max(0, t - e / d));
    }
    return ((ay * t + by) * t + cy) * t;
  };
}
const EASE_OUT = cubicBezier(0.22, 1, 0.36, 1);
const EASE_SPRING = cubicBezier(0.34, 1.4, 0.64, 1);
const clamp01 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x);

/** 모서리마다 반지름이 다른 둥근 사각형 경로 (roundRect가 없는 브라우저도) */
function rrect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, tl: number, tr = tl, br = tl, bl = tl) {
  const m = Math.min(w, h) / 2;
  tl = Math.min(tl, m);
  tr = Math.min(tr, m);
  br = Math.min(br, m);
  bl = Math.min(bl, m);
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  if (tr) ctx.arcTo(x + w, y, x + w, y + tr, tr);
  ctx.lineTo(x + w, y + h - br);
  if (br) ctx.arcTo(x + w, y + h, x + w - br, y + h, br);
  ctx.lineTo(x + bl, y + h);
  if (bl) ctx.arcTo(x, y + h, x, y + h - bl, bl);
  ctx.lineTo(x, y + tl);
  if (tl) ctx.arcTo(x, y, x + tl, y, tl);
  ctx.closePath();
}

function setLetterSpacing(ctx: CanvasRenderingContext2D, v: string) {
  const c = ctx as unknown as { letterSpacing?: string };
  if ("letterSpacing" in ctx && c.letterSpacing !== v) c.letterSpacing = v;
}

/** 캔버스가 쓰는 색 (CSS 변수에서 읽어요: 밝은·어두운 모드를 따라가요) */
interface Palette {
  background: string;
  foreground: string;
  border: string;
  primary: string;
  faint: string;
  muted: string;
  ring: string;
  lane: Record<HomeLane, string>;
}
const LANE_VAR: Record<HomeLane, string> = { leave: "cat-leave", outing: "cat-leave", trip: "cat-leave", duty: "cat-duty", event: "cat-rest" };

function resolvePalette(host: HTMLElement): Palette {
  const probe = document.createElement("span");
  probe.style.display = "none";
  host.appendChild(probe);
  const read = (name: string) => {
    probe.style.color = `var(--${name})`;
    return getComputedStyle(probe).color || "#000";
  };
  const lanes = Object.fromEntries(
    (Object.keys(LANE_VAR) as HomeLane[]).map((l) => [l, read(LANE_VAR[l])]),
  ) as Record<HomeLane, string>;
  const out: Palette = {
    background: read("background"),
    foreground: read("foreground"),
    border: read("border"),
    primary: read("primary"),
    faint: read("faint"),
    muted: read("muted"),
    ring: read("ring"),
    lane: lanes,
  };
  probe.remove();
  return out;
}

/** 캔버스에 그리는 일정 하나: 위치·이름표 칸(고정)·글자 너비와 프레임마다 섞는 값 */
interface DrawNode {
  e: HomeTimelineEvent;
  i: number;
  d0: number;
  len: number;
  multi: boolean;
  cd: number;
  past: boolean;
  /** 고정 이름표 칸 (-1 = 자리 없음), 이름표가 보이기 시작하는 하루 너비, 줄에서 이름표까지(px) */
  slot: number;
  labelPx: number;
  off: number;
  /** 잰 글자 (말줄임 포함)와 너비 */
  title: string;
  date: string;
  titleW: number;
  dateW: number;
  labelW: number;
  /** 보이기 (점·마디 / 이름표) */
  a: number;
  la: number;
  /** 커짐(용수철)과 그 속도, 고름·올림 배경 섞기 */
  s: number;
  sv: number;
  selT: number;
  hovT: number;
  /** 마지막으로 그린 자리 (누르기 판정) */
  drawn: boolean;
  hx0: number;
  hx1: number;
  lx: number;
  ly: number;
  /** 이번 프레임 이름표: 그릴 y(처음 나타날 때 살짝 아래에서), 불투명도, 고름 배경, 고른 이름표 불투명도 */
  qy: number;
  qa: number;
  qs: number;
  qf: number;
}

/** 머리글 읽음: 날짜는 크게, 며칠 전·뒤는 회색 작은 글씨로 아래(글자 기준선)에 맞춰요 */
function writeReadout(out: HTMLElement, date: string, rel: string) {
  const [d, r] = out.children as unknown as [HTMLElement | undefined, HTMLElement | undefined];
  if (d && r) {
    d.textContent = date;
    r.textContent = rel;
  }
}

export interface HomeTimelineService {
  enlistmentDate: ISODate;
  dischargeDate: ISODate;
  /** 복무율 0~100 */
  progressPercent: number;
}

/**
 * 뷰 상태. 모두 ref에 두고 requestAnimationFrame 한 줄기에서만 화면에 써요(React 렌더 없이 60fps).
 * - 위치는 "왼쪽 끝 날짜(sd, 소수)"와 "하루 너비(px)"로 정해요. 화면 x = (날짜 - sd) × px
 * - 손가락·마우스로 직접 움직일 땐 바로 따라가고, 휠·단추·놓은 뒤에는 목표값으로 부드럽게 다가가요.
 * - 확대는 초점(fx: 손가락 가운데·커서)의 날짜가 그 자리에 머물도록 섞어요.
 */
interface ViewState {
  px: number;
  sd: number;
  vy: number;
  vyVel: number;
  tpx: number;
  tsd: number;
  fx: number;
  tau: number;
  /** 놓은 뒤 미끄러지는 속도 (날짜/ms) */
  vel: number;
  momentum: boolean;
  dragging: boolean;
  raf: number | null;
  last: number;
}

/**
 * 홈 타임라인 — 이어지는 한 줄.
 * 지난 날은 잉크로, 앞으로는 가는 선으로 그은 한 줄 위에 휴가·외출·출장·근무·일정을 점(하루)과 굵은 마디(여러 날)로 얹어요.
 * 끌면 관성으로 미끄러지고(위아래로도 살짝 따라와요), 두 손가락 핀치·마우스 휠·트랙패드 핀치로 확대·축소해요.
 * 줄일수록 덜 중요한 일정이 차례로 사라지고, '전체'(또는 끝까지 축소)에서는 복무 그래프와 복무율만 남아요.
 */
export function HomeTimeline({
  records,
  milestones,
  today,
  service,
  between,
}: {
  records: MililogRecords;
  milestones: TimelineItem[];
  today: ISODate;
  service?: HomeTimelineService;
  /** 타임라인과 '가까운 일정' 사이에 둘 내용 (홈: 복무율) */
  between?: ReactNode;
}) {
  const range = useMemo(() => {
    if (!service) return {};
    return {
      before: Math.max(HOME_TIMELINE_BEFORE, diffDays(service.enlistmentDate, today) + 10),
      after: Math.max(30, diffDays(today, service.dischargeDate) + 20),
    };
  }, [service, today]);
  const data = useMemo(() => buildHomeTimeline(records, milestones, today, range), [records, milestones, today, range]);
  const totalDays = diffDays(data.from, data.to) + 1;
  const todayIndex = diffDays(data.from, today);

  const [overview, setOverview] = useState(false);
  /** 전체 보기 여부는 프레임 안에서 바뀌는 순간에 한 번만 React로 알려요(머리글 복무율 표시). CSS는 속성으로 바로 */
  const sectionRef = useRef<HTMLElement>(null);
  const setOverviewLive = useCallback((ov: boolean) => {
    const el = sectionRef.current;
    if (el) {
      if (ov) el.setAttribute("data-overview", "");
      else el.removeAttribute("data-overview");
    }
    setOverview(ov);
  }, []);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const todayDotRef = useRef<HTMLSpanElement>(null);
  const readoutRef = useRef<HTMLSpanElement>(null);
  const readoutIdx = useRef(-1);
  const paintRaf = useRef<number | null>(null);
  const view = useRef<ViewState>({
    px: DEFAULT_PX,
    sd: 0,
    vy: 0,
    vyVel: 0,
    tpx: DEFAULT_PX,
    tsd: 0,
    fx: 0,
    tau: 120,
    vel: 0,
    momentum: false,
    dragging: false,
    raf: null,
    last: 0,
  });
  /** 복무 기간(입대일 ~ 전역일 다음 날)을 타임라인 날짜(data.from 기준)로: 아래 복무 그래프(미니맵)의 0~100% */
  const svc = useMemo(
    () => (service ? { e0: diffDays(data.from, service.enlistmentDate), e1: diffDays(data.from, service.dischargeDate) + 1 } : null),
    [service, data.from],
  );
  const geo = useRef({ w: 0, totalDays, todayIndex, from: data.from, today, svc });
  useLayoutEffect(() => {
    geo.current = { ...geo.current, totalDays, todayIndex, from: data.from, today, svc };
  }, [data.from, today, todayIndex, totalDays, svc]);

  const selected = data.events.find((e) => e.id === selectedId) ?? null;
  const upcoming = useMemo(() => upcomingEvents(data.events, today, 4), [data.events, today]);

  // 일정 위치(날짜 단위)
  const placed = useMemo(
    () =>
      data.events.map((e) => {
        const d0 = diffDays(data.from, e.start);
        const len = diffDays(e.start, e.end) + 1;
        const multi = e.start !== e.end;
        const cd = multi ? d0 : d0 + 0.5;
        return { e, d0, len, multi, cd, labelW: estimateLabelWidth(e.title, tinyDate(e.start)) };
      }),
    [data.events, data.from],
  );
  /**
   * 이름표 자리(위·아래 칸)는 전체 일정으로 한 번만 정해요. 확대·축소로 이웃 일정이 나타나고 사라져도
   * 어떤 일정의 이름표도 칸을 옮기지 않아요(세로 위치 고정). 겹칠 자리는 더 키운 뒤에 이름표가 나타나요.
   */
  const labelSlots = useMemo(
    () => assignLabelSlots(placed.map((p) => ({ id: p.e.id, lane: p.e.lane, cd: p.cd, width: p.labelW })), { maxPx: MAX_PX }),
    [placed],
  );

  const months = useMemo(() => {
    const out: { iso: ISODate; label: string; index: number; month: number }[] = [];
    for (let d = data.from, i = 0; d <= data.to; d = addDays(d, 1), i++) {
      const { year, month, day } = parseISODate(d);
      if (day === 1) out.push({ iso: d, label: month === 1 ? `${year}. ${month}월` : `${month}월`, index: i, month });
    }
    return out;
  }, [data.from, data.to]);

  /**
   * 캔버스 장면: 줄·달 눈금·이정표·일정을 한 장의 고해상도 캔버스에 그려요.
   * 예전처럼 일정마다 DOM·레이어를 두고 CSS 변수(--px)로 옮기면 확대할 때마다 수백 개 요소의 스타일을 다시 계산해서
   * 휴대폰에서 프레임이 크게 밀렸어요. 지금은 프레임마다 보이는 것만 그리고, DOM은 머리글 날짜와 오늘 점 하나만 건드려요.
   */
  const scene = useRef({
    nodes: [] as DrawNode[],
    months: [] as { index: number; label: string; month: number; a: number }[],
    milestones: [] as { id: string; d: number; label: string; discharge: boolean; a: number }[],
  });
  const canvasCtx = useRef<CanvasRenderingContext2D | null>(null);
  const palette = useRef<Palette | null>(null);
  const font = useRef("sans-serif");
  const dprRef = useRef(1);
  const fadeCache = useRef<{ w: number; l: CanvasGradient; r: CanvasGradient } | null>(null);
  /** 프레임 사이 상태: 지난 프레임 시각, 전체 보기(0~1로 섞기), 처음 나타나기 시작 시각 */
  const anim = useRef({ t: 0, ov: false, ovV: 0, ovFrom: 0, ovT0: -1e9, introT0: -1e9, reduce: false, todayOp: -1, todayTf: "" });
  const selRef = useRef<string | null>(null);
  const hoverRef = useRef<string | null>(null);
  const focusRef = useRef<string | null>(null);
  /** 이번 프레임에 그릴 이름표 (배열은 다시 써서 프레임마다 쓰레기를 만들지 않아요) */
  const labelQueue = useRef<DrawNode[]>([]);

  /** 이름표 글자 너비를 재요 (글꼴을 받은 뒤 다시) */
  const measure = useCallback(() => {
    const ctx = canvasCtx.current;
    if (!ctx) return;
    const fam = font.current;
    for (const n of scene.current.nodes) {
      ctx.font = `500 9.5px ${fam}`;
      setLetterSpacing(ctx, "-0.19px");
      const dateW = ctx.measureText(n.date).width;
      ctx.font = `650 11px ${fam}`;
      setLetterSpacing(ctx, "-0.22px");
      let title = n.e.title;
      let titleW = ctx.measureText(title).width;
      const avail = 132 - 4 - 2 - 4 - 4 - dateW;
      if (titleW > avail) {
        let lo = 0;
        let hi = title.length;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (ctx.measureText(`${n.e.title.slice(0, mid)}…`).width <= avail) lo = mid;
          else hi = mid - 1;
        }
        title = `${n.e.title.slice(0, lo)}…`;
        titleW = ctx.measureText(title).width;
      }
      n.title = title;
      n.titleW = titleW;
      n.dateW = dateW;
      n.labelW = 1 + 2 + 4 + titleW + 4 + dateW + 3;
    }
    setLetterSpacing(ctx, "0px");
  }, []);

  // 장면 목록을 데이터가 바뀔 때만 다시 모아요 (섞던 값은 이어 받아요)
  useLayoutEffect(() => {
    const prev = new Map(scene.current.nodes.map((n) => [n.e.id, n]));
    scene.current.nodes = placed.map(({ e, d0, len, multi, cd }, i) => {
      const fixed = labelSlots.get(e.id) ?? { slot: -1, labelPx: MAX_PX };
      const old = prev.get(e.id);
      return {
        e,
        i: Math.min(i, 12),
        d0,
        len,
        multi,
        cd,
        past: e.end < today,
        slot: fixed.slot,
        labelPx: fixed.labelPx,
        off: fixed.slot >= 0 ? SLOT_OFFSET[fixed.slot] : -SLOT_OFFSET[0],
        title: e.title,
        date: tinyDate(e.start),
        titleW: 0,
        dateW: 0,
        labelW: 0,
        a: old ? old.a : -1,
        la: old ? old.la : -1,
        s: old ? old.s : 1,
        sv: 0,
        selT: old ? old.selT : 0,
        hovT: 0,
        drawn: false,
        hx0: 0,
        hx1: 0,
        lx: 0,
        ly: 0,
        qy: 0,
        qa: 0,
        qs: 0,
        qf: 0,
      };
    });
    const prevM = new Map(scene.current.months.map((m) => [m.index, m.a]));
    scene.current.months = months.map((m) => ({ index: m.index, label: m.label, month: m.month, a: prevM.get(m.index) ?? -1 }));
    const prevMs = new Map(scene.current.milestones.map((m) => [m.id, m.a]));
    scene.current.milestones = data.milestones.map((m) => ({
      id: m.id,
      d: diffDays(data.from, m.date) + 0.5,
      label: m.kind === "discharge" ? "전역" : m.label,
      discharge: m.kind === "discharge",
      a: prevMs.get(m.id) ?? -1,
    }));
    measure();
  }, [placed, labelSlots, months, data.milestones, data.from, today, measure]);

  /** 지금 배율에서 왼쪽 끝 날짜가 갈 수 있는 범위 */
  const bounds = useCallback((px: number) => {
    const { w, totalDays: days } = geo.current;
    const span = w / px;
    if (span >= days) {
      const c = (days - span) / 2; // 다 들어가면 가운데 정렬
      return { lo: c, hi: c };
    }
    return { lo: 0, hi: days - span };
  }, []);

  const clampPx = useCallback((px: number) => Math.min(MAX_PX, Math.max(minPxOf(geo.current.w, geo.current.totalDays), px)), []);

  /**
   * ref 상태를 캔버스에 그려요. 확대 단계(LOD)·전체 보기·고름·올림·처음 나타나기는 모두 여기서 섞어요.
   * 아직 섞는 중이면 true (프레임 줄기를 이어 가요).
   */
  const paint = useCallback((): boolean => {
    const v = view.current;
    const ctx = canvasCtx.current;
    const P = palette.current;
    const { w, totalDays: days, from, today: t, todayIndex: ti } = geo.current;
    if (!ctx || !P || w <= 0) return false;
    const st = anim.current;
    const now = performance.now();
    const dt = st.t ? Math.min(64, Math.max(1, now - st.t)) : 16;
    st.t = now;
    let busy = false;

    // 전체 보기: 바뀌는 순간에 한 번만 알리고, 줄 굵기·글자 자리는 540ms 동안 섞어요
    const ov = v.px <= minPxOf(w, days) * 1.12;
    if (ov !== st.ov) {
      st.ov = ov;
      st.ovFrom = st.ovV;
      st.ovT0 = now;
      setOverviewLive(ov);
    }
    const ovP = st.reduce ? 1 : clamp01((now - st.ovT0) / 540);
    st.ovV = st.ovFrom + ((ov ? 1 : 0) - st.ovFrom) * EASE_OUT(ovP);
    if (ovP < 1) busy = true;
    const O = st.ovV;
    const intro = st.reduce ? 1e9 : now - st.introT0;
    if (intro < 1700) busy = true;
    const mix = 1 - Math.exp(-dt / 90);
    const fadeMix = 1 - Math.exp(-dt / 110);
    const sec = dt / 1000;

    const dpr = dprRef.current;
    const fam = font.current;
    const H = CANVAS_H;
    const L = LINE_Y;
    const px = v.px;
    const sd = v.sd;
    const X = (d: number) => (d - sd) * px;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
    ctx.clearRect(0, 0, w, H);
    ctx.save();
    ctx.translate(0, v.vy);

    // 한 줄: 지난 날은 잉크(전체 보기에서는 굵은 복무 그래프), 앞으로는 가는 선
    const lineX0 = X(0);
    const todayD = ti + 0.5;
    {
      const h = 1 + 7 * O;
      const r = 4 * O;
      const a = Math.max(-20, lineX0);
      const b = Math.min(w + 20, X(days));
      if (b > a) {
        ctx.fillStyle = P.border;
        ctx.beginPath();
        rrect(ctx, a, L - h / 2, b - a, h, r);
        ctx.fill();
      }
      const ph = 2 + 6 * O;
      const grow = EASE_OUT(clamp01(intro / 1050));
      const pb = Math.min(w + 20, lineX0 + todayD * px * grow);
      if (pb > a) {
        ctx.fillStyle = P.foreground;
        ctx.beginPath();
        rrect(ctx, a, L - ph / 2, pb - a, ph, r, 0, 0, r);
        ctx.fill();
      }
    }

    // 달 눈금: 줄 바로 아래 아주 작게. 축소하면 1·2·3·4·6·12달씩 건너뛰어요 (1월은 늘 그 칸에 걸려요)
    const monthStep = [1, 2, 3, 4, 6, 12].find((n) => n * 30.4 * px >= 46) ?? 12;
    const my = L + 5 * O;
    ctx.font = `600 9.5px ${fam}`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (const m of scene.current.months) {
      const target = (m.month - 1) % monthStep === 0 ? 1 : 0;
      const x = X(m.index);
      const onScreen = x > -60 && x < w + 4;
      if (!onScreen || m.a < 0 || st.reduce) m.a = target;
      else if (m.a !== target) {
        m.a += (target - m.a) * fadeMix;
        if (Math.abs(m.a - target) < 0.01) m.a = target;
        else busy = true;
      }
      if (!onScreen || m.a <= 0.003) continue;
      const sx = Math.round(x * dpr) / dpr;
      ctx.globalAlpha = m.a * 0.3;
      ctx.fillStyle = P.foreground;
      ctx.fillRect(sx, my + 3, 1, 5);
      ctx.globalAlpha = m.a;
      ctx.fillStyle = P.faint;
      ctx.fillText(m.label, sx, my + 7 + 7.4);
    }

    // 이정표 (진급·전역): 줄 위 작은 마름모. 이름은 가까우면 앞의 것만 (전역은 늘 보여요)
    {
      const list = scene.current.milestones;
      const discharge = list.find((m) => m.discharge);
      let lastX = -Infinity;
      ctx.font = `700 10px ${fam}`;
      ctx.textAlign = "center";
      for (const m of list) {
        const x = (m.d - sd) * px;
        const ax = m.d * px;
        let shown = false;
        if (!(!m.discharge && discharge && (discharge.d - m.d) * px < 52) && (ax - lastX >= 52 || m.discharge)) {
          shown = true;
          lastX = ax;
        }
        const target = shown ? 1 : 0;
        if (m.a < 0 || st.reduce) m.a = target;
        else if (m.a !== target) {
          m.a += (target - m.a) * fadeMix;
          if (Math.abs(m.a - target) < 0.01) m.a = target;
          else busy = true;
        }
        if (x < -60 || x > w + 60) continue;
        ctx.globalAlpha = 1;
        ctx.save();
        ctx.translate(x, L);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = P.background;
        ctx.fillRect(-5.5, -5.5, 11, 11);
        ctx.fillStyle = P.primary;
        ctx.fillRect(-3.5, -3.5, 7, 7);
        ctx.restore();
        if (m.a > 0.003) {
          ctx.globalAlpha = m.a;
          ctx.fillStyle = P.primary;
          ctx.fillText(m.label, x, L - 22 - 4 * O + 7.5);
        }
      }
    }

    // 일정: 여러 날은 줄 위 굵은 마디, 하루는 점. 이름표는 고정 칸(위·아래)에.
    const sel = selRef.current;
    const hov = hoverRef.current;
    const foc = focusRef.current;
    const labels = labelQueue.current;
    labels.length = 0;
    for (const n of scene.current.nodes) {
      n.drawn = false;
      // 확대 단계(LOD): 하루 너비를 따라가는 변화는 바로, 툭 바뀌는 값(전체 보기)은 짧게 섞어요
      const tn = lodNodeAlpha(n.e.lane, px, ov);
      const tl = n.slot >= 0 && !ov ? lodRamp(px, n.labelPx) : 0;
      if (n.a < 0 || st.reduce || Math.abs(tn - n.a) < 0.15) n.a = tn;
      else n.a += (tn - n.a) * mix;
      if (n.la < 0 || st.reduce || Math.abs(tl - n.la) < 0.15) n.la = tl;
      else n.la += (tl - n.la) * mix;
      if (Math.abs(n.a - tn) > 0.005 || Math.abs(n.la - tl) > 0.005) busy = true;

      const isSel = n.e.id === sel;
      const isHov = n.e.id === hov;
      // 고름·올림: 점·마디가 용수철처럼 커지고, 이름표 배경이 섞여요
      const sTarget = n.multi ? (isSel ? 1.9 : isHov ? 1.6 : 1) : isSel ? 1.7 : isHov ? 1.5 : 1;
      if (st.reduce) {
        n.s = sTarget;
        n.sv = 0;
      } else if (n.s !== sTarget || n.sv !== 0) {
        n.sv += ((sTarget - n.s) * 420 - 26 * n.sv) * sec;
        n.s += n.sv * sec;
        if (Math.abs(n.s - sTarget) < 0.002 && Math.abs(n.sv) < 0.02) {
          n.s = sTarget;
          n.sv = 0;
        } else busy = true;
      }
      const bgMix = st.reduce ? 1 : 1 - Math.exp(-dt / 60);
      const selGoal = isSel ? 1 : 0;
      if (n.selT !== selGoal) {
        n.selT += (selGoal - n.selT) * bgMix;
        if (Math.abs(n.selT - selGoal) < 0.01) n.selT = selGoal;
        else busy = true;
      }
      const hovGoal = isHov ? 1 : 0;
      if (n.hovT !== hovGoal) {
        n.hovT += (hovGoal - n.hovT) * bgMix;
        if (Math.abs(n.hovT - hovGoal) < 0.01) n.hovT = hovGoal;
        else busy = true;
      }

      if (n.a <= 0.003 && n.la <= 0.003) continue;
      const xs = X(n.multi ? n.d0 : n.cd);
      const xe = n.multi ? X(n.d0 + n.len) : xs;
      if (xe < -150 || xs > w + 20) continue;
      n.drawn = true;
      const lane = P.lane[n.e.lane];
      const pastF = n.past && !isSel ? 0.5 : 1;
      const delay = n.i * 50 + 180;
      const s = n.s;

      // 점·마디
      if (n.a > 0.003) {
        if (n.multi) {
          const p = EASE_OUT(clamp01((intro - delay) / 780));
          const left = xs + 1;
          const wd = Math.max(5, xe - 1 - left) * p;
          const h = 5 * s;
          const a = Math.max(-20, left);
          const b = Math.min(w + 20, left + wd);
          n.hx0 = left;
          n.hx1 = left + Math.max(5, xe - 1 - left);
          if (b > a && p > 0) {
            ctx.globalAlpha = n.a * pastF * p;
            // 바탕색 테두리(2px)는 바깥 고리만: 반투명일 때도 안쪽이 겹치지 않게
            ctx.fillStyle = P.background;
            ctx.beginPath();
            rrect(ctx, a - 2, L - h / 2 - 2, b - a + 4, h + 4, h / 2 + 2);
            rrect(ctx, a, L - h / 2, b - a, h, h / 2);
            ctx.fill("evenodd");
            ctx.fillStyle = lane;
            if (n.e.tentative) {
              ctx.save();
              ctx.beginPath();
              rrect(ctx, a, L - h / 2, b - a, h, h / 2);
              ctx.clip();
              ctx.beginPath();
              const start = left + Math.floor((a - left) / 9) * 9;
              for (let x = start; x < b; x += 9) ctx.rect(x, L - h / 2, 6, h);
              ctx.fill();
              ctx.restore();
            } else {
              ctx.beginPath();
              rrect(ctx, a, L - h / 2, b - a, h, h / 2);
              ctx.fill();
            }
          }
        } else {
          const p = clamp01((intro - delay) / 630);
          const e = EASE_SPRING(p);
          const sc = s * (0.1 + 0.9 * e);
          const r = 4.5 * sc;
          n.hx0 = n.hx1 = xs;
          if (p > 0) {
            ctx.globalAlpha = n.a * pastF * clamp01(e);
            ctx.fillStyle = P.background;
            ctx.beginPath();
            ctx.arc(xs, L, r + 2.5 * sc, 0, Math.PI * 2);
            ctx.arc(xs, L, r, 0, Math.PI * 2, true);
            ctx.fill();
            ctx.fillStyle = lane;
            ctx.beginPath();
            ctx.arc(xs, L, r, 0, Math.PI * 2);
            if (n.e.tentative) ctx.arc(xs, L, Math.max(0, r - 2 * sc), 0, Math.PI * 2, true);
            ctx.fill();
            if (n.e.tentative) {
              ctx.fillStyle = P.background;
              ctx.beginPath();
              ctx.arc(xs, L, Math.max(0, r - 2 * sc), 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }
      }

      // 이름표 기둥과 이름표
      if (n.la > 0.003 && n.slot >= 0) {
        const off = n.off;
        const stem = Math.abs(off) - 11;
        ctx.globalAlpha = n.la * 0.45;
        ctx.fillStyle = lane;
        ctx.fillRect(xs - 0.5, off >= 0 ? L + 5 : L + off + 6, 1, stem);

        const lp = EASE_OUT(clamp01((intro - delay - 90) / 630));
        n.lx = xs - 5;
        n.ly = L + off - 7;
        n.qy = n.ly + 8 * (1 - lp);
        n.qa = n.la * (n.past && !isSel ? 0.5 : 1) * lp;
        n.qs = n.la >= 0.5 ? n.selT : 0;
        n.qf = n.la * lp;
        if (n.qa > 0.003) labels.push(n);
      }
      if (foc === n.e.id && !(n.la > 0.003 && n.slot >= 0)) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = P.ring;
        ctx.lineWidth = 2;
        ctx.beginPath();
        rrect(ctx, n.hx0 - 8, L - 8, n.hx1 - n.hx0 + 16, 16, 8);
        ctx.stroke();
      }
    }

    // 이름표는 점·마디 위에 패스별로 모아 그려요: 글꼴을 이름표마다가 아니라 프레임에 두 번만 바꿔요 (Safari에서 비싸요)
    for (const n of labels) {
      const lane = P.lane[n.e.lane];
      if (n.hovT > 0 && n.qs < 1) {
        ctx.globalAlpha = n.qa * n.hovT;
        ctx.fillStyle = P.muted;
        ctx.beginPath();
        rrect(ctx, n.lx, n.qy, n.labelW, 14, 3);
        ctx.fill();
      }
      if (n.qs > 0) {
        ctx.globalAlpha = n.qf * n.qs;
        ctx.fillStyle = lane;
        ctx.beginPath();
        rrect(ctx, n.lx, n.qy, n.labelW, 14, 3);
        ctx.fill();
      }
      const inv = n.qs > 0.5;
      ctx.globalAlpha = inv ? n.qf : n.qa;
      ctx.fillStyle = inv ? P.background : lane;
      ctx.fillRect(n.lx + 1, n.qy + 2.5, 2, 9);
      if (foc === n.e.id) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = P.ring;
        ctx.lineWidth = 2;
        ctx.beginPath();
        rrect(ctx, n.lx - 2, n.qy - 2, n.labelW + 4, 18, 4);
        ctx.stroke();
      }
    }
    if (labels.length > 0) {
      ctx.textAlign = "left";
      ctx.font = `650 11px ${fam}`;
      setLetterSpacing(ctx, "-0.22px");
      for (const n of labels) {
        const inv = n.qs > 0.5;
        ctx.globalAlpha = inv ? n.qf : n.qa;
        ctx.fillStyle = inv ? P.background : P.foreground;
        ctx.fillText(n.title, n.lx + 7, n.qy + 7.5);
      }
      ctx.font = `500 9.5px ${fam}`;
      setLetterSpacing(ctx, "-0.19px");
      for (const n of labels) {
        const inv = n.qs > 0.5;
        ctx.globalAlpha = inv ? n.qf * 0.75 : n.qa;
        ctx.fillStyle = inv ? P.background : P.faint;
        ctx.fillText(n.date, n.lx + 7 + n.titleW + 4, n.qy + 7.5);
      }
      setLetterSpacing(ctx, "0px");
    }
    ctx.restore();

    // 양 끝을 살짝 흐리게 (예전 mask-image 대신 캔버스에서 바로: 합성 레이어가 늘지 않아요)
    let fade = fadeCache.current;
    if (!fade || fade.w !== w) {
      const l = ctx.createLinearGradient(0, 0, 14, 0);
      l.addColorStop(0, "rgba(0,0,0,1)");
      l.addColorStop(1, "rgba(0,0,0,0)");
      const r = ctx.createLinearGradient(w - 14, 0, w, 0);
      r.addColorStop(0, "rgba(0,0,0,0)");
      r.addColorStop(1, "rgba(0,0,0,1)");
      fade = fadeCache.current = { w, l, r };
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = fade.l;
    ctx.fillRect(0, 0, 14, H);
    ctx.fillStyle = fade.r;
    ctx.fillRect(w - 14, 0, 14, H);
    ctx.globalCompositeOperation = "source-over";

    // 오늘 점: 반짝임(CSS, 합성만)이 있어서 DOM 하나로 두고 transform만 써요
    const dot = todayDotRef.current;
    if (dot) {
      const x = X(todayD);
      const tf = `translate3d(${(x - 6).toFixed(2)}px, ${(L - 6 + v.vy).toFixed(2)}px, 0)`;
      if (tf !== st.todayTf) {
        st.todayTf = tf;
        dot.style.transform = tf;
      }
      const op = Math.round(clamp01(Math.min(x, w - x) / 14) * 100) / 100;
      if (op !== st.todayOp) {
        st.todayOp = op;
        dot.style.opacity = op >= 1 ? "" : `${op}`;
      }
    }

    const out = readoutRef.current;
    if (out) {
      const idx = Math.min(days - 1, Math.max(0, Math.floor(v.sd + w / 2 / v.px)));
      if (idx !== readoutIdx.current || !out.dataset.filled) {
        readoutIdx.current = idx;
        out.dataset.filled = "1";
        const iso = addDays(from, idx);
        const rel = diffDays(t, iso);
        writeReadout(out, shortDate(iso), rel === 0 ? "오늘" : rel > 0 ? `${rel}일 뒤` : `${-rel}일 전`);
      }
    }
    return busy;
  }, [setOverviewLive]);

  /** 손가락·마우스 이벤트에서 그리기는 다음 프레임 한 번으로 모아요(이벤트가 프레임보다 자주 와도 한 번만). */
  const schedulePaint = useCallback(() => {
    if (view.current.raf !== null || paintRaf.current !== null) return;
    paintRaf.current = requestAnimationFrame(() => {
      paintRaf.current = null;
      // 아직 섞는 중이면 프레임 줄기를 이어 가요
      if (paint()) kickRef.current();
    });
  }, [paint]);
  const kickRef = useRef<() => void>(() => {});

  /** 움직임이 멈췄을 때 */
  const commit = useCallback(() => {
    viewportRef.current?.removeAttribute("data-moving");
  }, []);

  const frame = useCallback(
    (now: number) => {
      const v = view.current;
      const dt = Math.min(48, Math.max(1, now - v.last));
      v.last = now;
      let moving = false;

      if (v.momentum) {
        const { lo, hi } = bounds(v.px);
        const out = v.sd < lo || v.sd > hi;
        v.sd += v.vel * dt;
        v.vel *= Math.exp(-dt / (out ? 70 : MOMENTUM_TAU));
        if (Math.abs(v.vel * v.px) < 0.02) {
          v.momentum = false;
          v.tsd = Math.min(hi, Math.max(lo, v.sd));
          v.tpx = v.px;
          v.tau = 140;
        } else {
          v.tsd = v.sd;
          v.tpx = v.px;
        }
        moving = true;
      }
      if (!v.momentum && !v.dragging) {
        const k = v.tau <= 0 ? 1 : 1 - Math.exp(-dt / v.tau);
        // 초점 날짜를 섞고, 배율은 로그 단위로 섞어서 초점이 제자리에 머물러요.
        const fdCur = v.sd + v.fx / v.px;
        const fdT = v.tsd + v.fx / v.tpx;
        const px = Math.exp(Math.log(v.px) + (Math.log(v.tpx) - Math.log(v.px)) * k);
        const fd = fdCur + (fdT - fdCur) * k;
        v.px = px;
        v.sd = fd - v.fx / px;
        const done = Math.abs(v.px - v.tpx) / v.tpx < 1e-4 && Math.abs((v.sd - v.tsd) * v.px) < 0.15;
        if (done) {
          v.px = v.tpx;
          v.sd = v.tsd;
        } else moving = true;
      }
      // 위아래 탄성: 놓으면 스프링으로 0에 돌아와요 (살짝 튕겨요).
      if (!v.dragging) {
        const sec = dt / 1000;
        const acc = -380 * v.vy - 24 * v.vyVel;
        v.vyVel += acc * sec;
        v.vy += v.vyVel * sec;
        if (Math.abs(v.vy) < 0.05 && Math.abs(v.vyVel) < 0.5) {
          v.vy = 0;
          v.vyVel = 0;
        } else moving = true;
      }
      if (paint()) moving = true;
      v.raf = moving ? requestAnimationFrame(frame) : null;
      if (!moving && !v.dragging) commit();
    },
    [bounds, commit, paint],
  );

  const kick = useCallback(() => {
    const v = view.current;
    if (v.raf !== null) return;
    if (paintRaf.current !== null) {
      cancelAnimationFrame(paintRaf.current);
      paintRaf.current = null;
    }
    viewportRef.current?.setAttribute("data-moving", "");
    v.last = performance.now();
    v.raf = requestAnimationFrame(frame);
  }, [frame]);
  useLayoutEffect(() => {
    kickRef.current = kick;
  }, [kick]);

  useEffect(
    () => () => {
      const v = view.current;
      if (v.raf !== null) cancelAnimationFrame(v.raf);
      if (paintRaf.current !== null) cancelAnimationFrame(paintRaf.current);
      v.raf = null;
      paintRaf.current = null;
    },
    [],
  );

  // 고른 일정이 바뀌면 캔버스에 알려요 (용수철로 커져요)
  useEffect(() => {
    selRef.current = selectedId;
    schedulePaint();
  }, [selectedId, schedulePaint]);

  /** 목표 배율·목표 가운데 날짜로 부드럽게 (tau가 클수록 천천히) */
  const glideTo = useCallback(
    (targetPx: number, centerDay: number, tau = 150) => {
      const v = view.current;
      const { w } = geo.current;
      const px = clampPx(targetPx);
      const { lo, hi } = bounds(px);
      v.momentum = false;
      v.tpx = px;
      v.tsd = Math.min(hi, Math.max(lo, centerDay - w / 2 / px));
      v.fx = w / 2;
      v.tau = prefersReducedMotion() ? 0 : tau;
      kick();
    },
    [bounds, clampPx, kick],
  );

  /** 초점(fx) 기준 확대·축소: 목표값을 바꾸고 부드럽게 따라가요 */
  const zoomTargetAt = useCallback(
    (factor: number, fx: number, tau: number) => {
      const v = view.current;
      v.momentum = false;
      const fd = v.tsd + fx / v.tpx;
      // 지금 움직이는 중이면 초점 날짜는 현재 화면 기준으로 잡아요(손가락·커서 아래 날짜가 튀지 않게).
      const fdNow = v.sd + fx / v.px;
      const anchorDay = v.raf === null ? fdNow : fd;
      const px = clampPx(v.tpx * factor);
      const { lo, hi } = bounds(px);
      v.tpx = px;
      v.tsd = Math.min(hi, Math.max(lo, anchorDay - fx / px));
      v.fx = fx;
      v.tau = prefersReducedMotion() ? 0 : tau;
      kick();
    },
    [bounds, clampPx, kick],
  );

  // 캔버스 준비: 색(CSS 변수)·글꼴을 읽고, 다크 모드가 바뀌거나 글꼴이 도착하면 다시 그려요
  useLayoutEffect(() => {
    const cv = canvasRef.current;
    const host = sectionRef.current;
    if (!cv || !host) return;
    canvasCtx.current = cv.getContext("2d");
    anim.current.reduce = prefersReducedMotion();
    const refresh = () => {
      palette.current = resolvePalette(host);
      font.current = getComputedStyle(cv).fontFamily || "sans-serif";
      measure();
      if (paint()) kickRef.current();
    };
    palette.current = resolvePalette(host);
    font.current = getComputedStyle(cv).fontFamily || "sans-serif";
    measure();
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    mq?.addEventListener?.("change", refresh);
    const rm = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const onRm = () => (anim.current.reduce = prefersReducedMotion());
    rm?.addEventListener?.("change", onRm);
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    let alive = true;
    // 글꼴(Pretendard 조각)이 도착하면 글자 너비만 다시 재요 (색은 그대로)
    const onFonts = () => {
      if (!alive) return;
      measure();
      if (paint()) kickRef.current();
    };
    fonts?.ready.then(onFonts);
    fonts?.addEventListener?.("loadingdone", onFonts);
    return () => {
      alive = false;
      mq?.removeEventListener?.("change", refresh);
      rm?.removeEventListener?.("change", onRm);
      fonts?.removeEventListener?.("loadingdone", onFonts);
    };
  }, [measure, paint]);

  // 화면 너비 → 캔버스 크기(기기 화소 비율), 전체 보기 배율, 처음 자리(오늘 가운데)
  const initialized = useRef(false);
  useLayoutEffect(() => {
    const el = viewportRef.current;
    const cv = canvasRef.current;
    if (!el || !cv) return;
    const apply = () => {
      const w = el.clientWidth;
      geo.current.w = w;
      const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
      dprRef.current = dpr;
      const bw = Math.round(w * dpr);
      const bh = Math.round(CANVAS_H * dpr);
      if (cv.width !== bw || cv.height !== bh) {
        cv.width = bw;
        cv.height = bh;
      }
      const v = view.current;
      if (!initialized.current && w > 0) {
        initialized.current = true;
        anim.current.introT0 = performance.now();
        v.px = v.tpx = DEFAULT_PX;
        const { lo, hi } = bounds(v.px);
        v.sd = v.tsd = Math.min(hi, Math.max(lo, geo.current.todayIndex + 0.5 - w / 2 / v.px));
        v.fx = w / 2;
        if (paint()) kick();
        return;
      } else {
        const px = clampPx(v.tpx);
        const { lo, hi } = bounds(px);
        v.tpx = px;
        v.tsd = Math.min(hi, Math.max(lo, v.tsd));
        v.fx = w / 2;
        kick();
      }
      paint();
    };
    apply();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, [bounds, clampPx, kick, paint]);

  // 데이터가 바뀌면 다시 그려요
  useEffect(() => {
    schedulePaint();
  }, [placed, labelSlots, months, schedulePaint]);

  // 전체 보기에서 나오면 날짜 글을 다시 채워요
  useEffect(() => {
    if (!overview) paint();
  }, [overview, paint]);

  // '오늘'은 지금 배율과 상관없이 늘 처음 기본 배율(DEFAULT_PX)로 돌아가 오늘을 가운데에 둬요
  const goToday = useCallback(() => glideTo(DEFAULT_PX, geo.current.todayIndex + 0.5, 170), [glideTo]);
  const goAll = useCallback(() => glideTo(0, geo.current.totalDays / 2, 170), [glideTo]);

  // 휠: 세로 휠·트랙패드 핀치(ctrl)는 확대·축소, 가로 휠은 옆으로. 끝까지 줄였거나 키웠으면 페이지가 스크롤돼요.
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const v = view.current;
      const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? geo.current.w : 1;
      const dx = e.deltaX * scale;
      const dy = e.deltaY * scale;
      const pinch = e.ctrlKey || e.metaKey;
      if (!pinch && (e.shiftKey || Math.abs(dx) > Math.abs(dy))) {
        // 옆으로 밀기 (트랙패드 두 손가락 가로, shift+휠)
        const d = e.shiftKey && Math.abs(dx) <= Math.abs(dy) ? dy : dx;
        const { lo, hi } = bounds(v.tpx);
        if ((d < 0 && v.tsd <= lo) || (d > 0 && v.tsd >= hi)) return;
        e.preventDefault();
        v.momentum = false;
        v.tsd = Math.min(hi, Math.max(lo, v.tsd + d / v.tpx));
        v.fx = geo.current.w / 2;
        v.tau = prefersReducedMotion() ? 0 : 70;
        kick();
        return;
      }
      const factor = Math.exp(-dy * (pinch ? 0.011 : 0.0022));
      const minP = minPxOf(geo.current.w, geo.current.totalDays);
      if (!pinch && ((factor < 1 && v.tpx <= minP + 1e-6) || (factor > 1 && v.tpx >= MAX_PX))) return;
      e.preventDefault();
      // 트랙패드 핀치는 이벤트가 잘게 자주 와서 빠르게, 마우스 휠은 한 칸이 커서 조금 더 부드럽게 따라가요.
      // (캔버스만 다시 그리니 레이아웃이 더럽지 않아요: 여기서 rect를 읽어도 강제 레이아웃이 없어요)
      zoomTargetAt(factor, e.clientX - el.getBoundingClientRect().left, pinch || Math.abs(dy) < 40 ? 55 : 110);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [bounds, kick, zoomTargetAt]);

  // 끌기(손가락·마우스 공통): 1:1로 따라가고, 놓으면 관성으로 미끄러져요. 끝을 넘으면 고무줄처럼 버텨요.
  const dragState = useRef<{ x: number; y: number; sd0: number; moved: boolean; samples: { t: number; x: number }[] } | null>(null);
  const suppressClick = useRef(false);
  const dragStart = useCallback((x: number, y: number) => {
    const v = view.current;
    v.momentum = false;
    v.dragging = false;
    v.tsd = v.sd;
    v.tpx = v.px;
    dragState.current = { x, y, sd0: v.sd, moved: false, samples: [{ t: performance.now(), x }] };
  }, []);
  /** true면 이 움직임을 타임라인이 가져가요(가로 우세). */
  const dragMove = useCallback(
    (x: number, y: number): boolean => {
      const d = dragState.current;
      if (!d) return false;
      const dx = x - d.x;
      const dy = y - d.y;
      if (!d.moved) {
        if (Math.hypot(dx, dy) < 5) return false;
        if (Math.abs(dy) > Math.abs(dx) * 1.1) {
          dragState.current = null; // 세로 우세: 페이지 스크롤에 맡겨요
          return false;
        }
        d.moved = true;
        d.x = x;
        d.y = y;
        d.sd0 = view.current.sd;
        view.current.dragging = true;
        hoverRef.current = null;
        viewportRef.current?.setAttribute("data-dragging", "");
        viewportRef.current?.setAttribute("data-moving", "");
      }
      const v = view.current;
      const ddx = x - d.x;
      const raw = d.sd0 - ddx / v.px;
      const { lo, hi } = bounds(v.px);
      const span = geo.current.w / v.px;
      v.sd = raw < lo ? lo - rubber(lo - raw, span * 0.12) : raw > hi ? hi + rubber(raw - hi, span * 0.12) : raw;
      v.tsd = v.sd;
      v.vy = rubber(y - d.y);
      v.vyVel = 0;
      const now = performance.now();
      d.samples.push({ t: now, x });
      while (d.samples.length > 2 && now - d.samples[0].t > 90) d.samples.shift();
      schedulePaint();
      return true;
    },
    [bounds, schedulePaint],
  );
  const dragEnd = useCallback(() => {
    const d = dragState.current;
    dragState.current = null;
    const v = view.current;
    viewportRef.current?.removeAttribute("data-dragging");
    if (!d || !d.moved) {
      v.dragging = false;
      if (v.raf === null) viewportRef.current?.removeAttribute("data-moving");
      return;
    }
    suppressClick.current = true;
    setTimeout(() => (suppressClick.current = false), 0);
    v.dragging = false;
    const a = d.samples[0];
    const b = d.samples[d.samples.length - 1];
    const span = b.t - a.t;
    const velPx = span > 8 && performance.now() - b.t < 60 ? (b.x - a.x) / span : 0; // px/ms
    const { lo, hi } = bounds(v.px);
    v.fx = geo.current.w / 2;
    if (!prefersReducedMotion() && Math.abs(velPx) > 0.08 && v.sd >= lo && v.sd <= hi) {
      v.vel = -velPx / v.px;
      v.momentum = true;
    } else {
      v.tsd = Math.min(hi, Math.max(lo, v.sd));
      v.tpx = v.px;
      v.tau = prefersReducedMotion() ? 0 : 140;
    }
    kick();
  }, [bounds, kick]);

  // 터치: 한 손가락은 끌기(가로 우세일 때만 가져가요), 두 손가락은 핀치(가운데 날짜가 손가락 사이에 머물러요)
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    let pinch: { d0: number; p0: number; day: number; left: number } | null = null;
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const midX = (t: TouchList, left: number) => (t[0].clientX + t[1].clientX) / 2 - left;
    const onStart = (e: TouchEvent) => {
      const v = view.current;
      if (e.touches.length >= 2) {
        dragState.current = null;
        v.momentum = false;
        v.dragging = true;
        // 화면 왼쪽 끝은 핀치를 시작할 때 한 번만 재요 (움직이는 동안 레이아웃을 읽지 않게)
        const left = el.getBoundingClientRect().left;
        const m = midX(e.touches, left);
        el.setAttribute("data-moving", "");
        pinch = { d0: Math.max(1, dist(e.touches)), p0: v.px, day: v.sd + m / v.px, left };
      } else if (e.touches.length === 1) {
        dragStart(e.touches[0].clientX, e.touches[0].clientY);
      }
    };
    const onMove = (e: TouchEvent) => {
      const v = view.current;
      if (pinch && e.touches.length >= 2) {
        e.preventDefault();
        const minP = minPxOf(geo.current.w, geo.current.totalDays);
        const raw = (pinch.p0 * dist(e.touches)) / pinch.d0;
        // 한계를 넘으면 살짝만 더 줄고 늘어요 (놓으면 돌아와요)
        const px =
          raw < minP ? minP * Math.exp(-rubber(Math.log(minP / raw), 0.15)) : raw > MAX_PX ? MAX_PX * Math.exp(rubber(Math.log(raw / MAX_PX), 0.15)) : raw;
        const m = midX(e.touches, pinch.left);
        v.px = v.tpx = px;
        v.sd = v.tsd = pinch.day - m / px;
        v.fx = m;
        schedulePaint();
        return;
      }
      if (e.touches.length === 1 && dragMove(e.touches[0].clientX, e.touches[0].clientY)) e.preventDefault();
    };
    const onEnd = (e: TouchEvent) => {
      const v = view.current;
      if (pinch && e.touches.length < 2) {
        pinch = null;
        v.dragging = false;
        const px = clampPx(v.px);
        const fd = v.sd + v.fx / v.px;
        const { lo, hi } = bounds(px);
        v.tpx = px;
        v.tsd = Math.min(hi, Math.max(lo, fd - v.fx / px));
        v.tau = prefersReducedMotion() ? 0 : 140;
        kick();
        if (e.touches.length === 1) dragStart(e.touches[0].clientX, e.touches[0].clientY);
        return;
      }
      if (e.touches.length === 0) dragEnd();
    };
    // iOS Safari: 페이지 전체 확대 막기
    const onGesture = (e: Event) => e.preventDefault();
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd, { passive: true });
    el.addEventListener("touchcancel", onEnd, { passive: true });
    el.addEventListener("gesturestart", onGesture);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
      el.removeEventListener("gesturestart", onGesture);
    };
  }, [bounds, clampPx, dragEnd, dragMove, dragStart, kick, schedulePaint]);

  /** 캔버스 위 한 점에 있는 일정 (이름표 → 점·마디 순, 위에 그린 것부터) */
  const hitAt = useCallback((x: number, y: number, slop: number): DrawNode | null => {
    const yy = y - view.current.vy;
    const nodes = scene.current.nodes;
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      if (!n.drawn) continue;
      if (n.la >= 0.5 && n.slot >= 0 && x >= n.lx - 2 && x <= n.lx + n.labelW + 2 && yy >= n.ly - 3 && yy <= n.ly + 17) return n;
    }
    let best: DrawNode | null = null;
    let bestD = Infinity;
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      if (!n.drawn || n.a < 0.5 || Math.abs(yy - LINE_Y) > slop) continue;
      const d = x < n.hx0 ? n.hx0 - x : x > n.hx1 ? x - n.hx1 : 0;
      if (d <= slop && d < bestD) {
        best = n;
        bestD = d;
      }
    }
    return best;
  }, []);

  const lastPointer = useRef("mouse");
  const localPoint = (e: { clientX: number; clientY: number }) => {
    const r = viewportRef.current?.getBoundingClientRect();
    return r ? { x: e.clientX - r.left, y: e.clientY - r.top } : null;
  };
  const setHover = (id: string | null) => {
    if (hoverRef.current === id) return;
    hoverRef.current = id;
    const el = viewportRef.current;
    if (el) el.style.cursor = id ? "pointer" : "";
    schedulePaint();
  };

  // 마우스로 끌기
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    lastPointer.current = e.pointerType;
    if (e.pointerType !== "mouse" || e.button !== 0) return;
    dragStart(e.clientX, e.clientY);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    if (!dragState.current) {
      // 올림: 버튼을 누르지 않고 지나갈 때만 (프레임마다가 아니라 이벤트마다, 그리기는 한 프레임에 모아요)
      if (e.buttons === 0 && !view.current.dragging) {
        const p = localPoint(e);
        setHover(p ? (hitAt(p.x, p.y, 7)?.e.id ?? null) : null);
      }
      return;
    }
    const wasMoved = dragState.current.moved;
    if (dragMove(e.clientX, e.clientY) && !wasMoved) {
      setHover(null);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse") return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    dragEnd();
  };
  const onClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressClick.current) return;
    const p = localPoint(e);
    if (!p) return;
    const n = hitAt(p.x, p.y, lastPointer.current === "mouse" ? 7 : 14);
    // 일정을 누르면 고르고(다시 누르면 풀고), 빈 곳을 누르면 고른 것을 풀어요 (끌기·핀치 뒤 손 뗀 건 위에서 걸러요)
    if (n) select(n.e, false);
    else setSelectedId(null);
  };

  // 일정을 고른 동안: 상세 카드 바깥 빈 곳을 누르면 고른 것을 풀어요.
  // 타임라인 안은 위 onClick이, 단추·링크·입력칸 같은 다른 조작은 그대로 두고 건너뛰어요.
  const detailRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!selectedId) return;
    const onDocClick = (e: MouseEvent) => {
      const t = e.target;
      if (!(t instanceof Element)) return;
      if (viewportRef.current?.contains(t) || detailRef.current?.contains(t)) return;
      if (t.closest("a, button, input, select, textarea, label, summary, [role='button'], [contenteditable='true']")) return;
      setSelectedId(null);
    };
    document.addEventListener("click", onDocClick);
    return () => document.removeEventListener("click", onDocClick);
  }, [selectedId]);

  const svcPct = (d: number) => (svc ? Math.min(100, Math.max(0, ((d - svc.e0) / (svc.e1 - svc.e0)) * 100)) : 0);
  // 복무 그래프 눈금: 분기마다 (1월은 조금 길게)
  const svcMonths = svc ? months.filter((m) => m.index > svc.e0 && m.index < svc.e1 && (m.month - 1) % 3 === 0) : [];

  const select = (e: HomeTimelineEvent, scroll: boolean) => {
    if (suppressClick.current) return;
    setSelectedId((cur) => (cur === e.id && !scroll ? null : e.id));
    if (scroll) {
      const center = diffDays(data.from, e.start) + (diffDays(e.start, e.end) + 1) / 2;
      glideTo(overview ? DEFAULT_PX : Math.max(view.current.tpx, 8), center, 170);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const v = view.current;
    const w = geo.current.w;
    const step = e.shiftKey ? 7 : 1;
    if (e.key === "ArrowRight") glideTo(v.tpx, v.tsd + w / 2 / v.tpx + step, 90);
    else if (e.key === "ArrowLeft") glideTo(v.tpx, v.tsd + w / 2 / v.tpx - step, 90);
    else if (e.key === "+" || e.key === "=") zoomTargetAt(1.4, w / 2, 120);
    else if (e.key === "-" || e.key === "_") zoomTargetAt(1 / 1.4, w / 2, 120);
    else if (e.key === "Home" || e.key.toLowerCase() === "t") goToday();
    else if (e.key.toLowerCase() === "a") goAll();
    else return;
    e.preventDefault();
  };

  const todayD = todayIndex + 0.5;

  /** 키보드로 일정에 들어오면 그 일정이 보이게 옮기고 캔버스에 초점 테두리를 그려요 */
  const focusNode = (id: string | null) => {
    focusRef.current = id;
    const n = id ? scene.current.nodes.find((x) => x.e.id === id) : null;
    if (n) {
      const v = view.current;
      const center = n.d0 + n.len / 2;
      const x = (center - v.tsd) * v.tpx;
      const needPx = n.slot >= 0 ? Math.min(MAX_PX, n.labelPx * 1.2) : v.tpx;
      if (x < 40 || x > geo.current.w - 40 || v.tpx < needPx) glideTo(Math.max(v.tpx, needPx), center, 170);
    }
    schedulePaint();
  };

  return (
    <section ref={sectionRef} aria-label="다가오는 일정 타임라인" className="min-w-0" data-testid="home-timeline" data-overview={overview || undefined}>
      {/* 한 판: 위는 확대해 보는 타임라인, 아래는 복무 전체 그래프(미니맵)와 복무율 숫자 */}
      <div className="tl-panel">
        <div className="tl-panel__head flex items-center justify-between gap-3">
          <p className="tl-readout tabular min-w-0 truncate text-[24px] leading-8 font-bold tracking-[-0.05em] sm:text-[28px]" aria-live="polite">
            {overview && service ? (
              <span key="overview" className="state-pop inline-flex items-baseline gap-2" data-testid="timeline-progress">
                <span className="text-[15px] font-bold tracking-[-0.02em] text-muted-foreground">복무율</span>
                <span>
                  {service.progressPercent.toFixed(1)}
                  <span className="ml-0.5 text-[16px] font-bold">%</span>
                </span>
              </span>
            ) : (
              <span key="date" ref={readoutRef} className="inline-flex items-baseline gap-2">
                <span>{shortDate(today)}</span>
                <span className="text-[13px] font-semibold tracking-[-0.01em] text-muted-foreground sm:text-[14px]">오늘</span>
              </span>
            )}
          </p>
          <div className="flex shrink-0 items-center gap-1" role="group" aria-label="타임라인 보기">
            <button type="button" className="tl-ctrl" onClick={goToday}>
              오늘
            </button>
            <button type="button" className="tl-ctrl" onClick={goAll} aria-pressed={overview}>
              전체
            </button>
          </div>
        </div>

        <div className="relative mt-2">
          {/* 가운데 기준선 (스크럽 위치) */}
          <span aria-hidden="true" className="tl-center pointer-events-none absolute inset-y-3 left-1/2 z-20 w-px -translate-x-1/2 bg-foreground/15" />
          <div
            ref={viewportRef}
            role="region"
            aria-label="일정 타임라인. 좌우 화살표로 이동, +/−로 확대·축소, T로 오늘, A로 전체"
            tabIndex={0}
            className="tl-scroller relative overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            style={{ height: CANVAS_H }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerLeave={(e) => e.pointerType === "mouse" && setHover(null)}
            onClick={onClick}
            onKeyDown={onKeyDown}
          >
            {/* 줄·달 눈금·이정표·일정은 모두 이 캔버스 한 장에 그려요 (프레임마다 DOM 스타일 계산 없음) */}
            <canvas ref={canvasRef} aria-hidden="true" className="tl-canvas" data-testid="timeline-canvas" />
            {/* 오늘 점: 반짝임 때문에 DOM 하나로 두고 transform만 옮겨요 */}
            <span ref={todayDotRef} aria-hidden="true" className="tl-today tl-today-dot" />
          </div>
          {/* 화면 읽기·키보드용: 캔버스에 그린 일정과 이정표를 보이지 않는 목록으로도 둬요 (Tab으로 고르면 그 일정으로 옮겨요) */}
          <ul className="sr-only" aria-label="타임라인 일정">
            {placed.map(({ e }) => (
              <li key={e.id}>
                <button
                  type="button"
                  className="tl-node"
                  data-id={e.id}
                  data-lane={e.lane}
                  data-merged={e.parts ? e.parts.length : undefined}
                  aria-pressed={e.id === selectedId}
                  onFocus={() => focusNode(e.id)}
                  onBlur={() => focusNode(null)}
                  onClick={() => select(e, false)}
                >
                  {`${LANE_LABEL[e.lane]} ${e.title}, ${rangeLabel(e)}, ${relativeLabel(e, today)}`}
                </button>
              </li>
            ))}
            {data.milestones.map((m) => (
              <li key={m.id} className="tl-milestone">
                <span>{m.kind === "discharge" ? "전역" : m.label}</span> {shortDate(m.date)}
              </li>
            ))}
          </ul>
        </div>

        {/* 아래: 복무 전체 그래프. 위와 같은 선·오늘 점·이정표 마름모에 진급 이름을 달아요.
            위가 '전체'(복무 전체가 한눈에)가 되면 겹치지 않게 부드럽게 접혀요 */}
        <div className="tl-foot" data-testid="service-overview">
          <div className="tl-foot__inner">
            {service && svc && (
              <div className="tl-mini" data-testid="timeline-overview">
                <div
                  className="tl-mini__track"
                  role="progressbar"
                  aria-label="복무율"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(service.progressPercent * 10) / 10}
                >
                  <span aria-hidden="true" className="tl-mini__future" />
                  <span aria-hidden="true" className="tl-mini__past" style={{ width: `${svcPct(todayD)}%` }} />
                  {svcMonths.map((m) => (
                    <span key={m.iso} aria-hidden="true" className={cn("tl-mini__tick", m.month === 1 && "is-year")} style={{ left: `${svcPct(m.index)}%` }} />
                  ))}
                  {data.milestones.map((m) => {
                    const pct = svcPct(diffDays(data.from, m.date) + 0.5);
                    return (
                      <span
                        key={m.id}
                        className={cn("tl-mini__milestone", m.date <= today && "is-past", pct < 6 ? "is-start" : pct > 94 && "is-end")}
                        style={{ left: `${pct}%` }}
                        data-kind={m.kind}
                      >
                        <span aria-hidden="true" className="tl-mini__mark" />
                        <span className="tl-mini__label">{milestoneShort(m)}</span>
                      </span>
                    );
                  })}
                  <span aria-hidden="true" className="tl-mini__today tl-today-dot" style={{ left: `${svcPct(todayD)}%` }} />
                </div>
              </div>
            )}

            {between}
          </div>
        </div>
      </div>

      {/* 고른 일정 / 가까운 일정 */}
      <div className="mt-5 min-h-[4.25rem]">
        {selected ? (
          <div ref={detailRef} key={selected.id} className="state-pop flex items-center gap-3 border-l-2 py-1 pl-3" style={{ borderColor: LANE_COLOR[selected.lane] }}>
            <div className="min-w-0 flex-1">
              <p className="eyebrow">
                {LANE_LABEL[selected.lane]}
                {selected.tentative && " · 예정"}
                {selected.parts && ` · ${selected.parts.length}개 이어서`}
              </p>
              <p className="mt-0.5 truncate text-[16px] font-bold tracking-[-0.02em]">{selected.title}</p>
              <p className="tabular mt-0.5 truncate text-[12.5px] text-faint">{rangeLabel(selected)}</p>
              {selected.parts && (
                <ul className="mt-1.5 flex flex-col gap-0.5" aria-label="붙여 쓴 출타" data-testid="timeline-merged-parts">
                  {selected.parts.map((p) => (
                    <li key={p.id} className="tabular flex min-w-0 items-baseline gap-1.5 text-[12px] text-muted-foreground">
                      <span className="max-w-[9rem] truncate font-semibold text-foreground">{p.title}</span>
                      <span className="truncate">{p.start === p.end ? tinyDate(p.start) : `${tinyDate(p.start)} – ${tinyDate(p.end)}`}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <span className="tabular shrink-0 self-end pb-0.5 text-[12px] font-semibold text-muted-foreground">{relativeLabel(selected, today)}</span>
            <Link
              href={selected.href}
              className="press inline-flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              aria-label={`${selected.title} 기록 보기`}
            >
              <ArrowUpRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        ) : upcoming.length > 0 ? (
          <div>
            <p className="eyebrow">가까운 일정</p>
            <ul className="mt-2 flex gap-4 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {upcoming.map((e, i) => (
                <li key={e.id} className="list-item-enter shrink-0" style={{ "--i": i } as CSSProperties}>
                  <button
                    type="button"
                    onClick={() => select(e, true)}
                    className="press group flex items-baseline gap-1.5 rounded-sm py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span aria-hidden="true" className="size-1.5 shrink-0 translate-y-[-1px] self-center rounded-full" style={{ background: LANE_COLOR[e.lane] }} />
                    <span className="max-w-[8.5rem] truncate text-[13px] font-bold group-hover:underline group-hover:underline-offset-4">{e.title}</span>
                    <span className="tabular text-[11.5px] text-muted-foreground">{relativeLabel(e, today)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="flex flex-wrap items-center gap-x-3 py-3 text-[13px] text-faint">
            <span>앞으로 잡힌 일정이 없어요</span>
            <Link href="/leave" className="font-medium text-foreground underline-offset-4 hover:underline">
              + 출타
            </Link>
            <Link href="/duty" className="font-medium text-foreground underline-offset-4 hover:underline">
              + 근무
            </Link>
          </p>
        )}
      </div>
    </section>
  );
}
