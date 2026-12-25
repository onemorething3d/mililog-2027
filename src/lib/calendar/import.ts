/**
 * 파싱한 .ics 일정 + 사용자가 고른 분류 → 밀리로그 기록 변경분.
 *
 * - 일정은 모두 `calendar_events`에 들어가요(`source`, `external_uid`로 중복 방지).
 * - 출타·근무·시험으로 분류하면 해당 도메인 기록(`leaves`·`duties`·`promotion_exams`)도 만들고 일정에 연결해요.
 * - 같은 출처의 같은 UID를 다시 가져오면 새로 만들지 않고 갱신해요. 분류를 바꾸면 예전 연결 기록은 지워요.
 */
import {
  buildPromotionSchedule,
  diffDays,
  rankOn,
  type ISODate,
  type PromotionRank,
  type ServiceSettings,
} from "@/lib/military";
import type {
  CalendarEvent,
  CalendarSource,
  Duty,
  ExamGrade,
  Leave,
  PromotionExam,
  UUID,
} from "@/lib/domain/types";
import { classCategory, type ImportClass } from "./classify";
import type { ParsedIcsEvent } from "./ics-parse";
import { LINKED_TABLE_TO_RECORD, emptyChanges, type MililogRecords, type RecordChanges } from "./records";
import { eventDateSpan, inclusiveDays, parseInstant } from "./time";

export interface ImportItem {
  event: ParsedIcsEvent;
  cls: ImportClass;
}

export interface ImportOptions {
  source: Exclude<CalendarSource, "mililog">;
  userId: UUID;
  /** 시험 대상 계급 계산용 (없으면 일병) */
  settings: ServiceSettings | null;
  /** 오늘 (한국 날짜) — 지난 출타는 "사용", 앞으로는 "승인" */
  today: ISODate;
  /** 현재 시각 ISO (createdAt/updatedAt) */
  now: string;
  newId: () => UUID;
}

export interface ImportSummary {
  added: number;
  updated: number;
  leaves: number;
  duties: number;
  exams: number;
  general: number;
}

export interface ImportResult {
  changes: RecordChanges;
  summary: ImportSummary;
}

export function findImported(
  records: MililogRecords,
  source: CalendarSource,
  uid: string,
): CalendarEvent | undefined {
  return records.calendarEvents.find((e) => e.source === source && e.externalUid === uid);
}

const LINKED_TABLE: Record<Exclude<ImportClass["kind"], "general">, NonNullable<CalendarEvent["linkedTable"]>> = {
  leave: "leaves",
  duty: "duties",
  exam: "promotion_exams",
};

/** 제목의 등급 표기 (특급·1급·불합격…) */
export function detectGrade(text: string): ExamGrade | null {
  if (/불합격|탈락/.test(text)) return "fail";
  if (/특급/.test(text)) return "special";
  const m = /([123])\s*급/.exec(text);
  if (m) return (["first", "second", "third"] as const)[Number(m[1]) - 1];
  return null;
}

/** 시험 날짜 기준 다음 진급 계급 */
export function examTargetRank(date: ISODate, settings: ServiceSettings | null): PromotionRank {
  if (!settings) return "private_first_class";
  const schedule = buildPromotionSchedule(settings);
  const { rank } = rankOn(date, settings, schedule);
  switch (rank) {
    case "private":
      return "private_first_class";
    case "private_first_class":
      return "corporal";
    default:
      return "sergeant";
  }
}

export function leaveFromEvent(ev: ParsedIcsEvent, cls: Extract<ImportClass, { kind: "leave" }>, base: RowBase, today: ISODate): Leave {
  const { first, last } = eventDateSpan(ev);
  const durationHours =
    !ev.allDay && ev.endAt ? Math.round(((parseInstant(ev.endAt) - parseInstant(ev.startAt)) / 3_600_000) * 10) / 10 : null;
  let days: number | null = inclusiveDays(first, last);
  let hours: number | null = null;
  if (cls.leaveType === "outing") {
    days = null;
    hours = durationHours;
  } else if (cls.leaveType === "overnight") {
    days = Math.max(1, diffDays(first, last)); // 1박 2일 → 1
  }
  return {
    ...base,
    type: cls.leaveType,
    subType: cls.subType ?? (cls.leaveType === "outing" || cls.leaveType === "overnight" ? "regular" : null),
    status: last < today ? "used" : "approved",
    direction: "used",
    days,
    hours,
    startDate: first,
    endDate: last,
    meritConversionId: null,
    reason: ev.summary,
    memo: ev.description,
  };
}

export function dutyFromEvent(ev: ParsedIcsEvent, cls: Extract<ImportClass, { kind: "duty" }>, base: RowBase): Duty {
  const endAt = ev.endAt;
  const minutes = !ev.allDay && endAt ? Math.round((parseInstant(endAt) - parseInstant(ev.startAt)) / 60_000) : null;
  return {
    ...base,
    kind: cls.dutyKind,
    title: ev.summary,
    startAt: ev.startAt,
    endAt,
    minutes,
    location: ev.location,
    memo: ev.description,
  };
}

export function examFromEvent(
  ev: ParsedIcsEvent,
  cls: Extract<ImportClass, { kind: "exam" }>,
  base: RowBase,
  settings: ServiceSettings | null,
): PromotionExam {
  const takenOn = eventDateSpan(ev).first;
  const grade = detectGrade(`${ev.summary} ${ev.description ?? ""}`);
  return {
    ...base,
    subject: cls.subject,
    targetRank: examTargetRank(takenOn, settings),
    takenOn,
    grade,
    passed: grade === null ? null : grade !== "fail",
    score: null,
    memo: ev.description,
  };
}

export interface RowBase {
  id: UUID;
  userId: UUID;
  createdAt: string;
  updatedAt: string;
}

export function planImport(records: MililogRecords, items: ImportItem[], opts: ImportOptions): ImportResult {
  const changes = emptyChanges();
  const summary: ImportSummary = { added: 0, updated: 0, leaves: 0, duties: 0, exams: 0, general: 0 };
  const seen = new Set<string>();

  for (const { event: ev, cls } of items) {
    if (seen.has(ev.uid)) continue; // 같은 파일 안 중복 UID
    seen.add(ev.uid);

    const existing = findImported(records, opts.source, ev.uid);
    const eventId = existing?.id ?? opts.newId();
    const linkedTable = cls.kind === "general" ? null : LINKED_TABLE[cls.kind];

    // 예전 연결 기록: 같은 테이블이면 id를 재사용(갱신), 다르면 지워요.
    let linkedId: UUID | null = null;
    if (existing?.linkedTable && existing.linkedId) {
      if (existing.linkedTable === linkedTable) linkedId = existing.linkedId;
      else changes.remove[LINKED_TABLE_TO_RECORD[existing.linkedTable]].push(existing.linkedId);
    }
    if (linkedTable && !linkedId) linkedId = opts.newId();

    if (linkedId && cls.kind !== "general") {
      const prev = existing?.linkedId === linkedId ? findRow(records, LINKED_TABLE_TO_RECORD[linkedTable!], linkedId) : null;
      const base: RowBase = {
        id: linkedId,
        userId: opts.userId,
        createdAt: prev?.createdAt ?? opts.now,
        updatedAt: opts.now,
      };
      if (cls.kind === "leave") {
        changes.upsert.leaves.push(leaveFromEvent(ev, cls, base, opts.today));
        summary.leaves++;
      } else if (cls.kind === "duty") {
        changes.upsert.duties.push(dutyFromEvent(ev, cls, base));
        summary.duties++;
      } else {
        changes.upsert.promotionExams.push(examFromEvent(ev, cls, base, opts.settings));
        summary.exams++;
      }
    } else {
      summary.general++;
    }

    const calendarEvent: CalendarEvent = {
      id: eventId,
      userId: opts.userId,
      createdAt: existing?.createdAt ?? opts.now,
      updatedAt: opts.now,
      title: ev.summary,
      description: ev.description,
      location: ev.location,
      allDay: ev.allDay,
      startAt: ev.startAt,
      endAt: ev.endAt,
      recurrenceRule: ev.recurrenceRule,
      exdates: ev.exdates.length > 0 ? ev.exdates : undefined,
      category: classCategory(cls, ev.summary),
      linkedTable,
      linkedId,
      source: opts.source,
      externalUid: ev.uid,
      externalUpdatedAt: ev.lastModified,
      exportToIcs: existing?.exportToIcs ?? true,
    };
    changes.upsert.calendarEvents.push(calendarEvent);
    if (existing) summary.updated++;
    else summary.added++;
  }
  return { changes, summary };
}

function findRow(records: MililogRecords, table: keyof MililogRecords, id: UUID): { createdAt: string } | null {
  return (records[table] as { id: UUID; createdAt: string }[]).find((r) => r.id === id) ?? null;
}
