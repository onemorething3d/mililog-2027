/**
 * 근무·출장·초과근무 집계와 변경분.
 * 월 구분은 시작 시각의 한국 날짜로 해요.
 */
import type { Duty, DutyKind } from "@/lib/domain/types";
import { emptyChanges, type MililogRecords, type RecordChanges } from "@/lib/calendar/records";
import { eventDateSpan, inclusiveDays, kstDateOf, kstTimeOf, parseInstant } from "@/lib/calendar/time";
import { removeWithLinked, syncLinkedEvent, type LinkEventOptions, type LinkedEventPatch, type RowMeta } from "./common";

export const DUTY_KIND_NAMES: Record<DutyKind, string> = {
  duty: "당직",
  mess_duty: "식기",
  business_trip: "출장",
  overtime: "초과근무",
};

/** 초과근무 등 시간(분). 직접 넣은 값이 없으면 시작~끝으로 계산해요 */
export function dutyMinutes(d: Pick<Duty, "minutes" | "startAt" | "endAt">): number {
  if (d.minutes !== null && d.minutes !== undefined) return Math.max(0, d.minutes);
  if (!d.endAt) return 0;
  return Math.max(0, Math.round((parseInstant(d.endAt) - parseInstant(d.startAt)) / 60_000));
}

/** 출장 일수 (포함). 자정~자정이면 종일로 봐요 */
export function tripDays(d: Pick<Duty, "startAt" | "endAt">): number {
  const { first, last } = eventDateSpan({ allDay: isMidnightSpan(d), startAt: d.startAt, endAt: d.endAt });
  return inclusiveDays(first, last);
}

/** 시작·끝이 모두 한국 자정이면 날짜 단위 기록 */
export function isMidnightSpan(d: Pick<Duty, "startAt" | "endAt">): boolean {
  return Boolean(d.endAt) && kstTimeOf(d.startAt) === "00:00" && kstTimeOf(d.endAt!) === "00:00" && parseInstant(d.endAt!) > parseInstant(d.startAt);
}

export interface DutyTotals {
  dutyCount: number;
  messCount: number;
  tripCount: number;
  tripDays: number;
  overtimeCount: number;
  overtimeMinutes: number;
}

const zero = (): DutyTotals => ({ dutyCount: 0, messCount: 0, tripCount: 0, tripDays: 0, overtimeCount: 0, overtimeMinutes: 0 });

function add(t: DutyTotals, d: Duty) {
  if (d.kind === "duty") t.dutyCount++;
  else if (d.kind === "mess_duty") t.messCount++;
  else if (d.kind === "business_trip") {
    t.tripCount++;
    t.tripDays += tripDays(d);
  } else {
    t.overtimeCount++;
    t.overtimeMinutes += dutyMinutes(d);
  }
}

/** `YYYY-MM` */
export function dutyMonth(d: Pick<Duty, "startAt">): string {
  return kstDateOf(d.startAt).slice(0, 7);
}

export function summarizeDuties(duties: Duty[], month: string): { month: DutyTotals; total: DutyTotals } {
  const m = zero();
  const total = zero();
  for (const d of duties) {
    add(total, d);
    if (dutyMonth(d) === month) add(m, d);
  }
  return { month: m, total };
}

/** 120 → "2시간", 90 → "1시간 30분" */
export function formatMinutes(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}분`;
  return m === 0 ? `${h}시간` : `${h}시간 ${m}분`;
}

/** 분 → 시간(소수). 부동소수 오차를 없애고 최대 소수 둘째 자리까지 반올림해요 (예: 90 → 1.5, 120 → 2) */
export function minutesToOvertimeHours(minutes: number): number {
  if (!Number.isFinite(minutes) || minutes <= 0) return 0;
  return Math.round((minutes / 60) * 100) / 100;
}

/** 초과근무 시간 표기: 시간 기준, 소수는 .x시간 (예: 120 → "2시간", 90 → "1.5시간", 30 → "0.5시간") */
export function formatOvertimeHours(minutes: number): string {
  return `${minutesToOvertimeHours(minutes)}시간`;
}

/** 입력 문자열(시간, 예: "1.5", ".5", "2") → 분(정수). 비어 있으면 null, 잘못된 값이면 undefined */
export function parseOvertimeHoursToMinutes(raw: string): number | null | undefined {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const hours = Number(trimmed);
  if (!Number.isFinite(hours) || hours < 0) return undefined;
  return Math.round(hours * 60);
}

/** 근무 기록 → 연결 캘린더 일정 내용 */
export function dutyEventPatch(duty: Duty): LinkedEventPatch {
  return { title: duty.title, allDay: isMidnightSpan(duty), startAt: duty.startAt, endAt: duty.endAt, location: duty.location, description: duty.memo };
}

export interface DutyInput {
  kind: DutyKind;
  title: string;
  startAt: string;
  endAt: string | null;
  minutes: number | null;
  location: string | null;
  memo: string | null;
}

export function saveDutyChanges(
  records: MililogRecords,
  input: DutyInput,
  meta: RowMeta,
  id?: string,
  opts: LinkEventOptions = {},
): RecordChanges {
  const changes = emptyChanges();
  const prev = id ? records.duties.find((d) => d.id === id) : undefined;
  const duty: Duty = {
    id: prev?.id ?? meta.newId(),
    userId: prev?.userId ?? meta.userId,
    createdAt: prev?.createdAt ?? meta.now,
    updatedAt: meta.now,
    ...input,
    title: input.title.trim() || DUTY_KIND_NAMES[input.kind],
  };
  changes.upsert.duties.push(duty);
  syncLinkedEvent(
    records,
    changes,
    { table: "duties", id: duty.id, userId: duty.userId, category: "duty" },
    dutyEventPatch(duty),
    meta,
    opts,
  );
  return changes;
}

export function deleteDutyChanges(records: MililogRecords, id: string): RecordChanges {
  return removeWithLinked(records, "duties", "duties", id);
}

/** 화면 정렬용: 최근 것부터 */
export function sortDutiesDesc(duties: Duty[]): Duty[] {
  return [...duties].sort((a, b) => parseInstant(b.startAt) - parseInstant(a.startAt));
}

