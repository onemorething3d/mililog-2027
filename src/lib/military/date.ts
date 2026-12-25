/**
 * 시간대 영향을 받지 않는 "날짜만" 계산 유틸.
 *
 * 복무 계산은 모두 `YYYY-MM-DD` 문자열(ISO 날짜)로 주고받고,
 * 내부에서는 UTC 자정 기준 epoch day 로 바꿔서 계산해요.
 * 브라우저 시간대가 달라도 결과가 같아요.
 */

export type ISODate = string; // 'YYYY-MM-DD'

export interface YMD {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
}

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function isValidISODate(value: string): boolean {
  const m = ISO_RE.exec(value);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12) return false;
  return day >= 1 && day <= daysInMonth(year, month);
}

export function parseISODate(value: ISODate): YMD {
  if (!isValidISODate(value)) {
    throw new RangeError(`잘못된 날짜 형식이에요: ${value}`);
  }
  const [y, m, d] = value.split("-").map(Number);
  return { year: y, month: m, day: d };
}

export function formatISODate({ year, month, day }: YMD): ISODate {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  return [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

/** 1970-01-01 부터 며칠째인지 (UTC 기준) */
export function toEpochDay(date: ISODate): number {
  const { year, month, day } = parseISODate(date);
  return Math.round(Date.UTC(year, month - 1, day) / MS_PER_DAY);
}

export function fromEpochDay(epochDay: number): ISODate {
  const d = new Date(epochDay * MS_PER_DAY);
  return formatISODate({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
}

export function addDays(date: ISODate, days: number): ISODate {
  return fromEpochDay(toEpochDay(date) + days);
}

/** b - a (일) */
export function diffDays(a: ISODate, b: ISODate): number {
  return toEpochDay(b) - toEpochDay(a);
}

/** 연·월에 개월 수를 더해요 (일은 다루지 않아요). */
export function addMonthsToYearMonth(year: number, month: number, months: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + months;
  return { year: Math.floor(index / 12), month: (index % 12 + 12) % 12 + 1 };
}

/** 그 달의 1일에서 개월 수를 더한 달의 1일 */
export function firstOfMonthAfter(date: ISODate, months: number): ISODate {
  const { year, month } = parseISODate(date);
  const ym = addMonthsToYearMonth(year, month, months);
  return formatISODate({ ...ym, day: 1 });
}

/**
 * 날짜에 개월 수를 더해요. 그 달에 같은 날이 없으면 말일로 맞춰요.
 * (예: 1월 31일 + 1개월 → 2월 28/29일)
 */
export function addMonthsClamped(date: ISODate, months: number): ISODate {
  const { year, month, day } = parseISODate(date);
  const ym = addMonthsToYearMonth(year, month, months);
  return formatISODate({ ...ym, day: Math.min(day, daysInMonth(ym.year, ym.month)) });
}

/** 두 날짜가 속한 달의 차이 (b의 달 - a의 달) */
export function diffCalendarMonths(a: ISODate, b: ISODate): number {
  const pa = parseISODate(a);
  const pb = parseISODate(b);
  return (pb.year - pa.year) * 12 + (pb.month - pa.month);
}

export function compareISODate(a: ISODate, b: ISODate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function maxISODate(a: ISODate, b: ISODate): ISODate {
  return a >= b ? a : b;
}

/** 지정한 시간대(기본 한국)의 오늘 날짜 */
export function todayISO(now: Date = new Date(), timeZone = "Asia/Seoul"): ISODate {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
