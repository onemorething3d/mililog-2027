/**
 * 캘린더 ↔ 출타·근무·진급시험 기록 연결 정리 (백필).
 *
 * 양방향 연동이 생기기 전에 들어온 데이터를 한 번에 맞춰요.
 * - 캘린더 → 기록: 기준일 이후의 연결 안 된 일정(또는 연결 기록이 사라진 일정) 중 출타·근무·시험으로 분류되는 것을 기록으로 만들고 연결해요.
 * - 기록 → 캘린더: 기준일 이후의 기록 중 연결 일정이 없는 것에 일정을 만들어 연결해요.
 * - 종류 바로잡기: 당직(duty)으로 저장됐지만 이름·메모·연결 일정 제목이 식기인 근무 기록을 식기(mess_duty)로 고쳐요.
 * 반복 일정은 기록 하나로 바꿀 수 없어서 건너뛰어요.
 */
import type { CalendarEvent, Duty, DutyKind, UUID } from "@/lib/domain/types";
import type { ISODate, ServiceSettings } from "@/lib/military";
import {
  DUTY_KIND_NAMES,
  dutyEventPatch,
  saveDutyChanges,
  examEventPatch,
  leaveEventPatch,
  linkedEvents,
  syncLinkedEvent,
  type LinkedTable,
} from "@/lib/tracker";
import { classCategory, classFromKey, classKey, classLabel, classifyText, guessDutyKind, type ImportClass, type ImportClassKey } from "./classify";
import { dutyFromEvent, examFromEvent, leaveFromEvent, type RowBase } from "./import";
import type { ParsedIcsEvent } from "./ics-parse";
import { LINKED_TABLE_TO_RECORD, emptyChanges, type MililogRecords, type RecordChanges } from "./records";
import { eventDateSpan, kstDateOf } from "./time";

export type BackfillItem =
  | { key: string; direction: "to_record"; eventId: UUID; title: string; date: ISODate; cls: ImportClassKey; label: string }
  | { key: string; direction: "to_calendar"; table: LinkedTable; recordId: UUID; title: string; date: ISODate; label: string }
  | { key: string; direction: "fix_kind"; recordId: UUID; title: string; date: ISODate; label: string; kind: DutyKind };

export interface BackfillPlan {
  items: BackfillItem[];
  /** 반복 일정이라 건너뛴 수 */
  skippedRecurring: number;
}

export interface BackfillOptions {
  /** 이 날짜(한국) 이후에 시작하는 것만 */
  since: ISODate;
  userId: UUID;
  settings: ServiceSettings | null;
  today: ISODate;
  now: string;
  newId: () => UUID;
}

const CATEGORY_DEFAULT: Partial<Record<CalendarEvent["category"], ImportClass>> = {
  leave: { kind: "leave", leaveType: "annual" },
  duty: { kind: "duty", dutyKind: "duty" },
};

/** 일정의 분류 결정: 분류(category)를 우선하고, 세부 종류는 제목·설명으로 추정해요 */
export function eventClass(ev: Pick<CalendarEvent, "title" | "description" | "category">): ImportClass | null {
  const guess = classifyText(ev.title, ev.description).value;
  if (ev.category === "leave" || ev.category === "duty" || ev.category === "exam") {
    if (guess.kind === ev.category) return guess;
    return CATEGORY_DEFAULT[ev.category] ?? null; // 시험은 과목을 모르면 건너뛰어요
  }
  if (ev.category === "promotion") return null;
  return guess.kind === "general" ? null : guess;
}

function hasRecord(records: MililogRecords, ev: CalendarEvent): boolean {
  if (!ev.linkedTable || !ev.linkedId) return false;
  const table = LINKED_TABLE_TO_RECORD[ev.linkedTable];
  return (records[table] as { id: UUID }[]).some((r) => r.id === ev.linkedId);
}

/**
 * 당직(duty)으로 저장됐지만 식기로 보이는 근무 기록의 바른 종류.
 * 식기가 생기기 전에 가져온 기록이나, 종류를 안 고르고 저장한 기록을 찾아요.
 */
export function correctedDutyKind(records: MililogRecords, d: Duty): DutyKind | null {
  if (d.kind !== "duty") return null;
  const texts = [d.title, d.memo ?? "", ...linkedEvents(records, "duties", d.id).map((e) => e.title)];
  return texts.some((t) => guessDutyKind(t) === "mess_duty") ? "mess_duty" : null;
}

export function planLinkBackfill(records: MililogRecords, since: ISODate): BackfillPlan {
  const items: BackfillItem[] = [];
  let skippedRecurring = 0;

  for (const ev of records.calendarEvents) {
    if (hasRecord(records, ev)) continue;
    const date = eventDateSpan(ev).first;
    if (date < since) continue;
    const cls = eventClass(ev);
    if (!cls) continue;
    if (ev.recurrenceRule) {
      skippedRecurring++;
      continue;
    }
    items.push({ key: `event:${ev.id}`, direction: "to_record", eventId: ev.id, title: ev.title, date, cls: classKey(cls), label: classLabel(cls) });
  }

  const needsEvent = (table: LinkedTable, id: UUID) => linkedEvents(records, table, id).length === 0;
  for (const l of records.leaves) {
    const patch = leaveEventPatch(l);
    if (!patch || !l.startDate || l.startDate < since || !needsEvent("leaves", l.id)) continue;
    items.push({ key: `leaves:${l.id}`, direction: "to_calendar", table: "leaves", recordId: l.id, title: patch.title, date: l.startDate, label: "출타 기록" });
  }
  for (const d of records.duties) {
    const date = kstDateOf(d.startAt);
    if (date < since || !needsEvent("duties", d.id)) continue;
    items.push({ key: `duties:${d.id}`, direction: "to_calendar", table: "duties", recordId: d.id, title: d.title, date, label: "근무 기록" });
  }
  for (const d of records.duties) {
    const date = kstDateOf(d.startAt);
    if (date < since) continue;
    const kind = correctedDutyKind(records, d);
    if (!kind) continue;
    items.push({
      key: `fix:${d.id}`,
      direction: "fix_kind",
      recordId: d.id,
      title: d.title,
      date,
      label: `${DUTY_KIND_NAMES[d.kind]} → ${DUTY_KIND_NAMES[kind]}`,
      kind,
    });
  }
  for (const x of records.promotionExams) {
    const patch = examEventPatch(x);
    if (!patch || !x.takenOn || x.takenOn < since || !needsEvent("promotion_exams", x.id)) continue;
    items.push({
      key: `promotion_exams:${x.id}`,
      direction: "to_calendar",
      table: "promotion_exams",
      recordId: x.id,
      title: patch.title,
      date: x.takenOn,
      label: "시험 기록",
    });
  }

  items.sort((a, b) => (a.date === b.date ? a.title.localeCompare(b.title) : a.date < b.date ? -1 : 1));
  return { items, skippedRecurring };
}

function asParsed(ev: CalendarEvent): ParsedIcsEvent {
  return {
    uid: ev.externalUid ?? ev.id,
    summary: ev.title,
    description: ev.description,
    location: ev.location,
    allDay: ev.allDay,
    startAt: ev.startAt,
    endAt: ev.endAt,
    recurrenceRule: null,
    exdates: [],
    recurrenceId: null,
    lastModified: null,
    categories: [],
  };
}

/** 고른 항목들을 실제 변경분으로 */
export function applyLinkBackfill(records: MililogRecords, items: BackfillItem[], opts: BackfillOptions): RecordChanges {
  const changes = emptyChanges();
  const meta = { now: opts.now, newId: opts.newId };
  const fixed = new Set(items.filter((i) => i.direction === "fix_kind").map((i) => i.recordId));
  for (const item of items) {
    if (item.direction === "fix_kind") {
      const d = records.duties.find((r) => r.id === item.recordId);
      if (!d) continue;
      const input = { kind: item.kind, title: d.title, startAt: d.startAt, endAt: d.endAt, minutes: d.minutes, location: d.location, memo: d.memo };
      // 연결 일정이 없으면 여기서 같이 만들어요 (같은 기록의 "기록 → 캘린더" 항목은 건너뛰어요)
      const c = saveDutyChanges(records, input, { userId: d.userId, now: opts.now, newId: opts.newId }, d.id);
      changes.upsert.duties.push(...c.upsert.duties);
      changes.upsert.calendarEvents.push(...c.upsert.calendarEvents);
      continue;
    }
    if (item.direction === "to_record") {
      const ev = records.calendarEvents.find((e) => e.id === item.eventId);
      if (!ev) continue;
      const cls = classFromKey(item.cls);
      if (cls.kind === "general") continue;
      const base: RowBase = { id: opts.newId(), userId: ev.userId || opts.userId, createdAt: opts.now, updatedAt: opts.now };
      const parsed = asParsed(ev);
      let table: LinkedTable;
      if (cls.kind === "leave") {
        changes.upsert.leaves.push(leaveFromEvent(parsed, cls, base, opts.today));
        table = "leaves";
      } else if (cls.kind === "duty") {
        changes.upsert.duties.push(dutyFromEvent(parsed, cls, base));
        table = "duties";
      } else {
        changes.upsert.promotionExams.push(examFromEvent(parsed, cls, base, opts.settings));
        table = "promotion_exams";
      }
      changes.upsert.calendarEvents.push({ ...ev, category: classCategory(cls), linkedTable: table, linkedId: base.id, updatedAt: opts.now });
      continue;
    }
    if (item.table === "leaves") {
      const l = records.leaves.find((r) => r.id === item.recordId);
      const patch = l && leaveEventPatch(l);
      if (l && patch) syncLinkedEvent(records, changes, { table: "leaves", id: l.id, userId: l.userId, category: "leave" }, patch, meta);
    } else if (item.table === "duties") {
      const d = fixed.has(item.recordId) ? undefined : records.duties.find((r) => r.id === item.recordId);
      if (d) syncLinkedEvent(records, changes, { table: "duties", id: d.id, userId: d.userId, category: "duty" }, dutyEventPatch(d), meta);
    } else {
      const x = records.promotionExams.find((r) => r.id === item.recordId);
      const patch = x && examEventPatch(x);
      if (x && patch) syncLinkedEvent(records, changes, { table: "promotion_exams", id: x.id, userId: x.userId, category: "exam" }, patch, meta);
    }
  }
  return changes;
}

/** 기본 기준일: 오늘 이전의 가장 가까운 3월 20일 */
export function defaultBackfillSince(today: ISODate): ISODate {
  const year = Number(today.slice(0, 4));
  const thisYear = `${year}-03-20`;
  return today >= thisYear ? thisYear : `${year - 1}-03-20`;
}
