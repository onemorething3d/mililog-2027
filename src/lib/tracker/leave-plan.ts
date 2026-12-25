/**
 * 월별 휴가 계획: 정확한 날짜 없이 "이 달에 어떤 휴가를 며칠 쓸 거다"만 적어 둬요.
 *
 * 저장 구조 (새 테이블·컬럼·마이그레이션 없음, 기존 동기화 그대로):
 *   leaves 행 · direction = 'used' · status = 'planned' · start_date/end_date = null
 *   board_month = 계획한 달 (YYYY-MM) · days = 일수(외박은 기존처럼 박 수) · 부여 항목은 memo 태그(grantId)
 * 실제 사용 집계(잔여)·캘린더·연속 출타·외출/외박 한도에는 들어가지 않고, "사용 계획"으로만 따로 보여요.
 */
import { addMonthsToYearMonth, type ISODate } from "@/lib/military";
import { LEAVE_KIND_FULL_LABELS, leaveKindOf, leaveKindParts, type Leave, type LeaveKind } from "@/lib/domain/types";
import type { MililogRecords, RecordChanges } from "@/lib/calendar/records";
import { round1, type RowMeta } from "./common";
import {
  type LeaveBalance,
  PLAN_MONTH_RE,
  deleteLeaveChanges,
  grantDisplayTitle,
  isActualUsedLeave,
  isGrantTrackedLeaveType,
  isMonthPlan,
  leaveDaysOf,
  monthKeyOf,
  overnightNightsFromDays,
  saveLeaveChanges,
} from "./leave";

/** 계획에 고를 수 있는 휴가 종류 (외출은 시간 단위라 빼요) */
export const MONTH_PLAN_KINDS = ["annual", "consolation", "reward", "overnight", "petition", "other"] as const satisfies readonly LeaveKind[];
export type MonthPlanKind = (typeof MONTH_PLAN_KINDS)[number];

export function isMonthPlanKind(v: string): v is MonthPlanKind {
  return (MONTH_PLAN_KINDS as readonly string[]).includes(v);
}

export interface MonthPlanInput {
  /** 계획한 달 YYYY-MM */
  month: string;
  kind: MonthPlanKind;
  /** 쓸 일수 (외박도 일수: 1박 2일 = 2일) */
  days: number;
  /** 쓸 부여 항목(포상·위로·청원·기타) ID */
  grantId?: string | null;
  memo?: string | null;
}

export function isValidPlanMonth(month: string): boolean {
  return PLAN_MONTH_RE.test(month);
}

/** 월별 계획 추가·수정 변경분 */
export function saveMonthPlanChanges(records: MililogRecords, input: MonthPlanInput, meta: RowMeta, id?: string): RecordChanges {
  if (!isValidPlanMonth(input.month)) throw new Error(`잘못된 계획 월: ${input.month}`);
  const { type, subType } = leaveKindParts(input.kind);
  const days = round1(Math.max(0, input.days));
  return saveLeaveChanges(
    records,
    {
      type,
      subType,
      direction: "used",
      status: "planned",
      days: type === "overnight" ? overnightNightsFromDays(days) : days,
      hours: null,
      startDate: null,
      endDate: null,
      boardMonth: input.month,
      boardRound: null,
      expiresOn: null,
      grantedRank: null,
      grantId: isGrantTrackedLeaveType(type) ? (input.grantId ?? null) : null,
      reason: null,
      memo: input.memo?.trim() || null,
    },
    meta,
    id,
  );
}

export function deleteMonthPlanChanges(records: MililogRecords, id: string): RecordChanges {
  return deleteLeaveChanges(records, id);
}

export interface MonthPlanItem {
  leave: Leave;
  kind: MonthPlanKind;
  /** "연가", "포상휴가 (사격 특급)" */
  title: string;
  days: number;
}

export interface MonthPlanGroup {
  month: string;
  items: MonthPlanItem[];
  /** 계획 일수 합 */
  plannedDays: number;
  /** 그 달 실제 출타(휴가·외박) 일수 (취소·외출 제외, 시작일 기준) */
  actualDays: number;
  /** 이번 달보다 앞선 달 */
  past: boolean;
}

/** 계획 하나의 표시 일수 (외박은 박 + 1) */
export function monthPlanDays(l: Leave): number {
  return leaveDaysOf(l) ?? 0;
}

export function monthPlanTitle(l: Leave, records?: Pick<MililogRecords, "leaves">): string {
  const base = LEAVE_KIND_FULL_LABELS[leaveKindOf(l)];
  const grant = l.grantId && records ? records.leaves.find((g) => g.id === l.grantId && g.direction === "granted") : undefined;
  return grant ? `${base} (${grantDisplayTitle(grant)})` : base;
}

/** 실제 출타(휴가·외박) 일수를 달별로 (시작일 기준, 취소·외출·계획 제외) */
function actualDaysByMonth(leaves: Leave[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of leaves) {
    if (!isActualUsedLeave(l) || l.status === "cancelled" || l.type === "outing" || !l.startDate) continue;
    const k = monthKeyOf(l.startDate);
    m.set(k, round1((m.get(k) ?? 0) + (leaveDaysOf(l) ?? 0)));
  }
  return m;
}

/** 월별 계획을 달 순서대로 묶어요 (취소된 계획은 빼요) */
export function groupMonthPlans(records: Pick<MililogRecords, "leaves">, today: ISODate): MonthPlanGroup[] {
  const current = monthKeyOf(today);
  const actual = actualDaysByMonth(records.leaves);
  const map = new Map<string, MonthPlanItem[]>();
  for (const l of records.leaves) {
    if (!isMonthPlan(l) || l.status === "cancelled") continue;
    const kind = leaveKindOf(l);
    if (!isMonthPlanKind(kind)) continue;
    const list = map.get(l.boardMonth!) ?? [];
    list.push({ leave: l, kind, title: monthPlanTitle(l, records), days: monthPlanDays(l) });
    map.set(l.boardMonth!, list);
  }
  const order = (k: MonthPlanKind) => MONTH_PLAN_KINDS.indexOf(k);
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, items]) => {
      items.sort((a, b) => order(a.kind) - order(b.kind) || a.leave.createdAt.localeCompare(b.leave.createdAt));
      return {
        month,
        items,
        plannedDays: round1(items.reduce((s, i) => s + i.days, 0)),
        actualDays: actual.get(month) ?? 0,
        past: month < current,
      };
    });
}

/** "2026년 12월" */
export function formatPlanMonth(month: string): string {
  const [y, m] = month.split("-");
  return `${y}년 ${Number(m)}월`;
}

/** 이번 달부터 n개월 (계획 월 선택지) */
export function upcomingPlanMonths(today: ISODate, count = 12): string[] {
  const y = Number(today.slice(0, 4));
  const m = Number(today.slice(5, 7));
  return Array.from({ length: count }, (_, i) => {
    const ym = addMonthsToYearMonth(y, m, i);
    return `${ym.year}-${String(ym.month).padStart(2, "0")}`;
  });
}

/** 계획 초과: 종류별로 쓸 수 있는 일수(잔여 + 계획 부여)보다 계획이 많으면 넘친 만큼 */
export interface PlanOverflowLine {
  type: LeaveBalance["type"];
  /** 쓸 수 있는 일수 (잔여 + 계획 부여, 0 미만은 0) */
  available: number;
  /** 이번 달 이후 계획 일수 */
  planned: number;
  /** 넘친 일수 (planned - available) */
  over: number;
}

export interface PlanOverflow {
  /** 넘친 종류만 */
  lines: PlanOverflowLine[];
  /** 종류별 초과 합 */
  totalOver: number;
  /** 계획 id → 그 계획에서 넘친 일수 (달 순서로 쌓아서 처음 넘친 계획부터 표시) */
  byLeaveId: Map<string, number>;
  /** 달(YYYY-MM) → 그 달 계획 중 넘친 일수 */
  byMonth: Map<string, number>;
}

/**
 * 월별 계획이 쓸 수 있는 휴가 일수를 넘는지 계산해요.
 * - 휴가 종류별 잔여(`expectedRemaining`: 잔여 + 계획 부여)를 기준으로, 이번 달부터 달 순서대로 계획을 쌓아요.
 * - 부여 없이 쓰는 청원(부여 0)과 분기 횟수로 관리하는 외박은 한도가 없어서 빼요.
 */
export function computePlanOverflow(
  groups: MonthPlanGroup[],
  balances: LeaveBalance[],
): PlanOverflow {
  const avail = new Map<string, number>();
  for (const b of balances) {
    if (b.type === "petition" && b.granted === 0 && b.planned === 0) continue;
    avail.set(b.type, Math.max(0, round1(b.expectedRemaining)));
  }
  const left = new Map(avail);
  const planned = new Map<string, number>();
  const byLeaveId = new Map<string, number>();
  const byMonth = new Map<string, number>();
  for (const g of groups) {
    if (g.past) continue;
    for (const item of g.items) {
      const { type } = leaveKindParts(item.kind);
      planned.set(type, round1((planned.get(type) ?? 0) + item.days));
      const remain = left.get(type);
      if (remain === undefined) continue;
      const over = round1(Math.max(0, item.days - Math.max(0, remain)));
      left.set(type, round1(remain - item.days));
      if (over > 0) {
        byLeaveId.set(item.leave.id, over);
        byMonth.set(g.month, round1((byMonth.get(g.month) ?? 0) + over));
      }
    }
  }
  const lines: PlanOverflowLine[] = [];
  for (const [type, available] of avail) {
    const p = planned.get(type) ?? 0;
    if (p > available) lines.push({ type: type as PlanOverflowLine["type"], available, planned: p, over: round1(p - available) });
  }
  return { lines, totalOver: round1(lines.reduce((s, l) => s + l.over, 0)), byLeaveId, byMonth };
}
