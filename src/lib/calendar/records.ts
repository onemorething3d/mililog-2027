/**
 * 밀리로그 기록 묶음(캘린더 일정 + 출타·상점·근무·진급시험)과 순수 변경 함수들.
 * 로컬 저장소(`storage/records-store.ts`)와 Supabase 동기화, 구독 피드가 같이 써요.
 */
import type { CalendarEvent, Duty, Leave, MeritPoint, PromotionExam, UUID } from "@/lib/domain/types";

export interface MililogRecords {
  calendarEvents: CalendarEvent[];
  leaves: Leave[];
  meritPoints: MeritPoint[];
  duties: Duty[];
  promotionExams: PromotionExam[];
}

export type RecordTable = keyof MililogRecords;

export const EMPTY_RECORDS: MililogRecords = { calendarEvents: [], leaves: [], meritPoints: [], duties: [], promotionExams: [] };

/** 저장소 변경분 (서버 동기화용) */
export interface RecordChanges {
  upsert: MililogRecords;
  remove: Record<RecordTable, UUID[]>;
}

export function emptyChanges(): RecordChanges {
  return {
    upsert: { calendarEvents: [], leaves: [], meritPoints: [], duties: [], promotionExams: [] },
    remove: { calendarEvents: [], leaves: [], meritPoints: [], duties: [], promotionExams: [] },
  };
}

/** 변경분을 기록 묶음에 적용한 새 묶음 */
export function applyChanges(records: MililogRecords, changes: RecordChanges): MililogRecords {
  const next = {} as MililogRecords;
  for (const table of Object.keys(EMPTY_RECORDS) as RecordTable[]) {
    const removed = new Set(changes.remove[table]);
    const upserts = changes.upsert[table] as { id: UUID }[];
    const byId = new Map(upserts.map((r) => [r.id, r]));
    const kept = (records[table] as { id: UUID }[])
      .filter((r) => !removed.has(r.id))
      .map((r) => byId.get(r.id) ?? r);
    const existing = new Set(kept.map((r) => r.id));
    const added = upserts.filter((r) => !existing.has(r.id) && !removed.has(r.id));
    (next as unknown as Record<RecordTable, unknown[]>)[table] = [...kept, ...added];
  }
  return next;
}

/**
 * 일정 하나를 지우는 변경분. 연결된 출타·근무·시험 기록도 같이 지워요.
 * - 같은 기록에 연결된 다른 일정도 지워요 (기록이 없어지면 남은 일정은 고아가 돼요).
 * - 상점 전환으로 생긴 포상휴가면 그 전환 기록(-상점)도 지워 상점을 돌려줘요 (출타 탭 삭제와 같은 규칙).
 */
export function deleteEventChanges(records: MililogRecords, eventId: UUID): RecordChanges {
  const changes = emptyChanges();
  const ev = records.calendarEvents.find((e) => e.id === eventId);
  if (!ev) return changes;
  changes.remove.calendarEvents.push(ev.id);
  if (ev.linkedTable && ev.linkedId) {
    const table = LINKED_TABLE_TO_RECORD[ev.linkedTable];
    changes.remove[table].push(ev.linkedId);
    for (const other of records.calendarEvents) {
      if (other.id !== ev.id && other.linkedTable === ev.linkedTable && other.linkedId === ev.linkedId) changes.remove.calendarEvents.push(other.id);
    }
    if (table === "leaves") {
      const leave = records.leaves.find((l) => l.id === ev.linkedId);
      if (leave?.meritConversionId) changes.remove.meritPoints.push(leave.meritConversionId);
    }
  }
  return changes;
}

export const LINKED_TABLE_TO_RECORD: Record<NonNullable<CalendarEvent["linkedTable"]>, RecordTable> = {
  leaves: "leaves",
  duties: "duties",
  promotion_exams: "promotionExams",
};

export function newId(): UUID {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  // 아주 오래된 브라우저용
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}
