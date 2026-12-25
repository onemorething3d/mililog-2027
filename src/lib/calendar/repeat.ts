/**
 * 일정 폼의 "반복" 설정 ↔ RRULE 문자열.
 * 화면에서 고를 수 있는 단순한 규칙(매일·매주(요일)·매월·매년, 간격, 끝: 계속·날짜·횟수)만 만들고,
 * 그보다 복잡한 가져온 규칙(BYMONTHDAY·BYMONTH·`2MO` 같은 서수 요일 등)은 `custom`으로 두어 그대로 지켜요.
 */
import { addDays, parseISODate, type ISODate } from "@/lib/military";
import { parseRRule, type Freq } from "./recurrence";
import { kstDateOf, parseInstant } from "./time";

export type RepeatFreq = "none" | Freq;
export type RepeatEnd = "never" | "until" | "count";

export interface RepeatForm {
  freq: RepeatFreq;
  /** 1 이상 */
  interval: number;
  /** 매주일 때 요일 (0=일 … 6=토) */
  weekdays: number[];
  end: RepeatEnd;
  /** end = until 일 때 마지막 날 (한국 날짜, 그날 포함) */
  until: ISODate;
  /** end = count 일 때 횟수 */
  count: number;
}

const WEEKDAY_CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;
export const WEEKDAY_SHORT = ["일", "월", "화", "수", "목", "금", "토"] as const;

export function weekdayOfISO(date: ISODate): number {
  const { year, month, day } = parseISODate(date);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function defaultRepeat(startDate: ISODate): RepeatForm {
  return { freq: "none", interval: 1, weekdays: [weekdayOfISO(startDate)], end: "never", until: addDays(startDate, 30), count: 10 };
}

/**
 * 저장된 RRULE → 폼 값. 반복 없음이면 `freq: "none"`, 폼으로 나타낼 수 없는 규칙이면 "custom".
 */
export function repeatFromRule(rule: string | null | undefined, startDate: ISODate): RepeatForm | "custom" {
  const base = defaultRepeat(startDate);
  if (!rule) return base;
  const r = parseRRule(rule);
  if (!r) return "custom";
  if (r.byMonthDay.length > 0 || r.byMonth.length > 0) return "custom";
  if (r.byDay.some((d) => d.ordinal !== 0)) return "custom";
  if (r.byDay.length > 0 && r.freq !== "WEEKLY") return "custom";
  if (r.count !== null && r.until !== null) return "custom";
  return {
    ...base,
    freq: r.freq,
    interval: r.interval,
    weekdays: r.freq === "WEEKLY" && r.byDay.length > 0 ? [...new Set(r.byDay.map((d) => d.weekday))].sort() : base.weekdays,
    end: r.count !== null ? "count" : r.until !== null ? "until" : "never",
    until: r.until !== null ? kstDateOf(r.until) : base.until,
    count: r.count ?? base.count,
  };
}

/** "2027-01-31" → 한국 시각 그날 23:59:59를 UTC로 쓴 UNTIL ("20270131T145959Z") */
function untilStamp(date: ISODate): string {
  const ms = parseInstant(`${addDays(date, 1)}T00:00:00+09:00`) - 1000;
  return new Date(ms)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

/** 폼 값 → RRULE (반복 없음이면 null) */
export function buildRRule(form: RepeatForm, startDate: ISODate): string | null {
  if (form.freq === "none") return null;
  const parts = [`FREQ=${form.freq}`];
  const interval = Math.max(1, Math.trunc(form.interval) || 1);
  if (interval > 1) parts.push(`INTERVAL=${interval}`);
  if (form.freq === "WEEKLY") {
    const days = form.weekdays.length > 0 ? [...new Set(form.weekdays)].sort() : [weekdayOfISO(startDate)];
    parts.push(`BYDAY=${days.map((d) => WEEKDAY_CODES[d]).join(",")}`);
  }
  if (form.end === "count") parts.push(`COUNT=${Math.max(1, Math.trunc(form.count) || 1)}`);
  else if (form.end === "until") parts.push(`UNTIL=${untilStamp(form.until < startDate ? startDate : form.until)}`);
  return parts.join(";");
}

const FREQ_UNIT: Record<Freq, string> = { DAILY: "일", WEEKLY: "주", MONTHLY: "개월", YEARLY: "년" };
const FREQ_EVERY: Record<Freq, string> = { DAILY: "매일", WEEKLY: "매주", MONTHLY: "매월", YEARLY: "매년" };

/** 사람이 읽는 요약: "매주 화·목 · 2027. 1. 31.까지" */
export function describeRepeat(form: RepeatForm): string {
  if (form.freq === "none") return "반복 안 함";
  const every = form.interval > 1 ? `${form.interval}${FREQ_UNIT[form.freq]}마다` : FREQ_EVERY[form.freq];
  const days =
    form.freq === "WEEKLY"
      ? ` ${[...form.weekdays]
          .sort()
          .map((d) => WEEKDAY_SHORT[d])
          .join("·")}`
      : "";
  const { year, month, day } = form.end === "until" ? parseISODate(form.until) : { year: 0, month: 0, day: 0 };
  const end = form.end === "count" ? ` · ${form.count}회` : form.end === "until" ? ` · ${year}. ${month}. ${day}.까지` : "";
  return `${every}${days}${end}`;
}
