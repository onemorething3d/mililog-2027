/**
 * 캘린더용 시간 유틸.
 *
 * 밀리로그는 일정 시각을 한국 시간 오프셋이 붙은 ISO 문자열(`2026-03-01T09:00:00+09:00`)로 저장해요.
 * 종일 일정은 한국 자정(`T00:00:00+09:00`)으로 시작하고, 끝(`endAt`)은 .ics처럼 "다음 날 자정"(배타적)이에요.
 * 한국은 서머타임이 없어서 KST 계산은 고정 +9시간으로 충분해요.
 */
import { diffDays, formatISODate, type ISODate } from "@/lib/military";

export const KST_TZ = "Asia/Seoul";
const KST_OFFSET_MS = 9 * 3_600_000;

/** Windows·Outlook식 시간대 이름 → IANA */
const TZ_ALIASES: Record<string, string> = {
  "korea standard time": KST_TZ,
  kst: KST_TZ,
  "asia/seoul": KST_TZ,
  "tokyo standard time": "Asia/Tokyo",
  utc: "UTC",
  gmt: "UTC",
  "coordinated universal time": "UTC",
};

/** TZID 값을 IANA 이름으로 정리해요. 모르면 null. */
export function normalizeTimeZone(tzid: string | null | undefined): string | null {
  if (!tzid) return null;
  let tz = tzid.trim().replace(/^"|"$/g, "");
  // 일부 내보내기 도구는 "/Asia/Seoul" 또는 "/mozilla.org/.../Asia/Seoul" 형태로 써요.
  const m = /([A-Za-z_]+\/[A-Za-z_+-]+(?:\/[A-Za-z_+-]+)?)$/.exec(tz);
  const alias = TZ_ALIASES[tz.toLowerCase()];
  if (alias) return alias;
  if (m) tz = m[1];
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return null;
  }
}

/** 해당 시각(UTC ms)에서 시간대의 UTC 오프셋(ms) */
function zoneOffsetMs(utcMs: number, timeZone: string): number {
  if (timeZone === KST_TZ) return KST_OFFSET_MS;
  if (timeZone === "UTC") return 0;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

export interface LocalDateTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

/** 시간대의 벽시계 시각 → UTC ms. 시간대를 모르면 한국 시간으로 봐요. */
export function zonedToUtcMs(local: LocalDateTime, timeZone: string | null): number {
  const tz = timeZone ?? KST_TZ;
  const guess = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
  let offset = zoneOffsetMs(guess, tz);
  const second = zoneOffsetMs(guess - offset, tz);
  if (second !== offset) offset = second;
  return guess - offset;
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

/** UTC ms → `YYYY-MM-DDTHH:mm:ss+09:00` */
export function toKstISO(utcMs: number): string {
  const d = new Date(utcMs + KST_OFFSET_MS);
  return (
    `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}+09:00`
  );
}

/** 한국 날짜의 자정 */
export function kstMidnightISO(date: ISODate): string {
  return `${date}T00:00:00+09:00`;
}

export function parseInstant(iso: string): number {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) throw new RangeError(`잘못된 시각이에요: ${iso}`);
  return ms;
}

/** 시각의 한국 날짜 */
export function kstDateOf(iso: string | number): ISODate {
  const ms = typeof iso === "number" ? iso : parseInstant(iso);
  const d = new Date(ms + KST_OFFSET_MS);
  return formatISODate({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
}

/** 시각의 한국 시:분 (`09:30`) */
export function kstTimeOf(iso: string | number): string {
  const ms = typeof iso === "number" ? iso : parseInstant(iso);
  const d = new Date(ms + KST_OFFSET_MS);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** 한국 날짜 + `HH:mm` → ISO */
export function kstDateTimeISO(date: ISODate, time: string): string {
  const [h, m] = time.split(":").map(Number);
  return `${date}T${pad(h || 0)}:${pad(m || 0)}:00+09:00`;
}

/**
 * 일정이 걸친 한국 날짜 (처음, 마지막 — 포함).
 * 종일 일정의 끝은 배타적이고, 시간 일정이 자정에 끝나면 그 날은 빼요.
 */
export function eventDateSpan(ev: { allDay: boolean; startAt: string; endAt: string | null }): {
  first: ISODate;
  last: ISODate;
} {
  const first = kstDateOf(ev.startAt);
  if (!ev.endAt) return { first, last: first };
  const endMs = parseInstant(ev.endAt);
  if (endMs <= parseInstant(ev.startAt)) return { first, last: first };
  // 끝이 배타적이므로 1ms 전의 날짜가 마지막 날이에요.
  const last = kstDateOf(endMs - 1);
  return { first, last: last < first ? first : last };
}

/** 두 날짜 사이 날짜 수 (포함) */
export function inclusiveDays(first: ISODate, last: ISODate): number {
  return Math.max(0, diffDays(first, last) + 1);
}
