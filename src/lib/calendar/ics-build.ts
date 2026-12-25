/**
 * 밀리로그 기록 → iCalendar(.ics) 구독 피드.
 *
 * 들어가는 것
 * - 복무 일정: 입대일·진급일(조기진급·직접 지정 반영)·전역일 (설정에서 계산)
 * - `calendar_events` 중 `exportToIcs = true`
 * - 일정이 연결되지 않은 출타(취소·부여 제외)·근무·진급시험 기록
 * 시각은 `TZID=Asia/Seoul`, 종일은 `VALUE=DATE`, UID는 `<id>@mililog`.
 */
import {
  addDays,
  buildPromotionSchedule,
  dischargeDate,
  rankLabel,
  type ServiceSettings,
} from "@/lib/military";
import {
  EXAM_GRADE_LABELS,
  EXAM_SUBJECT_LABELS,
  LEAVE_KIND_FULL_LABELS,
  leaveKindOf,
  type CalendarCategory,
  type CalendarEvent,
} from "@/lib/domain/types";
import { isMidnightSpan } from "@/lib/tracker/duty";
import { DUTY_KIND_LABELS } from "./classify";
import type { MililogRecords } from "./records";
import { kstDateOf, kstMidnightISO, parseInstant } from "./time";

export interface FeedEvent {
  uid: string;
  title: string;
  description: string | null;
  location: string | null;
  allDay: boolean;
  startAt: string;
  endAt: string | null;
  recurrenceRule: string | null;
  exdates: string[];
  category: CalendarCategory;
  lastModified: string | null;
}

export const CATEGORY_LABELS: Record<CalendarCategory, string> = {
  personal: "개인",
  leave: "출타",
  duty: "근무",
  exam: "진급시험",
  promotion: "복무",
  rest: "전투휴무",
  other: "기타",
};

const UID_DOMAIN = "mililog";

/** 설정에서 계산한 입대·진급·전역 종일 일정 */
export function serviceMilestones(settings: ServiceSettings): FeedEvent[] {
  const allDay = (uid: string, title: string, date: string, description: string | null = null): FeedEvent => ({
    uid: `${uid}@${UID_DOMAIN}`,
    title,
    description,
    location: null,
    allDay: true,
    startAt: kstMidnightISO(date),
    endAt: kstMidnightISO(addDays(date, 1)),
    recurrenceRule: null,
    exdates: [],
    category: "promotion",
    lastModified: null,
  });
  const schedule = buildPromotionSchedule(settings);
  return [
    allDay("enlistment", "입대", settings.enlistmentDate),
    ...schedule.entries.map((e) =>
      allDay(
        `promotion-${e.rank}`,
        `${rankLabel(e.rank)} 진급`,
        e.date,
        e.source === "standard" ? null : e.source === "early" ? `조기진급 ${e.monthsShortened}개월` : "직접 지정한 진급일",
      ),
    ),
    allDay("discharge", "전역", dischargeDate(settings.enlistmentDate, settings.serviceMonths)),
  ];
}

function fromCalendarEvent(e: CalendarEvent): FeedEvent {
  return {
    uid: `${e.id}@${UID_DOMAIN}`,
    title: e.title,
    description: e.description,
    location: e.location,
    allDay: e.allDay,
    startAt: e.startAt,
    endAt: e.endAt,
    recurrenceRule: e.recurrenceRule,
    exdates: e.exdates ?? [],
    category: e.category,
    lastModified: e.updatedAt,
  };
}

/** 피드에 넣을 일정 목록 (정렬됨) */
export function collectFeedEvents(input: {
  settings: ServiceSettings | null;
  records: MililogRecords;
  includeCategories?: CalendarCategory[];
}): FeedEvent[] {
  const { settings, records } = input;
  const out: FeedEvent[] = [];
  if (settings) out.push(...serviceMilestones(settings));

  const linked = new Set<string>();
  for (const e of records.calendarEvents) {
    if (e.linkedId) linked.add(e.linkedId);
    if (e.exportToIcs) out.push(fromCalendarEvent(e));
  }

  for (const l of records.leaves) {
    if (linked.has(l.id) || l.status === "cancelled" || l.direction !== "used" || !l.startDate) continue;
    const end = l.endDate ?? l.startDate;
    out.push({
      uid: `${l.id}@${UID_DOMAIN}`,
      title: l.reason?.trim() || LEAVE_KIND_FULL_LABELS[leaveKindOf(l)],
      description: l.memo,
      location: null,
      allDay: true,
      startAt: kstMidnightISO(l.startDate),
      endAt: kstMidnightISO(addDays(end, 1)),
      recurrenceRule: null,
      exdates: [],
      category: "leave",
      lastModified: l.updatedAt,
    });
  }
  for (const d of records.duties) {
    if (linked.has(d.id)) continue;
    out.push({
      uid: `${d.id}@${UID_DOMAIN}`,
      title: d.title || DUTY_KIND_LABELS[d.kind],
      description: d.memo,
      location: d.location,
      allDay: isMidnightSpan(d),
      startAt: d.startAt,
      endAt: d.endAt,
      recurrenceRule: null,
      exdates: [],
      category: "duty",
      lastModified: d.updatedAt,
    });
  }
  for (const x of records.promotionExams) {
    if (linked.has(x.id) || !x.takenOn) continue;
    const grade = x.grade ? ` (${EXAM_GRADE_LABELS[x.grade]})` : "";
    out.push({
      uid: `${x.id}@${UID_DOMAIN}`,
      title: `${EXAM_SUBJECT_LABELS[x.subject]} 진급시험${grade}`,
      description: x.memo,
      location: null,
      allDay: true,
      startAt: kstMidnightISO(x.takenOn),
      endAt: kstMidnightISO(addDays(x.takenOn, 1)),
      recurrenceRule: null,
      exdates: [],
      category: "exam",
      lastModified: x.updatedAt,
    });
  }

  const allowed = input.includeCategories ? new Set(input.includeCategories) : null;
  return out
    .filter((e) => !allowed || allowed.has(e.category))
    .sort((a, b) => parseInstant(a.startAt) - parseInstant(b.startAt) || a.uid.localeCompare(b.uid));
}

// 직렬화 ----------------------------------------------------------------------

export function escapeText(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

const encoder = new TextEncoder();

/** 75바이트(UTF-8)마다 접어요. 한글 글자 중간에서 자르지 않아요. */
export function foldLine(line: string): string {
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  for (const ch of line) {
    const len = encoder.encode(ch).length;
    const limit = parts.length === 0 ? 75 : 74; // 이어지는 줄은 앞 공백 1바이트
    if (bytes + len > limit) {
      parts.push(current);
      current = "";
      bytes = 0;
    }
    current += ch;
    bytes += len;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

const pad = (n: number) => String(n).padStart(2, "0");

/** UTC 시각 `YYYYMMDDTHHMMSSZ` */
export function formatUtc(iso: string): string {
  const d = new Date(parseInstant(iso));
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

/** 한국 벽시계 `YYYYMMDDTHHMMSS` */
function formatKstLocal(iso: string): string {
  const d = new Date(parseInstant(iso) + 9 * 3_600_000);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}`;
}

const compactDate = (iso: string) => kstDateOf(iso).replace(/-/g, "");

const VTIMEZONE_SEOUL = [
  "BEGIN:VTIMEZONE",
  "TZID:Asia/Seoul",
  "X-LIC-LOCATION:Asia/Seoul",
  "BEGIN:STANDARD",
  "TZOFFSETFROM:+0900",
  "TZOFFSETTO:+0900",
  "TZNAME:KST",
  "DTSTART:19700101T000000",
  "END:STANDARD",
  "END:VTIMEZONE",
];

export interface BuildIcsOptions {
  calendarName?: string;
  /** DTSTAMP (기본: 지금) */
  now?: string;
}

export function buildIcs(events: FeedEvent[], opts: BuildIcsOptions = {}): string {
  const stamp = formatUtc(opts.now ?? new Date().toISOString());
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Mililog//Mililog Calendar 1.0//KO",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(opts.calendarName ?? "밀리로그")}`,
    "X-WR-TIMEZONE:Asia/Seoul",
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
    ...VTIMEZONE_SEOUL,
  ];
  for (const e of events) {
    lines.push("BEGIN:VEVENT", `UID:${e.uid}`, `DTSTAMP:${stamp}`);
    if (e.allDay) {
      lines.push(`DTSTART;VALUE=DATE:${compactDate(e.startAt)}`);
      const end = e.endAt && parseInstant(e.endAt) > parseInstant(e.startAt) ? e.endAt : null;
      lines.push(`DTEND;VALUE=DATE:${end ? compactDate(end) : compactDate(kstMidnightISO(addDays(kstDateOf(e.startAt), 1)))}`);
    } else {
      lines.push(`DTSTART;TZID=Asia/Seoul:${formatKstLocal(e.startAt)}`);
      if (e.endAt) lines.push(`DTEND;TZID=Asia/Seoul:${formatKstLocal(e.endAt)}`);
    }
    if (e.recurrenceRule) lines.push(`RRULE:${e.recurrenceRule.replace(/^RRULE:/i, "")}`);
    for (const ex of e.exdates) {
      lines.push(e.allDay ? `EXDATE;VALUE=DATE:${compactDate(ex)}` : `EXDATE;TZID=Asia/Seoul:${formatKstLocal(ex)}`);
    }
    lines.push(`SUMMARY:${escapeText(e.title)}`);
    if (e.description) lines.push(`DESCRIPTION:${escapeText(e.description)}`);
    if (e.location) lines.push(`LOCATION:${escapeText(e.location)}`);
    lines.push(`CATEGORIES:${escapeText(CATEGORY_LABELS[e.category])}`);
    if (e.lastModified) lines.push(`LAST-MODIFIED:${formatUtc(e.lastModified)}`);
    lines.push("TRANSP:TRANSPARENT", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
