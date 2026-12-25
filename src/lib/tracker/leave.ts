/**
 * 출타(휴가·외출·외박) 집계, 규정 검증, 캘린더 자동 연동.
 *
 * - 기본 연가 24일 + 기본 신병위로휴가 4일
 * - 포상휴가 부여 한도: 최대 18일
 * - 포상휴가 유효기간: 부여일로부터 6개월
 * - 위로휴가(신병위로·근무지위로 등): 해당 계급 내 사용 원칙
 * - 정기외박: 분기당 1회 (같은 달 정기외출과 병행 불가)
 * - 정기외출: 토·일만 가능, 매달 1회 (같은 달 정기외박과 병행 불가)
 * - 평일외출: 월~금, 매달 2회
 * - 포상외출: 요일·횟수 제한 없음. 휴가 일수·포상휴가 한도와 별개예요.
 * - 대분류는 휴가(연가·위로·포상·외박 + 예전 청원·기타) / 외출(정기·평일·포상)이에요.
 * - 사용 출타(`direction === "used"`)를 저장하면 캘린더 일정도 자동 생성/갱신돼요.
 */
import {
  addDays,
  addMonthsToYearMonth,
  compareISODate,
  daysInMonth,
  dischargeDate,
  diffDays,
  formatISODate,
  parseISODate,
  rankInfo,
  rankOn,
  type ISODate,
  type Rank,
  type ServiceSettings,
} from "@/lib/military";
import {
  LEAVE_KIND_FULL_LABELS,
  LEAVE_SUB_TYPE_LABELS,
  LEAVE_TYPE_LABELS,
  LEGACY_VACATION_KINDS,
  OUTING_KINDS,
  VACATION_KINDS,
  leaveCategoryOf,
  leaveKindOf,
  outingKindOf,
  type BoardRound,
  type LeaveCategory,
  type LeaveKind,
  type Leave,
  type LeaveStatus,
  type LeaveSubType,
  type LeaveType,
} from "@/lib/domain/types";
import { emptyChanges, type MililogRecords, type RecordChanges } from "@/lib/calendar/records";
import { kstDateTimeISO, kstMidnightISO } from "@/lib/calendar/time";
import { linkedEvents, removeWithLinked, round1, syncLinkedEvent, type LinkEventOptions, type LinkedEventPatch, type RowMeta } from "./common";

/** 육군 18개월 기준 연가 */
export const DEFAULT_ANNUAL_LEAVE_DAYS = 24;
/** 기본 신병위로휴가 일수 */
export const DEFAULT_RECRUIT_CONSOLATION_DAYS = 4;
/** 포상휴가 누적 부여 한도 */
export const REWARD_LEAVE_CAP_DAYS = 18;
/** 근무지 위로휴가 기본 추천 일수 */
export const TYPICAL_UNIT_CONSOLATION_DAYS = 6;
/** 포상휴가 유효기간 (개월) */
export const REWARD_VALID_MONTHS = 6;

export const QUARTER_REGULAR_OVERNIGHT_LIMIT = 1;
export const MONTH_REGULAR_OUTING_LIMIT = 1;
export const MONTH_WEEKDAY_OUTING_LIMIT = 2;

/** 일수로 세는 휴가 (청원은 드물어서 마지막에 배치) */
export const DAY_LEAVE_TYPES = ["annual", "consolation", "reward", "other", "petition"] as const satisfies readonly LeaveType[];
export type DayLeaveType = (typeof DAY_LEAVE_TYPES)[number];

export const LEAVE_STATUS_LABELS: Record<LeaveStatus, string> = {
  planned: "예정",
  approved: "승인",
  used: "사용",
  cancelled: "취소",
};

/** 월별 휴가 계획의 월 표기 (YYYY-MM) */
export const PLAN_MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * 월별 휴가 계획인지: 정확한 날짜 없이 "이 달에 어떤 휴가를 며칠 쓸 거다"만 적은 기록.
 * 새 테이블·컬럼 없이 leaves 행에 저장해요: direction = 'used', status = 'planned', 날짜 없음,
 * board_month = 계획한 달(YYYY-MM). 실제 사용 집계·캘린더·연속 출타에는 들어가지 않아요.
 */
export function isMonthPlan(l: Pick<Leave, "direction" | "status" | "startDate"> & { boardMonth?: string | null }): boolean {
  return l.direction === "used" && l.status === "planned" && !l.startDate && typeof l.boardMonth === "string" && PLAN_MONTH_RE.test(l.boardMonth);
}

/** 실제 사용 출타(월별 계획 제외) */
export function isActualUsedLeave(l: Leave): boolean {
  return l.direction === "used" && !isMonthPlan(l);
}

export function isDayLeave(type: LeaveType): type is DayLeaveType {
  return (DAY_LEAVE_TYPES as readonly LeaveType[]).includes(type);
}

/** 날짜에 개월 수를 더하고 말일 초과 시 그 달 말일로 맞춰요 (6개월 유효기간 계산용) */
export function addMonthsClamped(iso: ISODate, months: number): ISODate {
  const { year, month, day } = parseISODate(iso);
  const ym = addMonthsToYearMonth(year, month, months);
  const last = daysInMonth(ym.year, ym.month);
  return formatISODate({ ...ym, day: Math.min(day, last) });
}

export function monthKeyOf(iso: ISODate): string {
  return iso.slice(0, 7);
}

export function quarterKeyOf(iso: ISODate): string {
  const { year, month } = parseISODate(iso);
  return `${year}-Q${Math.floor((month - 1) / 3) + 1}`;
}

export function dayOfWeekISO(iso: ISODate): number {
  const { year, month, day } = parseISODate(iso);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function isWeekendISO(iso: ISODate): boolean {
  const dow = dayOfWeekISO(iso);
  return dow === 0 || dow === 6;
}

/** 상벌심의 표기 예: "2026년 12월 1차" */
export function formatBoardLabel(month?: string | null, round?: BoardRound | null): string | null {
  if (!month) return null;
  const [y, m] = month.split("-");
  const roundText = round ? ` ${round}차` : "";
  return `${y}년 ${Number(m)}월${roundText} 심의`;
}

/**
 * 출타(사용)의 진행 단계. 저장된 상태(planned·approved·used)를 고르지 않고 날짜로 정해요.
 * - 취소(cancelled)만 사용자가 표시해요.
 * - 복귀일 전: 예정 / 시작~복귀일: 출타 중 / 복귀일 지남: 다녀옴
 * 예전 데이터의 planned·approved·used는 모두 날짜 기준으로 같은 단계가 돼요(하위 호환).
 */
export type LeaveStage = "upcoming" | "ongoing" | "done" | "cancelled";

export const LEAVE_STAGE_LABELS: Record<LeaveStage, string> = {
  upcoming: "예정",
  ongoing: "출타 중",
  done: "다녀옴",
  cancelled: "취소",
};

export const LEAVE_START_TIME = "07:30";
export const LEAVE_RETURN_TIME = "21:00";

function formatMinutesHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = String(Math.floor(clamped / 60)).padStart(2, "0");
  const m = String(clamped % 60).padStart(2, "0");
  return `${h}:${m}`;
}

function parseHHMM(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/**
 * 외출 기본 시간대 (평일 월~목 17:30~21:00 · 금 16:00~21:00, 주말/정기 07:30~21:00).
 */
export function outingDefaultWindow(
  subType: LeaveSubType | null | undefined,
  date: ISODate | null | undefined,
): { startTime: string; endTime: string; hours: number } {
  const wd = date ? dayOfWeekISO(date) : 1;
  const isWeekend = wd === 0 || wd === 6;
  if (subType === "regular" || (subType !== "weekday" && isWeekend)) {
    return { startTime: "07:30", endTime: "21:00", hours: 13.5 };
  }
  if (wd === 5) {
    return { startTime: "16:00", endTime: "21:00", hours: 5 };
  }
  return { startTime: "17:30", endTime: "21:00", hours: 3.5 };
}

export function defaultOutingHours(subType: LeaveSubType | null | undefined, date: ISODate | null | undefined): number {
  return outingDefaultWindow(subType, date).hours;
}

/** 출타 시작·복귀 시각 (휴가·외박 07:30~21:00, 외출은 요일·종류 기준) */
export function leaveTimeBounds(
  l: Pick<Leave, "type" | "subType" | "startDate" | "hours">,
): { startTime: string; endTime: string; hours: number } {
  if (l.type !== "outing") {
    return { startTime: LEAVE_START_TIME, endTime: LEAVE_RETURN_TIME, hours: 0 };
  }
  const win = outingDefaultWindow(l.subType, l.startDate);
  if (l.hours != null && l.hours > 0 && l.hours !== win.hours) {
    return {
      startTime: win.startTime,
      endTime: formatMinutesHHMM(parseHHMM(win.startTime) + l.hours * 60),
      hours: l.hours,
    };
  }
  return win;
}

export function leaveStage(
  l: Pick<Leave, "status" | "startDate" | "endDate"> & Partial<Pick<Leave, "type" | "subType" | "hours">>,
  today: ISODate,
  nowTime?: string,
): LeaveStage {
  if (l.status === "cancelled") return "cancelled";
  if (!l.startDate) return l.status === "used" ? "done" : "upcoming";
  const end = l.endDate ?? l.startDate;
  if (end < today) return "done";
  if (l.startDate > today) return "upcoming";
  if (nowTime) {
    const { startTime, endTime } = leaveTimeBounds({
      type: l.type ?? "annual",
      subType: l.subType ?? null,
      startDate: l.startDate,
      hours: l.hours ?? null,
    });
    if (today === l.startDate && nowTime < startTime) return "upcoming";
    if (today === end && nowTime >= endTime) return "done";
  }
  return "ongoing";
}

/** 저장할 상태: 취소가 아니면 복귀일·시각이 지났는지로 used/approved (DB check와 예전 화면 호환) */
export function storedLeaveStatus(
  cancelled: boolean,
  endDate: ISODate | null,
  today: ISODate,
  nowTime?: string,
  endTime: string = LEAVE_RETURN_TIME,
): LeaveStatus {
  if (cancelled) return "cancelled";
  if (endDate && endDate < today) return "used";
  if (endDate && endDate === today && nowTime && nowTime >= endTime) return "used";
  return "approved";
}

export function leaveTitle(l: Pick<Leave, "type" | "subType" | "direction">): string {
  if (l.type === "outing") {
    return LEAVE_KIND_FULL_LABELS[leaveKindOf(l)];
  }
  if (l.type === "overnight") {
    return l.subType === "other" ? "기타 외박" : "정기외박";
  }
  if (l.type === "consolation" && l.subType && l.subType !== "other") {
    const sub = LEAVE_SUB_TYPE_LABELS[l.subType];
    return `${sub}휴가${l.direction === "granted" ? " 부여" : ""}`;
  }
  const label = LEAVE_TYPE_LABELS[l.type];
  return `${label}휴가${l.direction === "granted" ? " 부여" : ""}`;
}

export interface LeaveBalance {
  type: DayLeaveType;
  granted: number;
  used: number;
  /** 사용 중 아직 안 쓴 것(예정·승인) */
  upcoming: number;
  remaining: number;
  /** 계획(예정) 부여: 아직 받지 않은 위로·포상 등. 잔여에는 안 들어가요 */
  planned: number;
  /** 계획 부여까지 받으면 될 잔여 */
  expectedRemaining: number;
  /** 월별 휴가 계획으로 쓸 예정인 일수 (today가 있으면 이번 달 이후 계획만). 잔여에서는 빼지 않아요 */
  plannedUse: number;
}

export interface PassQuotaSummary {
  quarterKey: string;
  monthKey: string;
  regularOvernightUsed: number;
  regularOvernightLimit: number;
  regularOvernightRemaining: number;
  regularOvernightBlockedByOuting: boolean;
  regularOutingUsed: number;
  regularOutingLimit: number;
  regularOutingRemaining: number;
  regularOutingBlockedByOvernight: boolean;
  weekdayOutingUsed: number;
  weekdayOutingLimit: number;
  weekdayOutingRemaining: number;
  /** 이번 달 포상외출 (한도 없음, 참고용) */
  rewardOutingUsed: number;
}

export interface LeaveNotice {
  leaveId: string;
  kind: "reward_expired" | "reward_expiring" | "consolation_rank_passed";
  message: string;
}

export interface LeaveSummary {
  balances: LeaveBalance[];
  totalGranted: number;
  totalUsed: number;
  /** 외박 포함 총 잔여 일수 (today가 있으면 이번 분기 정기외박 잔여 포함) */
  totalRemaining: number;
  /** 휴가(연가·위로·포상·기타·청원)만의 잔여 일수 */
  leaveOnlyRemaining: number;
  /** 계획(예정) 부여 합 */
  plannedGrantedTotal: number;
  /** 계획 부여까지 반영한 총 잔여 (외박 포함) */
  expectedTotalRemaining: number;
  /** 월별 휴가 계획 합 (휴가 + 외박 일수, today가 있으면 이번 달 이후 계획만) */
  plannedUseTotal: number;
  /** 월별 계획 중 외박 일수 */
  plannedOvernightDays: number;
  /** 이번 분기 정기외박 잔여 횟수 (today 기준, 없으면 0) */
  overnightRemaining: number;
  /** 이번 분기 정기외박 잔여 일수 (잔여 횟수 × 2일) */
  overnightRemainingDays: number;
  /** 상점 전환으로 받은 포상휴가 일수 */
  rewardFromMerit: number;
  /** 포상휴가 부여 한도(18일) 관련 */
  rewardCapDays: number;
  rewardGrantedTotal: number;
  rewardOverCap: number;
  rewardRemainingToCap: number;
  outing: { count: number; hours: number };
  /** 사용한 외박: 횟수와 일수 (1박 2일 = 2일) */
  overnight: { count: number; days: number };
  /**
   * 총 휴가일 (외박 포함): 사용(다녀옴·출타 중·예정) 휴가 일수 + 외박 일수(1박 2일 = 2일). 취소·외출·부여는 빼요.
   * upcoming은 그중 아직 안 다녀온 것(today가 있으면 날짜 기준, 없으면 저장된 상태 기준)이에요.
   */
  totalLeaveDays: { total: number; vacationDays: number; overnightDays: number; upcoming: number };
  /** 오늘 기준 분기·월 외박/외출 한도 현황 */
  passQuota: PassQuotaSummary | null;
  /** 유효기간 만료·계급 경과 알림 */
  notices: LeaveNotice[];
}

export interface SummarizeLeavesOptions {
  annualLeaveDays: number;
  recruitConsolationDays?: number;
  today?: ISODate;
  settings?: ServiceSettings;
}

export function summarizeLeaves(leaves: Leave[], opts: SummarizeLeavesOptions): LeaveSummary {
  const map = new Map<DayLeaveType, LeaveBalance>(
    DAY_LEAVE_TYPES.map((type) => [type, { type, granted: 0, used: 0, upcoming: 0, remaining: 0, planned: 0, expectedRemaining: 0, plannedUse: 0 }]),
  );
  map.get("annual")!.granted = Math.max(0, opts.annualLeaveDays);
  map.get("consolation")!.granted = Math.max(0, opts.recruitConsolationDays ?? 0);

  let rewardFromMerit = 0;
  const outing = { count: 0, hours: 0 };
  const overnight = { count: 0, days: 0 };
  let overnightUpcoming = 0;
  const notices: LeaveNotice[] = [];

  const today = opts.today;
  const currentRank = today && opts.settings ? rankOn(today, opts.settings).rank : null;
  const currentMonth = today ? monthKeyOf(today) : null;
  let plannedOvernightDays = 0;

  for (const l of leaves) {
    if (l.status === "cancelled") continue;
    const days = l.days ?? 0;
    if (isMonthPlan(l)) {
      // 월별 계획: 실제 사용에는 넣지 않고 "계획 사용"으로만 따로 세요. 지난 달 계획은 빼요.
      if (currentMonth && l.boardMonth! < currentMonth) continue;
      if (l.type === "overnight") plannedOvernightDays += overnightDaysFromNights(l.days);
      else if (isDayLeave(l.type)) map.get(l.type)!.plannedUse += days;
      continue;
    }
    if (l.type === "outing") {
      if (l.direction === "used") {
        outing.count++;
        outing.hours += l.hours ?? 0;
      }
      continue;
    }
    if (l.type === "overnight") {
      if (l.direction === "used") {
        const overnightDays = overnightDaysFromNights(l.days);
        overnight.count++;
        overnight.days += overnightDays;
        if (today ? leaveStage(l, today) !== "done" : l.status !== "used") overnightUpcoming += overnightDays;
      }
      continue;
    }
    const b = map.get(l.type)!;
    if (l.direction === "granted" && l.status === "planned") {
      // 계획(예정) 부여는 예상 잔여에만 넣어요.
      b.planned += days;
      continue;
    }
    if (l.direction === "granted") {
      b.granted += days;
      if (l.meritConversionId) rewardFromMerit += days;

      if (today && l.type === "reward") {
        const exp = l.expiresOn ?? (l.startDate ? addMonthsClamped(l.startDate, REWARD_VALID_MONTHS) : null);
        if (exp) {
          const left = diffDays(today, exp);
          if (left < 0) {
            notices.push({
              leaveId: l.id,
              kind: "reward_expired",
              message: `${l.reason || "포상휴가"} (${days}일) 유효기간(${exp})이 지났어요.`,
            });
          } else if (left <= 30) {
            notices.push({
              leaveId: l.id,
              kind: "reward_expiring",
              message: `${l.reason || "포상휴가"} (${days}일) 만료까지 ${left}일 남았어요 (${exp}).`,
            });
          }
        }
      }
      if (today && currentRank && l.type === "consolation" && l.grantedRank) {
        if (rankInfo(currentRank).order > rankInfo(l.grantedRank).order) {
          notices.push({
            leaveId: l.id,
            kind: "consolation_rank_passed",
            message: `${l.reason || "위로휴가"} (${days}일)는 부여 당시 계급(${rankInfo(l.grantedRank).label}) 내 사용이 원칙이에요.`,
          });
        }
      }
    } else {
      b.used += days;
      // 아직 안 다녀온 것: today가 있으면 날짜로, 없으면 저장된 상태로 봐요.
      if (today ? leaveStage(l, today) !== "done" : l.status !== "used") b.upcoming += days;
    }
  }

  const balances = [...map.values()].map((b) => ({
    ...b,
    granted: round1(b.granted),
    used: round1(b.used),
    upcoming: round1(b.upcoming),
    remaining: round1(b.granted - b.used),
    planned: round1(b.planned),
    expectedRemaining: round1(b.granted + b.planned - b.used),
    plannedUse: round1(b.plannedUse),
  }));
  const sum = (k: "granted" | "used" | "remaining" | "planned" | "plannedUse") => round1(balances.reduce((s, b) => s + b[k], 0));
  const rewardGrantedTotal = balances.find((b) => b.type === "reward")?.granted ?? 0;

  let passQuota: PassQuotaSummary | null = null;
  if (today) {
    const qk = quarterKeyOf(today);
    const mk = monthKeyOf(today);
    let regularOvernightUsed = 0;
    let regularOvernightInMonth = 0;
    let regularOutingUsed = 0;
    let weekdayOutingUsed = 0;
    let rewardOutingUsed = 0;

    for (const l of leaves) {
      if (l.status === "cancelled" || l.direction !== "used" || !l.startDate) continue;
      if (l.type === "overnight" && (l.subType ?? "regular") === "regular") {
        if (quarterKeyOf(l.startDate) === qk) regularOvernightUsed++;
        if (monthKeyOf(l.startDate) === mk) regularOvernightInMonth++;
      } else if (l.type === "outing") {
        if (monthKeyOf(l.startDate) !== mk) continue;
        const k = outingKindOf(l.subType);
        if (k === "weekday") weekdayOutingUsed++;
        else if (k === "reward") rewardOutingUsed++;
        else regularOutingUsed++;
      }
    }

    const regularOutingBlockedByOvernight = regularOvernightInMonth > 0;
    const regularOvernightBlockedByOuting = regularOutingUsed > 0;
    passQuota = {
      quarterKey: qk,
      monthKey: mk,
      regularOvernightUsed,
      regularOvernightLimit: QUARTER_REGULAR_OVERNIGHT_LIMIT,
      regularOvernightRemaining: regularOvernightBlockedByOuting ? 0 : Math.max(0, QUARTER_REGULAR_OVERNIGHT_LIMIT - regularOvernightUsed),
      regularOvernightBlockedByOuting,
      regularOutingUsed,
      regularOutingLimit: MONTH_REGULAR_OUTING_LIMIT,
      regularOutingRemaining: regularOutingBlockedByOvernight ? 0 : Math.max(0, MONTH_REGULAR_OUTING_LIMIT - regularOutingUsed),
      regularOutingBlockedByOvernight,
      weekdayOutingUsed,
      weekdayOutingLimit: MONTH_WEEKDAY_OUTING_LIMIT,
      weekdayOutingRemaining: Math.max(0, MONTH_WEEKDAY_OUTING_LIMIT - weekdayOutingUsed),
      rewardOutingUsed,
    };
  }

  const leaveOnlyRemaining = sum("remaining");
  const totalUsed = sum("used");
  const vacationUpcoming = balances.reduce((s, b) => s + b.upcoming, 0);
  const overnightRemaining = passQuota ? passQuota.regularOvernightRemaining : 0;
  const overnightRemainingDays = overnightRemaining * REGULAR_OVERNIGHT_DAYS;

  return {
    balances,
    totalGranted: sum("granted"),
    totalUsed,
    totalRemaining: round1(leaveOnlyRemaining + overnightRemainingDays),
    leaveOnlyRemaining,
    plannedGrantedTotal: sum("planned"),
    expectedTotalRemaining: round1(leaveOnlyRemaining + sum("planned") + overnightRemainingDays),
    plannedUseTotal: round1(sum("plannedUse") + plannedOvernightDays),
    plannedOvernightDays: round1(plannedOvernightDays),
    overnightRemaining,
    overnightRemainingDays,
    rewardFromMerit: round1(rewardFromMerit),
    rewardCapDays: REWARD_LEAVE_CAP_DAYS,
    rewardGrantedTotal,
    rewardOverCap: round1(Math.max(0, rewardGrantedTotal - REWARD_LEAVE_CAP_DAYS)),
    rewardRemainingToCap: round1(Math.max(0, REWARD_LEAVE_CAP_DAYS - rewardGrantedTotal)),
    outing: { count: outing.count, hours: round1(outing.hours) },
    overnight: { count: overnight.count, days: round1(overnight.days) },
    totalLeaveDays: {
      total: round1(totalUsed + overnight.days),
      vacationDays: totalUsed,
      overnightDays: round1(overnight.days),
      upcoming: round1(vacationUpcoming + overnightUpcoming),
    },
    passQuota,
    notices,
  };
}

export interface NextLeaveInfo {
  leave: Leave;
  /** 시작일까지 남은 날 (출타 중이면 0) */
  daysUntil: number;
  ongoing: boolean;
}

/**
 * 다음 휴가: 아직 안 끝난 사용 출타(휴가·외박) 중 가장 가까운 것. 취소·외출·부여·날짜 없는 것은 빼요.
 * 지금 출타 중이면 그 출타를 돌려줘요.
 */
export function nextLeave(leaves: Leave[], today: ISODate, nowTime?: string): NextLeaveInfo | null {
  let best: Leave | null = null;
  let bestStage: LeaveStage | null = null;
  for (const l of leaves) {
    if (l.direction !== "used" || l.type === "outing" || !l.startDate) continue;
    const stage = leaveStage(l, today, nowTime);
    if (stage !== "upcoming" && stage !== "ongoing") continue;
    if (!best || compareISODate(l.startDate, best.startDate!) < 0) {
      best = l;
      bestStage = stage;
    }
  }
  if (!best) return null;
  const daysUntil = Math.max(0, diffDays(today, best.startDate!));
  return { leave: best, daysUntil, ongoing: bestStage === "ongoing" };
}

export interface TotalLeaveToDischarge {
  /** 휴가 일수 + 외박 일수 */
  total: number;
  /** 복무 중 받는 휴가 일수: 종류별 max(부여 + 예정 부여, 사용) 합 (연가 기본·신병위로·예정 포상 등 포함) */
  vacationDays: number;
  /** vacationDays 중 아직 확정 안 된 예정(계획) 부여로 늘어난 일수 */
  plannedVacationDays: number;
  /** 기록된 외박 일수 + 전역까지 남은 분기 정기외박(분기 1회·1박 2일 = 2일) */
  overnightDays: number;
  /** overnightDays 중 기록된 외박 일수 */
  recordedOvernightDays: number;
  /** overnightDays 중 아직 기록 없는 분기의 예상 정기외박 일수 (분기당 2일) */
  projectedOvernightDays: number;
  /** 아직 기록 없는 분기의 예상 정기외박 횟수 */
  projectedOvernightCount: number;
}

/**
 * 총 휴가일 (전역까지 외박 포함, 예정까지 전부).
 * - 휴가: 종류별로 (부여 + 예정 부여)와 사용 중 큰 값을 더해요 (부여 기록 없이 쓴 것도 빠지지 않게).
 *   예정된 사용(아직 안 다녀온 휴가)은 사용에 이미 들어 있어요.
 * - 외박: 취소 안 된 외박 기록의 일수(1박 2일 = 2일) + 오늘(입대 전이면 입대일) 분기부터 전역 분기까지
 *   정기외박 기록이 없는 분기마다 2일 (이번 분기는 정기외출로 막혔으면 빼요).
 */
export function totalLeaveToDischarge(leaves: Leave[], summary: LeaveSummary, today: ISODate, settings: ServiceSettings): TotalLeaveToDischarge {
  const vacationDays = round1(summary.balances.reduce((s, b) => s + Math.max(b.granted + b.planned, b.used), 0));
  const confirmedVacationDays = round1(summary.balances.reduce((s, b) => s + Math.max(b.granted, b.used), 0));
  const recordedOvernightDays = summary.overnight.days;

  const usedRegularQuarters = new Set<string>();
  for (const l of leaves) {
    if (l.status === "cancelled" || l.direction !== "used" || !l.startDate) continue;
    if (l.type === "overnight" && (l.subType ?? "regular") === "regular") usedRegularQuarters.add(quarterKeyOf(l.startDate));
  }

  const discharge = dischargeDate(settings.enlistmentDate, settings.serviceMonths);
  const from = compareISODate(today, settings.enlistmentDate) < 0 ? settings.enlistmentDate : today;
  const currentQuarter = quarterKeyOf(today);
  let projected = 0;
  if (compareISODate(from, discharge) <= 0) {
    const f = parseISODate(from);
    const d = parseISODate(discharge);
    const endIdx = d.year * 4 + Math.floor((d.month - 1) / 3);
    for (let idx = f.year * 4 + Math.floor((f.month - 1) / 3); idx <= endIdx; idx++) {
      const key = `${Math.floor(idx / 4)}-Q${(idx % 4) + 1}`;
      const blocked = key === currentQuarter && summary.passQuota?.regularOvernightBlockedByOuting;
      if (!usedRegularQuarters.has(key) && !blocked) projected++;
    }
  }
  const projectedOvernightDays = projected * REGULAR_OVERNIGHT_DAYS;
  const overnightDays = round1(recordedOvernightDays + projectedOvernightDays);
  return {
    total: round1(vacationDays + overnightDays),
    vacationDays,
    plannedVacationDays: round1(vacationDays - confirmedVacationDays),
    overnightDays,
    recordedOvernightDays,
    projectedOvernightDays,
    projectedOvernightCount: projected,
  };
}

/** 외박·외출 규정 검증 (경고/차단 메시지 목록 반환) */
export function validatePassUsage(
  leaves: Leave[],
  candidate: {
    type: LeaveType;
    subType?: LeaveSubType | null;
    direction: "granted" | "used";
    status: LeaveStatus;
    startDate: ISODate | null;
  },
  ignoreId?: string,
): string[] {
  if (candidate.direction !== "used" || candidate.status === "cancelled" || !candidate.startDate) return [];
  if (candidate.type !== "outing" && candidate.type !== "overnight") return [];

  const warnings: string[] = [];
  const d = candidate.startDate;
  const mk = monthKeyOf(d);
  const qk = quarterKeyOf(d);
  const active = leaves.filter((l) => l.id !== ignoreId && l.status !== "cancelled" && l.direction === "used" && l.startDate);

  const isRegularOuting = (l: Pick<Leave, "type" | "subType">) => l.type === "outing" && outingKindOf(l.subType) === "regular";

  if (candidate.type === "outing") {
    const kind = outingKindOf(candidate.subType);
    // 포상외출은 요일·횟수 제한이 없어요.
    if (kind === "reward") return warnings;
    if (kind === "regular") {
      if (!isWeekendISO(d)) {
        warnings.push("정기외출은 토요일·일요일만 사용할 수 있어요.");
      }
      const sameMonthRegularOvernight = active.some(
        (l) => l.type === "overnight" && (l.subType ?? "regular") === "regular" && monthKeyOf(l.startDate!) === mk,
      );
      if (sameMonthRegularOvernight) {
        warnings.push("같은 달에 정기외박이 있어 정기외출을 사용할 수 없어요.");
      }
      const sameMonthRegularOutings = active.filter((l) => isRegularOuting(l) && monthKeyOf(l.startDate!) === mk).length;
      if (sameMonthRegularOutings >= MONTH_REGULAR_OUTING_LIMIT) {
        warnings.push(`정기외출은 매달 ${MONTH_REGULAR_OUTING_LIMIT}회만 사용할 수 있어요.`);
      }
    } else {
      if (isWeekendISO(d)) {
        warnings.push("평일외출은 월~금요일에만 사용할 수 있어요.");
      }
      const sameMonthWeekdayOutings = active.filter(
        (l) => l.type === "outing" && outingKindOf(l.subType) === "weekday" && monthKeyOf(l.startDate!) === mk,
      ).length;
      if (sameMonthWeekdayOutings >= MONTH_WEEKDAY_OUTING_LIMIT) {
        warnings.push(`평일외출은 한 달에 ${MONTH_WEEKDAY_OUTING_LIMIT}회까지 사용할 수 있어요.`);
      }
    }
  }

  if (candidate.type === "overnight" && (candidate.subType ?? "regular") === "regular") {
    const sameQuarterOvernights = active.filter(
      (l) => l.type === "overnight" && (l.subType ?? "regular") === "regular" && quarterKeyOf(l.startDate!) === qk,
    ).length;
    if (sameQuarterOvernights >= QUARTER_REGULAR_OVERNIGHT_LIMIT) {
      warnings.push(`정기외박은 분기당 ${QUARTER_REGULAR_OVERNIGHT_LIMIT}회만 사용할 수 있어요.`);
    }
    const sameMonthRegularOutings = active.some((l) => isRegularOuting(l) && monthKeyOf(l.startDate!) === mk);
    if (sameMonthRegularOutings) {
      warnings.push("같은 달에 정기외출이 있어 정기외박을 사용할 수 없어요.");
    }
  }

  return warnings;
}

/** 기간에서 기본 일수 (휴가: 포함 일수, 외박: 박 수, 외출: null) */
/** 정기외박 1회 = 1박 2일 = 2일 */
export const REGULAR_OVERNIGHT_DAYS = 2;

/**
 * 외박 일수: 저장값(`days`)은 박 수라서 일수는 박 + 1이에요 (1박 2일 = 2일, 2박 3일 = 3일).
 * 박 수가 비어 있으면 정기외박 1회(2일)로 봐요.
 */
export function overnightDaysFromNights(nights: number | null | undefined): number {
  return round1((nights ?? REGULAR_OVERNIGHT_DAYS - 1) + 1);
}

/** 외박 일수 → 저장할 박 수 (2일 → 1박) */
export function overnightNightsFromDays(days: number): number {
  return round1(Math.max(0, days - 1));
}

/** 출타 하나의 일수 (외박은 박 + 1, 외출은 null) */
export function leaveDaysOf(l: Pick<Leave, "type" | "days">): number | null {
  if (l.type === "outing") return null;
  if (l.type === "overnight") return overnightDaysFromNights(l.days);
  return l.days;
}

export function defaultLeaveDays(type: LeaveType, start: ISODate, end: ISODate): number | null {
  if (type === "outing") return null;
  if (type === "overnight") return Math.max(1, diffDays(start, end));
  return Math.max(1, diffDays(start, end) + 1);
}

/** 입력 화면 기본 일수: 외박도 일수로 보여줘요 (토~일 1박 2일 → 2일) */
export function defaultLeaveInputDays(type: LeaveType, start: ISODate, end: ISODate): number | null {
  const stored = defaultLeaveDays(type, start, end);
  if (stored === null) return null;
  return type === "overnight" ? overnightDaysFromNights(stored) : stored;
}

export interface LeaveInput {
  type: LeaveType;
  subType?: LeaveSubType | null;
  direction: Leave["direction"];
  status: LeaveStatus;
  days: number | null;
  hours: number | null;
  startDate: ISODate | null;
  endDate: ISODate | null;
  boardMonth?: string | null;
  boardRound?: BoardRound | null;
  expiresOn?: ISODate | null;
  grantedRank?: Rank | null;
  grantId?: string | null;
  reason: string | null;
  memo: string | null;
}

/** 캘린더에 보이는 출타(사용·시작일 있음·취소 아님)면 연결 일정 내용, 아니면 null */
export function leaveEventPatch(leave: Leave): LinkedEventPatch | null {
  if (leave.direction !== "used" || !leave.startDate || leave.status === "cancelled") return null;
  if (leave.type === "outing") {
    const { startTime, endTime } = leaveTimeBounds(leave);
    return {
      title: leave.reason?.trim() || leaveTitle(leave),
      allDay: false,
      startAt: kstDateTimeISO(leave.startDate, startTime),
      endAt: kstDateTimeISO(leave.startDate, endTime),
    };
  }
  return {
    title: leave.reason?.trim() || leaveTitle(leave),
    allDay: true,
    startAt: kstMidnightISO(leave.startDate),
    endAt: kstMidnightISO(addDays(leave.endDate ?? leave.startDate, 1)),
  };
}

/**
 * 출타 추가·수정 변경분.
 * - 사용 출타(`direction === "used"`)이고 시작일이 있으면 캘린더 일정도 자동으로 추가·수정해요.
 * - 취소(`status === "cancelled"`)로 바꾸면 연결된 캘린더 일정을 지워요.
 */
export function saveLeaveChanges(
  records: MililogRecords,
  input: LeaveInput,
  meta: RowMeta,
  id?: string,
  opts: LinkEventOptions = {},
): RecordChanges {
  const changes = emptyChanges();
  const prev = id ? records.leaves.find((l) => l.id === id) : undefined;
  const endDate = input.startDate && input.endDate && input.endDate < input.startDate ? input.startDate : input.endDate;
  const autoExpiresOn =
    input.direction === "granted" && input.type === "reward"
      ? (input.expiresOn ?? (input.startDate ? addMonthsClamped(input.startDate, REWARD_VALID_MONTHS) : addMonthsClamped(meta.now.slice(0, 10), REWARD_VALID_MONTHS)))
      : (input.expiresOn ?? null);

  const leave: Leave = {
    id: prev?.id ?? meta.newId(),
    userId: prev?.userId ?? meta.userId,
    createdAt: prev?.createdAt ?? meta.now,
    updatedAt: meta.now,
    meritConversionId: prev?.meritConversionId ?? null,
    subType: input.subType ?? prev?.subType ?? null,
    boardMonth: input.boardMonth ?? prev?.boardMonth ?? null,
    boardRound: input.boardRound ?? prev?.boardRound ?? null,
    grantedRank: input.grantedRank ?? prev?.grantedRank ?? null,
    ...input,
    grantId:
      input.direction === "used" && isGrantTrackedLeaveType(input.type)
        ? (input.grantId !== undefined ? input.grantId : (prev?.grantId ?? null))
        : null,
    expiresOn: autoExpiresOn,
    endDate,
  };
  changes.upsert.leaves.push(leave);

  const patch = leaveEventPatch(leave);
  if (patch) {
    syncLinkedEvent(records, changes, { table: "leaves", id: leave.id, userId: leave.userId, category: "leave" }, patch, meta, opts);
  } else {
    for (const ev of linkedEvents(records, "leaves", leave.id)) changes.remove.calendarEvents.push(ev.id);
  }

  return changes;
}

/** 출타 삭제. 상점 전환으로 생긴 포상휴가면 그 전환 기록(-상점)도 같이 지워 상점을 돌려줘요. */
export function deleteLeaveChanges(records: MililogRecords, id: string): RecordChanges {
  const leave = records.leaves.find((l) => l.id === id);
  const changes = removeWithLinked(records, "leaves", "leaves", id);
  if (leave?.meritConversionId) changes.remove.meritPoints.push(leave.meritConversionId);
  return changes;
}

/**
 * 계획(예정)으로 넣어 둔 부여(위로·포상 등)를 실제로 받았을 때 확정해요.
 * 부여일이 오늘보다 뒤면 오늘로 당기고, 포상휴가 유효기간(6개월)은 확정한 부여일부터 다시 세요.
 */
export function confirmLeaveGrantChanges(records: MililogRecords, id: string, meta: RowMeta, today: ISODate): RecordChanges {
  const prev = records.leaves.find((l) => l.id === id);
  if (!prev || prev.direction !== "granted" || prev.status !== "planned") return emptyChanges();
  const date = !prev.startDate || prev.startDate > today ? today : prev.startDate;
  return saveLeaveChanges(
    records,
    {
      type: prev.type,
      subType: prev.subType ?? null,
      direction: "granted",
      status: "approved",
      days: prev.days,
      hours: prev.hours,
      startDate: date,
      endDate: date,
      boardMonth: prev.boardMonth ?? null,
      boardRound: prev.boardRound ?? null,
      expiresOn: prev.type === "reward" ? null : (prev.expiresOn ?? null),
      grantedRank: prev.grantedRank ?? null,
      reason: prev.reason,
      memo: prev.memo,
    },
    meta,
    prev.id,
  );
}

/** 부여 항목별로 잔여 일수를 추적할 수 있는 휴가 종류 */
export const GRANT_TRACKED_TYPES = ["reward", "consolation", "petition", "other"] as const;

export function isGrantTrackedLeaveType(type: LeaveType): boolean {
  return (GRANT_TRACKED_TYPES as readonly string[]).includes(type);
}

export function grantDisplayTitle(grant: Pick<Leave, "type" | "subType" | "direction" | "reason" | "boardMonth" | "boardRound">): string {
  const base = grant.reason?.trim() || leaveTitle(grant);
  const board = formatBoardLabel(grant.boardMonth, grant.boardRound);
  return board ? `${board} · ${base}` : base;
}

export interface GrantUsageSummary {
  grant: Leave;
  title: string;
  granted: number;
  used: number;
  remaining: number;
  planned: boolean;
  /** 월별 휴가 계획으로 이 항목에서 쓸 예정인 일수 (잔여에서는 빼지 않아요) */
  plannedUse: number;
}

/** 부여 항목(포상·위로·청원·기타)별 부여·사용·잔여 일수 집계 */
export function summarizeGrantUsage(
  leaves: Leave[],
  opts: { type?: LeaveType; excludeUsedId?: string } = {},
): GrantUsageSummary[] {
  const usedByGrant = new Map<string, number>();
  const plannedByGrant = new Map<string, number>();
  for (const l of leaves) {
    if (l.direction !== "used" || l.status === "cancelled" || !l.grantId) continue;
    if (opts.excludeUsedId && l.id === opts.excludeUsedId) continue;
    const d = leaveDaysOf(l) ?? 0;
    const target = isMonthPlan(l) ? plannedByGrant : usedByGrant;
    target.set(l.grantId, round1((target.get(l.grantId) ?? 0) + d));
  }
  return leaves
    .filter(
      (l) =>
        l.direction === "granted" &&
        l.status !== "cancelled" &&
        isGrantTrackedLeaveType(l.type) &&
        (!opts.type || l.type === opts.type),
    )
    .map((grant) => {
      const granted = grant.days ?? 0;
      const used = usedByGrant.get(grant.id) ?? 0;
      return {
        grant,
        title: grantDisplayTitle(grant),
        granted,
        used,
        remaining: round1(granted - used),
        planned: grant.status === "planned",
        plannedUse: plannedByGrant.get(grant.id) ?? 0,
      };
    });
}

/** 부여 항목 선택지 문구: "포상휴가 — 잔여 1/2일 · 계획" (월별 계획이 있으면 " · 사용 계획 1일") */
export function formatGrantOptionLabel(
  g: Pick<GrantUsageSummary, "title" | "granted" | "remaining" | "planned"> & { plannedUse?: number },
): string {
  const plan = g.plannedUse ? ` · 사용 계획 ${g.plannedUse}일` : "";
  return `${g.title} — 잔여 ${g.remaining}/${g.granted}일${g.planned ? " · 계획" : ""}${plan}`;
}

/** 목록 필터 칩 순서: 휴가(연가·위로·포상·외박·청원·기타) → 외출(정기·평일·포상) */
export const LEAVE_KIND_ORDER: LeaveKind[] = [
  ...VACATION_KINDS,
  ...LEGACY_VACATION_KINDS,
  ...OUTING_KINDS.map((k) => `outing:${k}` as const),
];

export interface LeaveKindCount {
  kind: LeaveKind;
  category: LeaveCategory;
  count: number;
  /** 휴가는 일 수, 외박은 박 수, 외출은 시간 (취소 제외) */
  amount: number;
}

export interface LeaveCategoryCounts {
  category: LeaveCategory;
  count: number;
  kinds: LeaveKindCount[];
}

/** 대분류(휴가·외출) → 세부 종류별 건수·합계. 기록 있는 것만 넣어요. */
export function countLeavesByKind(leaves: Leave[]): LeaveCategoryCounts[] {
  const map = new Map<LeaveKind, LeaveKindCount>();
  for (const l of leaves) {
    const kind = leaveKindOf(l);
    const c = map.get(kind) ?? { kind, category: leaveCategoryOf(l.type), count: 0, amount: 0 };
    c.count++;
    if (l.status !== "cancelled") c.amount += l.type === "outing" ? (l.hours ?? 0) : (leaveDaysOf(l) ?? 0);
    map.set(kind, c);
  }
  return (["vacation", "outing"] as const)
    .map((category) => {
      const kinds = LEAVE_KIND_ORDER.filter((k) => map.get(k)?.category === category).map((k) => ({
        ...map.get(k)!,
        amount: round1(map.get(k)!.amount),
      }));
      return { category, count: kinds.reduce((s, k) => s + k.count, 0), kinds };
    })
    .filter((c) => c.count > 0);
}
