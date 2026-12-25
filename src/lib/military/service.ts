import {
  addDays,
  addMonthsToYearMonth,
  compareISODate,
  daysInMonth,
  diffCalendarMonths,
  diffDays,
  formatISODate,
  parseISODate,
  type ISODate,
} from "./date";
import { buildPromotionSchedule, rankOn, type PromotionEntry } from "./promotion";
import { rankLabel, type Rank } from "./ranks";
import type { ServiceSettings } from "./settings";

/**
 * 전역일(복무 만료일).
 *
 * 민법 기간 계산(초일 산입, 역에 의한 계산)을 따라요.
 * - 입대일에 복무기간(개월)을 더한 달의 "같은 날 전날"이 만료일이에요.
 *   예) 2026-01-15 입대, 18개월 → 2027-07-14
 * - 그 달에 같은 날이 없으면 그 달 말일이 만료일이에요.
 *   예) 2025-08-31 입대, 18개월 → 2027-02-28
 */
export function dischargeDate(enlistmentDate: ISODate, serviceMonths: number): ISODate {
  const { year, month, day } = parseISODate(enlistmentDate);
  const ym = addMonthsToYearMonth(year, month, serviceMonths);
  const last = daysInMonth(ym.year, ym.month);
  if (day > last) return formatISODate({ ...ym, day: last });
  return addDays(formatISODate({ ...ym, day }), -1);
}

/** D-Day 표기: 남으면 D-n, 당일 D-Day, 지나면 D+n */
export function formatDDay(daysRemaining: number): string {
  if (daysRemaining > 0) return `D-${daysRemaining}`;
  if (daysRemaining === 0) return "D-Day";
  return `D+${-daysRemaining}`;
}

/**
 * 호봉: 계급을 단 달을 1호봉으로 하고 매월 1일마다 1씩 올라요.
 * 예) 상병을 2026-09-01에 달면 9월 1호봉, 10월 2호봉
 */
export function hobongOn(date: ISODate, rankSince: ISODate): number {
  return Math.max(1, diffCalendarMonths(rankSince, date) + 1);
}

export type ServicePhase = "before_enlistment" | "serving" | "discharged";

export interface TimelineItem {
  kind: "enlistment" | "promotion" | "discharge";
  rank?: Rank;
  label: string;
  date: ISODate;
  /** today 기준 남은 일수 (지났으면 음수) */
  daysFromToday: number;
  status: "past" | "current" | "upcoming";
  promotion?: PromotionEntry;
}

export interface ServiceStatus {
  today: ISODate;
  phase: ServicePhase;
  enlistmentDate: ISODate;
  dischargeDate: ISODate;
  /** 입대일~전역일 (양 끝 포함) */
  totalDays: number;
  /** 오늘까지 복무한 날 (양 끝 포함, 0~totalDays) */
  daysServed: number;
  /** 전역일까지 남은 날 (전역일 당일 0) */
  daysRemaining: number;
  dDay: string;
  /** 복무율 0~100 */
  progressPercent: number;
  rank: Rank;
  rankLabel: string;
  rankSince: ISODate;
  hobong: number;
  /** 예) "상병 2호봉" */
  rankDisplay: string;
  nextPromotion: (PromotionEntry & { daysUntil: number; label: string }) | null;
  timeline: TimelineItem[];
  warnings: string[];
}

export function computeServiceStatus(settings: ServiceSettings, today: ISODate): ServiceStatus {
  const schedule = buildPromotionSchedule(settings);
  const enlist = settings.enlistmentDate;
  const discharge = dischargeDate(enlist, settings.serviceMonths);
  const totalDays = diffDays(enlist, discharge) + 1;
  const rawServed = diffDays(enlist, today) + 1;
  const daysServed = Math.min(totalDays, Math.max(0, rawServed));
  const daysRemaining = diffDays(today, discharge);

  const phase: ServicePhase =
    compareISODate(today, enlist) < 0 ? "before_enlistment" : compareISODate(today, discharge) > 0 ? "discharged" : "serving";

  const warnings = [...schedule.warnings];
  const sergeant = schedule.entries.find((e) => e.rank === "sergeant");
  if (sergeant && compareISODate(sergeant.date, discharge) > 0) {
    warnings.push(`병장 진급일(${sergeant.date})이 전역일(${discharge})보다 늦어요.`);
  }

  // 입대 전에는 이병 1호봉 예정으로 보여줘요.
  const effectiveDay = phase === "before_enlistment" ? enlist : today;
  const { rank, since } = rankOn(effectiveDay, settings, schedule);
  const hobong = hobongOn(effectiveDay, since);
  const label = rankLabel(rank);

  const next = schedule.entries.find((e) => compareISODate(e.date, today) > 0) ?? null;

  const timeline: TimelineItem[] = [];
  timeline.push({
    kind: "enlistment",
    rank: "private",
    label: "입대 · 이병",
    date: enlist,
    daysFromToday: diffDays(today, enlist),
    status: "past",
  });
  for (const entry of schedule.entries) {
    timeline.push({
      kind: "promotion",
      rank: entry.rank,
      label: `${rankLabel(entry.rank)} 진급`,
      date: entry.date,
      daysFromToday: diffDays(today, entry.date),
      status: "past",
      promotion: entry,
    });
  }
  timeline.push({
    kind: "discharge",
    label: "전역",
    date: discharge,
    daysFromToday: daysRemaining,
    status: "past",
  });
  // 상태: 오늘 이후 첫 항목이 current(다음 목표), 그 뒤는 upcoming
  let foundNext = false;
  for (const item of timeline) {
    if (compareISODate(item.date, today) > 0 || (item.kind === "discharge" && item.date === today)) {
      item.status = foundNext ? "upcoming" : "current";
      foundNext = true;
    }
  }

  return {
    today,
    phase,
    enlistmentDate: enlist,
    dischargeDate: discharge,
    totalDays,
    daysServed,
    daysRemaining,
    dDay: formatDDay(daysRemaining),
    progressPercent: Math.round((daysServed / totalDays) * 10000) / 100,
    rank,
    rankLabel: label,
    rankSince: since,
    hobong,
    rankDisplay: `${label} ${hobong}호봉`,
    nextPromotion: next
      ? { ...next, daysUntil: diffDays(today, next.date), label: `${rankLabel(next.rank)} 진급` }
      : null,
    timeline,
    warnings,
  };
}
