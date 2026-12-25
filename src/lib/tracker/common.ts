/**
 * 출타·상점·근무·진급시험 탭이 같이 쓰는 기록 변경 도우미.
 * 도메인 기록에 연결된 캘린더 일정(.ics 가져오기로 생긴 것)을 같이 고치고 지워서 캘린더와 어긋나지 않게 해요.
 */
import type { CalendarEvent, UUID } from "@/lib/domain/types";
import { emptyChanges, type MililogRecords, type RecordChanges } from "@/lib/calendar/records";

export type LinkedTable = NonNullable<CalendarEvent["linkedTable"]>;

export interface RowMeta {
  userId: UUID;
  /** 현재 시각 ISO */
  now: string;
  newId: () => UUID;
}

/** 이 기록에 연결된 캘린더 일정 */
export function linkedEvents(records: MililogRecords, table: LinkedTable, id: UUID): CalendarEvent[] {
  return records.calendarEvents.filter((e) => e.linkedTable === table && e.linkedId === id);
}

/** 기록을 지우는 변경분 (연결된 일정도 같이) */
export function removeWithLinked(
  records: MililogRecords,
  table: LinkedTable,
  recordTable: "leaves" | "duties" | "promotionExams",
  id: UUID,
  changes: RecordChanges = emptyChanges(),
): RecordChanges {
  changes.remove[recordTable].push(id);
  for (const ev of linkedEvents(records, table, id)) changes.remove.calendarEvents.push(ev.id);
  return changes;
}

export type LinkedEventPatch = Pick<CalendarEvent, "title" | "allDay" | "startAt" | "endAt"> &
  Partial<Pick<CalendarEvent, "location" | "description">>;

/** 연결된 일정의 시각·제목을 기록에 맞춰 고친 사본들 */
export function patchLinkedEvents(
  records: MililogRecords,
  table: LinkedTable,
  id: UUID,
  patch: LinkedEventPatch,
  now: string,
): CalendarEvent[] {
  return linkedEvents(records, table, id).map((ev) => ({ ...ev, ...patch, recurrenceRule: null, exdates: undefined, updatedAt: now }));
}

export interface LinkEventOptions {
  /**
   * 캘린더에서 연결 안 된 일정을 기록으로 바꿀 때 그 일정 id.
   * 새 일정을 만들지 않고 이 일정을 기록에 연결해요.
   */
  linkEventId?: UUID;
  /** 연결 일정의 .ics 내보내기 여부 (없으면 기존 값, 새 일정은 true) */
  exportToIcs?: boolean;
}

/**
 * 기록 ↔ 캘린더 양방향 연동의 기록 → 캘린더 쪽.
 * 연결된 일정이 있으면 고치고, 없으면 `linkEventId` 일정을 연결하거나 새로 만들어요.
 */
export function syncLinkedEvent(
  records: MililogRecords,
  changes: RecordChanges,
  target: { table: LinkedTable; id: UUID; userId: UUID; category: CalendarEvent["category"] },
  patch: LinkedEventPatch,
  meta: Pick<RowMeta, "now" | "newId">,
  opts: LinkEventOptions = {},
): void {
  const { table, id } = target;
  const withIcs = (ev: CalendarEvent): CalendarEvent => (opts.exportToIcs === undefined ? ev : { ...ev, exportToIcs: opts.exportToIcs });
  const linked = linkedEvents(records, table, id);
  if (linked.length > 0) {
    changes.upsert.calendarEvents.push(...patchLinkedEvents(records, table, id, patch, meta.now).map(withIcs));
    return;
  }
  const existing = opts.linkEventId ? records.calendarEvents.find((e) => e.id === opts.linkEventId) : undefined;
  if (existing) {
    changes.upsert.calendarEvents.push(
      withIcs({
        ...existing,
        ...patch,
        category: target.category,
        linkedTable: table,
        linkedId: id,
        recurrenceRule: null,
        exdates: undefined,
        updatedAt: meta.now,
      }),
    );
    return;
  }
  changes.upsert.calendarEvents.push(
    withIcs({
      id: meta.newId(),
      userId: target.userId,
      createdAt: meta.now,
      updatedAt: meta.now,
      description: null,
      location: null,
      ...patch,
      recurrenceRule: null,
      category: target.category,
      linkedTable: table,
      linkedId: id,
      source: "mililog",
      externalUid: null,
      externalUpdatedAt: null,
      exportToIcs: true,
    }),
  );
}

/** 소수점 한 자리까지 */
export function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
