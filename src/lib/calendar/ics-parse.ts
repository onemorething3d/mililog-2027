/**
 * 표준 iCalendar(.ics, RFC 5545) 파서.
 *
 * TimeTree(`timetree-exporter`)·구글 캘린더·애플 캘린더에서 내보낸 파일의 `VEVENT`를 읽어요.
 * - 줄 접기(folding), 텍스트 이스케이프, 속성 매개변수(TZID, VALUE=DATE) 처리
 * - 종일 일정(`VALUE=DATE`), UTC(`Z`), TZID 시각, 시간대 없는 시각(→ `X-WR-TIMEZONE` 또는 한국 시간)
 * - `DTEND`가 없으면 `DURATION`, 그것도 없으면 종일은 하루·시간 일정은 끝 없음
 * - `RRULE`·`EXDATE`는 보관(표시할 때 `recurrence.ts`가 펼쳐요), `RECURRENCE-ID`로 바뀐 회차는 따로 일정으로
 * - `STATUS:CANCELLED`는 건너뛰어요
 * 결과 시각은 모두 `+09:00` ISO 문자열이에요(`time.ts`).
 */
import { addDays, isValidISODate, type ISODate } from "@/lib/military";
import { KST_TZ, kstDateOf, kstMidnightISO, normalizeTimeZone, toKstISO, zonedToUtcMs } from "./time";

export interface IcsProperty {
  name: string;
  params: Record<string, string>;
  value: string;
}

export interface ParsedIcsEvent {
  /** UID. 없으면 내용으로 만든 대체 UID */
  uid: string;
  summary: string;
  description: string | null;
  location: string | null;
  allDay: boolean;
  startAt: string;
  /** 배타적 끝. 종일 일정은 다음 날 자정 */
  endAt: string | null;
  /** `RRULE` 값 (예: `FREQ=WEEKLY;BYDAY=MO`) */
  recurrenceRule: string | null;
  /** 반복에서 뺄 회차 시작 시각 (ISO) */
  exdates: string[];
  /** RECURRENCE-ID가 있으면 바뀐 회차 */
  recurrenceId: string | null;
  /** LAST-MODIFIED (ISO) */
  lastModified: string | null;
  categories: string[];
}

export interface ParsedIcsCalendar {
  prodId: string | null;
  calendarName: string | null;
  timeZone: string | null;
  events: ParsedIcsEvent[];
  /** 읽지 못하거나 건너뛴 이유 */
  warnings: string[];
  skippedCancelled: number;
}

/** CRLF/LF 줄을 나누고 접힌 줄(공백·탭으로 시작)을 이어 붙여요. */
export function unfoldLines(text: string): string[] {
  const raw = text.replace(/^﻿/, "").split(/\r\n|\n|\r/);
  const lines: string[] = [];
  for (const line of raw) {
    if ((line.startsWith(" ") || line.startsWith("\t")) && lines.length > 0) {
      lines[lines.length - 1] += line.slice(1);
    } else if (line.length > 0) {
      lines.push(line);
    }
  }
  return lines;
}

/** `NAME;PARAM=a;P2="x:y":value` 한 줄을 나눠요. */
export function parseContentLine(line: string): IcsProperty | null {
  let i = 0;
  let inQuote = false;
  const segments: string[] = [];
  let current = "";
  for (; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuote = !inQuote;
    if (!inQuote && (ch === ";" || ch === ":")) {
      segments.push(current);
      current = "";
      if (ch === ":") break;
      continue;
    }
    current += ch;
  }
  if (i >= line.length) return null; // 콜론 없음
  const value = line.slice(i + 1);
  const [name, ...paramParts] = segments;
  if (!name) return null;
  const params: Record<string, string> = {};
  for (const p of paramParts) {
    const eq = p.indexOf("=");
    if (eq <= 0) continue;
    params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name: name.toUpperCase(), params, value };
}

/** TEXT 값 이스케이프 해제 (`\n`, `\,`, `\;`, `\\`) */
export function unescapeText(value: string): string {
  return value.replace(/\\([nN,;\\])/g, (_, c: string) => (c === "n" || c === "N" ? "\n" : c));
}

const DATE_RE = /^(\d{4})(\d{2})(\d{2})$/;
const DATETIME_RE = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/;

export interface IcsDateValue {
  /** 날짜만 (VALUE=DATE) */
  dateOnly: boolean;
  /** dateOnly면 YYYY-MM-DD */
  date: ISODate;
  /** 시각 ISO (+09:00). dateOnly면 한국 자정 */
  iso: string;
}

/** DTSTART·DTEND·EXDATE 같은 날짜/시각 값 하나를 읽어요. */
export function parseIcsDate(value: string, params: Record<string, string>, defaultTz: string | null): IcsDateValue | null {
  const v = value.trim();
  const d = DATE_RE.exec(v);
  if (d && params.VALUE !== "DATE-TIME") {
    const date = `${d[1]}-${d[2]}-${d[3]}`;
    if (!isValidISODate(date)) return null;
    return { dateOnly: true, date, iso: kstMidnightISO(date) };
  }
  const t = DATETIME_RE.exec(v);
  if (!t) return null;
  const local = {
    year: Number(t[1]),
    month: Number(t[2]),
    day: Number(t[3]),
    hour: Number(t[4]),
    minute: Number(t[5]),
    second: Number(t[6] ?? 0),
  };
  if (!isValidISODate(`${t[1]}-${t[2]}-${t[3]}`) || local.hour > 23 || local.minute > 59) return null;
  let utcMs: number;
  if (t[7] === "Z") {
    utcMs = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
  } else {
    const tz = normalizeTimeZone(params.TZID) ?? defaultTz ?? KST_TZ;
    utcMs = zonedToUtcMs(local, tz);
  }
  const iso = toKstISO(utcMs);
  return { dateOnly: false, date: kstDateOf(utcMs), iso };
}

/** `P1D`, `PT1H30M`, `-P1W` 같은 DURATION → ms */
export function parseDuration(value: string): number | null {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(value.trim());
  if (!m || value.trim() === "P" || value.trim().endsWith("T")) return null;
  const [, sign, w, d, h, mi, s] = m;
  const ms =
    (Number(w ?? 0) * 7 * 86_400 + Number(d ?? 0) * 86_400 + Number(h ?? 0) * 3600 + Number(mi ?? 0) * 60 + Number(s ?? 0)) *
    1000;
  return sign === "-" ? -ms : ms;
}

function fallbackUid(summary: string, startAt: string): string {
  let h = 0;
  const s = `${summary}|${startAt}`;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return `generated-${(h >>> 0).toString(16)}-${startAt.slice(0, 10)}`;
}

interface RawEvent {
  props: IcsProperty[];
}

function buildEvent(raw: RawEvent, defaultTz: string | null, warnings: string[]): ParsedIcsEvent | "cancelled" | null {
  const get = (name: string) => raw.props.find((p) => p.name === name);
  const all = (name: string) => raw.props.filter((p) => p.name === name);

  if (get("STATUS")?.value.trim().toUpperCase() === "CANCELLED") return "cancelled";

  const summary = unescapeText(get("SUMMARY")?.value ?? "").trim() || "(제목 없음)";
  const dtstartProp = get("DTSTART");
  if (!dtstartProp) {
    warnings.push(`시작 시각이 없어 건너뛰었어요: ${summary}`);
    return null;
  }
  const start = parseIcsDate(dtstartProp.value, dtstartProp.params, defaultTz);
  if (!start) {
    warnings.push(`시작 시각을 읽지 못했어요: ${summary} (${dtstartProp.value})`);
    return null;
  }

  let endAt: string | null = null;
  const dtendProp = get("DTEND") ?? get("DUE");
  const durationProp = get("DURATION");
  if (dtendProp) {
    const end = parseIcsDate(dtendProp.value, dtendProp.params, defaultTz);
    if (end) endAt = start.dateOnly ? kstMidnightISO(end.date) : end.iso;
  } else if (durationProp) {
    const ms = parseDuration(durationProp.value);
    if (ms !== null && ms >= 0) endAt = toKstISO(Date.parse(start.iso) + ms);
  }
  if (start.dateOnly) {
    // 종일 일정: 끝이 없거나 시작과 같거나 빠르면 하루짜리
    if (!endAt || endAt <= start.iso) endAt = kstMidnightISO(addDays(start.date, 1));
  } else if (endAt && Date.parse(endAt) < Date.parse(start.iso)) {
    endAt = null;
  }

  const exdates: string[] = [];
  for (const p of all("EXDATE")) {
    for (const part of p.value.split(",")) {
      const ex = parseIcsDate(part, p.params, defaultTz);
      if (ex) exdates.push(ex.iso);
    }
  }

  const recurrenceIdProp = get("RECURRENCE-ID");
  const recurrenceId = recurrenceIdProp ? (parseIcsDate(recurrenceIdProp.value, recurrenceIdProp.params, defaultTz)?.iso ?? null) : null;

  const lmProp = get("LAST-MODIFIED") ?? get("DTSTAMP");
  const lastModified = lmProp ? (parseIcsDate(lmProp.value, lmProp.params, "UTC")?.iso ?? null) : null;

  const rrule = get("RRULE")?.value.trim() || null;
  const description = unescapeText(get("DESCRIPTION")?.value ?? "").trim() || null;
  const location = unescapeText(get("LOCATION")?.value ?? "").trim() || null;
  const categories = all("CATEGORIES")
    .flatMap((p) => p.value.split(/(?<!\\),/))
    .map((c) => unescapeText(c).trim())
    .filter(Boolean);

  const uid = get("UID")?.value.trim() || fallbackUid(summary, start.iso);

  return {
    uid,
    summary,
    description,
    location,
    allDay: start.dateOnly,
    startAt: start.iso,
    endAt,
    recurrenceRule: recurrenceId ? null : rrule,
    exdates,
    recurrenceId,
    lastModified,
    categories,
  };
}

/** .ics 텍스트 전체를 읽어요. 형식이 아예 아니면 빈 목록 + 경고. */
export function parseIcs(text: string): ParsedIcsCalendar {
  const lines = unfoldLines(text);
  const warnings: string[] = [];
  let prodId: string | null = null;
  let calendarName: string | null = null;
  let timeZone: string | null = null;
  const rawEvents: RawEvent[] = [];

  let sawCalendar = false;
  // 컴포넌트 중첩: VCALENDAR > VEVENT > VALARM 등
  const stack: string[] = [];
  let currentEvent: RawEvent | null = null;

  for (const line of lines) {
    const prop = parseContentLine(line);
    if (!prop) continue;
    if (prop.name === "BEGIN") {
      const comp = prop.value.trim().toUpperCase();
      stack.push(comp);
      if (comp === "VCALENDAR") sawCalendar = true;
      if (comp === "VEVENT" && stack.length === 2) currentEvent = { props: [] };
      continue;
    }
    if (prop.name === "END") {
      const comp = prop.value.trim().toUpperCase();
      // 짝이 안 맞아도 가장 가까운 같은 이름까지 닫아요.
      const idx = stack.lastIndexOf(comp);
      if (idx >= 0) stack.length = idx;
      if (comp === "VEVENT" && currentEvent && stack.length === 1) {
        rawEvents.push(currentEvent);
        currentEvent = null;
      }
      continue;
    }
    const top = stack[stack.length - 1];
    if (top === "VEVENT" && currentEvent) {
      currentEvent.props.push(prop);
    } else if (top === "VCALENDAR") {
      if (prop.name === "PRODID") prodId = prop.value.trim();
      else if (prop.name === "X-WR-CALNAME") calendarName = unescapeText(prop.value).trim();
      else if (prop.name === "X-WR-TIMEZONE") timeZone = normalizeTimeZone(prop.value);
    }
  }

  if (!sawCalendar) {
    return { prodId, calendarName, timeZone, events: [], warnings: ["iCalendar(.ics) 파일이 아니에요."], skippedCancelled: 0 };
  }

  const events: ParsedIcsEvent[] = [];
  let skippedCancelled = 0;
  for (const raw of rawEvents) {
    const ev = buildEvent(raw, timeZone, warnings);
    if (ev === "cancelled") skippedCancelled++;
    else if (ev) events.push(ev);
  }

  // RECURRENCE-ID(바뀐 회차)는 원래 반복에서 빼고 별도 일정으로 둬요.
  const masters = new Map(events.filter((e) => !e.recurrenceId).map((e) => [e.uid, e]));
  for (const ev of events) {
    if (!ev.recurrenceId) continue;
    const master = masters.get(ev.uid);
    if (master && !master.exdates.includes(ev.recurrenceId)) master.exdates.push(ev.recurrenceId);
    ev.uid = `${ev.uid}#${ev.recurrenceId}`;
  }

  events.sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));
  return { prodId, calendarName, timeZone, events, warnings, skippedCancelled };
}

/** TimeTree에서 나온 파일인지 (PRODID·캘린더 이름·UID로 추정) */
export function isTimeTreeCalendar(cal: Pick<ParsedIcsCalendar, "prodId" | "calendarName" | "events">): boolean {
  const hay = `${cal.prodId ?? ""} ${cal.calendarName ?? ""}`.toLowerCase();
  if (hay.includes("timetree")) return true;
  return cal.events.some((e) => e.uid.toLowerCase().includes("timetree"));
}
