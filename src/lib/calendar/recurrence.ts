/**
 * RRULE(RFC 5545) 반복 일정을 날짜 범위 안의 회차로 펼쳐요.
 *
 * 지원: FREQ=DAILY·WEEKLY·MONTHLY·YEARLY, INTERVAL, COUNT, UNTIL, BYDAY(주간 요일, 월간 `2MO`·`-1FR`),
 * BYMONTHDAY(음수 포함), BYMONTH, EXDATE. 시각은 한국 시간 기준 벽시계로 반복해요(서머타임 없음).
 * 지원하지 않는 규칙(BYSETPOS 등)은 무시하고 가능한 만큼 펼쳐요.
 */
import { addDays, daysInMonth, diffDays, formatISODate, parseISODate, type ISODate } from "@/lib/military";
import { parseIcsDate } from "./ics-parse";
import { kstDateOf, parseInstant, toKstISO } from "./time";

export type Freq = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;

export interface RRule {
  freq: Freq;
  interval: number;
  count: number | null;
  /** UNTIL 시각 (UTC ms) */
  until: number | null;
  /** 요일(0=일) + 서수(월간 `2MO` → 2, 없으면 0) */
  byDay: { weekday: number; ordinal: number }[];
  byMonthDay: number[];
  byMonth: number[];
}

export function parseRRule(rule: string): RRule | null {
  const parts = Object.fromEntries(
    rule
      .replace(/^RRULE:/i, "")
      .split(";")
      .map((p) => p.split("="))
      .filter((kv) => kv.length === 2)
      .map(([k, v]) => [k.trim().toUpperCase(), v.trim()]),
  ) as Record<string, string>;
  const freq = parts.FREQ?.toUpperCase();
  if (freq !== "DAILY" && freq !== "WEEKLY" && freq !== "MONTHLY" && freq !== "YEARLY") return null;
  const interval = Math.max(1, Number(parts.INTERVAL ?? 1) || 1);
  const count = parts.COUNT ? Math.max(0, Number(parts.COUNT) || 0) : null;
  const untilValue = parts.UNTIL ? parseIcsDate(parts.UNTIL, {}, null) : null;
  // 날짜만 있는 UNTIL은 그날 끝까지 포함해요.
  const until = untilValue
    ? untilValue.dateOnly
      ? parseInstant(`${addDays(untilValue.date, 1)}T00:00:00+09:00`) - 1
      : parseInstant(untilValue.iso)
    : null;
  const byDay = (parts.BYDAY ?? "")
    .split(",")
    .map((s) => /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/i.exec(s.trim()))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ weekday: WEEKDAYS.indexOf(m[2].toUpperCase() as (typeof WEEKDAYS)[number]), ordinal: Number(m[1] ?? 0) }));
  const nums = (s: string | undefined) =>
    (s ?? "")
      .split(",")
      .map((x) => Number(x))
      .filter((n) => Number.isInteger(n) && n !== 0);
  return { freq, interval, count, until, byDay, byMonthDay: nums(parts.BYMONTHDAY), byMonth: nums(parts.BYMONTH) };
}

const weekdayOf = (date: ISODate) => {
  const { year, month, day } = parseISODate(date);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
};

/** 그 달에서 규칙에 맞는 날짜들 (오름차순) */
function monthDates(year: number, month: number, rule: RRule, startDay: number): ISODate[] {
  const dim = daysInMonth(year, month);
  const days = new Set<number>();
  if (rule.byDay.length > 0) {
    for (const { weekday, ordinal } of rule.byDay) {
      const matches: number[] = [];
      for (let d = 1; d <= dim; d++) {
        if (new Date(Date.UTC(year, month - 1, d)).getUTCDay() === weekday) matches.push(d);
      }
      if (ordinal === 0) matches.forEach((d) => days.add(d));
      else {
        const d = ordinal > 0 ? matches[ordinal - 1] : matches[matches.length + ordinal];
        if (d) days.add(d);
      }
    }
    if (rule.byMonthDay.length > 0) {
      const allowed = new Set(rule.byMonthDay.map((n) => (n > 0 ? n : dim + n + 1)));
      for (const d of [...days]) if (!allowed.has(d)) days.delete(d);
    }
  } else if (rule.byMonthDay.length > 0) {
    for (const n of rule.byMonthDay) {
      const d = n > 0 ? n : dim + n + 1;
      if (d >= 1 && d <= dim) days.add(d);
    }
  } else if (startDay <= dim) {
    days.add(startDay); // 31일 반복은 31일이 없는 달을 건너뛰어요(RFC 5545).
  }
  return [...days].sort((a, b) => a - b).map((day) => formatISODate({ year, month, day }));
}

/** 반복 주기 k번째의 후보 날짜들 */
function periodDates(rule: RRule, start: ISODate, k: number): ISODate[] {
  const s = parseISODate(start);
  switch (rule.freq) {
    case "DAILY":
      return [addDays(start, k * rule.interval)];
    case "WEEKLY": {
      // 주 시작은 월요일(WKST=MO)
      const mondayOffset = (weekdayOf(start) + 6) % 7;
      const weekStart = addDays(start, -mondayOffset + k * rule.interval * 7);
      const wds = rule.byDay.length > 0 ? rule.byDay.map((b) => b.weekday) : [weekdayOf(start)];
      return [...new Set(wds)].map((wd) => addDays(weekStart, (wd + 6) % 7)).sort();
    }
    case "MONTHLY": {
      const index = s.year * 12 + (s.month - 1) + k * rule.interval;
      return monthDates(Math.floor(index / 12), (index % 12) + 1, rule, s.day);
    }
    case "YEARLY": {
      const year = s.year + k * rule.interval;
      const months = rule.byMonth.length > 0 ? [...rule.byMonth].sort((a, b) => a - b) : [s.month];
      return months.flatMap((m) =>
        rule.byDay.length > 0 || rule.byMonthDay.length > 0
          ? monthDates(year, m, rule, s.day)
          : s.day <= daysInMonth(year, m)
            ? [formatISODate({ year, month: m, day: s.day })]
            : [],
      );
    }
  }
}

export interface Recurring {
  startAt: string;
  endAt: string | null;
  recurrenceRule: string | null;
  exdates?: string[];
}

export interface Occurrence {
  startAt: string;
  endAt: string | null;
}

const MAX_PERIODS = 5000;

/**
 * 범위 [from, to] (한국 날짜, 포함)에 시작하거나 걸치는 회차들.
 * 반복이 없으면 원래 일정 하나(범위에 걸칠 때만)를 돌려줘요.
 */
export function expandOccurrences(ev: Recurring, from: ISODate, to: ISODate): Occurrence[] {
  const startMs = parseInstant(ev.startAt);
  const durationMs = ev.endAt ? Math.max(0, parseInstant(ev.endAt) - startMs) : null;
  const overlaps = (occStartMs: number) => {
    const firstDay = kstDateOf(occStartMs);
    const lastDay = durationMs ? kstDateOf(occStartMs + durationMs - 1) : firstDay;
    return firstDay <= to && lastDay >= from;
  };
  const make = (ms: number): Occurrence => ({
    startAt: shiftIso(ev.startAt, ms - startMs),
    endAt: durationMs === null ? null : shiftIso(ev.startAt, ms - startMs + durationMs),
  });

  const rule = ev.recurrenceRule ? parseRRule(ev.recurrenceRule) : null;
  if (!rule) return overlaps(startMs) ? [{ startAt: ev.startAt, endAt: ev.endAt }] : [];

  const exset = new Set((ev.exdates ?? []).map((x) => parseInstant(x)));
  const startDate = kstDateOf(startMs);
  const timeOfDayMs = startMs - parseInstant(`${startDate}T00:00:00+09:00`);
  // 범위 시작보다 일정 길이만큼 앞에서 시작한 회차도 걸칠 수 있어요.
  const spanDays = durationMs ? Math.ceil(durationMs / 86_400_000) : 0;
  const earliest = addDays(from, -spanDays);

  const out: Occurrence[] = [];
  let generated = 0;
  for (let k = 0; k < MAX_PERIODS; k++) {
    const dates = periodDates(rule, startDate, k);
    if (dates.length === 0) {
      // 빈 주기(예: 31일이 없는 달)도 계속 진행. 범위를 한참 지났으면 멈춰요.
      if (rule.freq !== "DAILY" && k > 0 && periodPastRange(rule, startDate, k, to)) break;
      continue;
    }
    let pastEnd = false;
    for (const date of dates) {
      if (date < startDate) continue;
      const ms = parseInstant(`${date}T00:00:00+09:00`) + timeOfDayMs;
      if (rule.until !== null && ms > rule.until) {
        pastEnd = true;
        break;
      }
      if (rule.count !== null && generated >= rule.count) {
        pastEnd = true;
        break;
      }
      generated++;
      if (date > to) {
        pastEnd = true;
        break;
      }
      if (date < earliest || exset.has(ms)) continue;
      if (overlaps(ms)) out.push(make(ms));
    }
    if (pastEnd) break;
  }
  return out;
}

function periodPastRange(rule: RRule, start: ISODate, k: number, to: ISODate): boolean {
  const s = parseISODate(start);
  const t = parseISODate(to);
  if (rule.freq === "MONTHLY") return s.year * 12 + s.month + k * rule.interval > t.year * 12 + t.month + 1;
  if (rule.freq === "YEARLY") return s.year + k * rule.interval > t.year + 1;
  return diffDays(start, to) < k * rule.interval * 7;
}

/** 같은 +09:00 표기를 유지한 채 ms만큼 옮겨요. */
function shiftIso(iso: string, deltaMs: number): string {
  return toKstISO(parseInstant(iso) + deltaMs);
}
