/**
 * 상점 적립·차감·유효기간(6개월)·상벌심의 회차(월 1·2차)와 포상휴가 전환 (상점 10점 → 포상휴가 1일).
 * 전환은 상점 -10×n 기록과 포상휴가 +n일 부여(한도 18일, 유효기간 6개월) 기록을 한 변경분으로 같이 넣고 지워요.
 */
import { compareISODate, diffDays, type ISODate } from "@/lib/military";
import { MERIT_POINTS_PER_REWARD_LEAVE_DAY, type BoardRound, type Leave, type MeritPoint } from "@/lib/domain/types";
import { emptyChanges, type MililogRecords, type RecordChanges } from "@/lib/calendar/records";
import { removeWithLinked, type RowMeta } from "./common";
import { addMonthsClamped, REWARD_LEAVE_CAP_DAYS, REWARD_VALID_MONTHS } from "./leave";

/** 상점 유효기간 (개월) */
export const MERIT_VALID_MONTHS = 6;

export function meritExpiresOn(p: Pick<MeritPoint, "occurredOn" | "expiresOn">): ISODate {
  return p.expiresOn ?? addMonthsClamped(p.occurredOn, MERIT_VALID_MONTHS);
}

export interface MeritAllocation {
  /** 확정 적립 상점마다 전환에 쓰이고 남은 점수 (id → 남은 점수) */
  remaining: Map<string, number>;
  /** 쓸 수 있는 적립 상점이 없어서 특정 상점에 배정하지 못한 전환 점수 (예전 데이터·날짜를 앞당긴 전환) */
  unallocatedConverted: number;
}

function byOldest(a: MeritPoint, b: MeritPoint): number {
  return (
    compareISODate(a.occurredOn, b.occurredOn) ||
    compareISODate(meritExpiresOn(a), meritExpiresOn(b)) ||
    a.createdAt.localeCompare(b.createdAt) ||
    a.id.localeCompare(b.id)
  );
}

/**
 * 포상휴가 전환은 가장 오래된 상점부터 써요(FIFO).
 * 전환마다 그날 유효한(받은 날 ≤ 전환일 ≤ 만료일) 확정 상점을 오래된 순서로 깎아요.
 * 전환에 쓰인 상점은 더 이상 없으니 유효·만료 예정 상점에서 빠져요.
 */
export function allocateMeritConversions(points: MeritPoint[]): MeritAllocation {
  const earns = points.filter((p) => !p.planned && p.kind === "earn").sort(byOldest);
  const converts = points.filter((p) => !p.planned && p.kind === "convert").sort(byOldest);
  const remaining = new Map(earns.map((p) => [p.id, p.points]));
  let unallocatedConverted = 0;
  for (const c of converts) {
    let need = -c.points;
    for (const e of earns) {
      if (need <= 0) break;
      const left = remaining.get(e.id) ?? 0;
      if (left <= 0) continue;
      if (compareISODate(e.occurredOn, c.occurredOn) > 0 || compareISODate(meritExpiresOn(e), c.occurredOn) < 0) continue;
      const take = Math.min(left, need);
      remaining.set(e.id, left - take);
      need -= take;
    }
    unallocatedConverted += Math.max(0, need);
  }
  return { remaining, unallocatedConverted };
}

/** 유효기간(6개월)과 전환(오래된 상점부터)을 반영한 가용 상점 잔액 (today 미지정 시 만료 없이) */
export function meritBalance(points: MeritPoint[], today?: ISODate): number {
  const { remaining, unallocatedConverted } = allocateMeritConversions(points);
  let activeEarn = 0;
  let deducted = 0;
  for (const p of points) {
    if (p.planned) continue;
    if (p.kind === "earn") {
      if (!today || compareISODate(meritExpiresOn(p), today) >= 0) activeEarn += remaining.get(p.id) ?? 0;
    } else if (p.kind === "deduct") {
      deducted += -p.points;
    }
  }
  return activeEarn - deducted - unallocatedConverted;
}

export interface MeritSummary {
  balance: number;
  /** 지금까지 받은 총 상점 (만료·전환·벌점과 관계없이 누적, 계획 제외) */
  totalEarned: number;
  /** 아직 유효하고 전환에 쓰지 않은 적립 상점 */
  earned: number;
  /** 전환에 쓰지 못하고 만료된 상점 */
  expiredEarned: number;
  deducted: number;
  /** 포상휴가로 전환에 쓴 상점 (점, 양수). 전환 1일 = 10점 */
  converted: number;
  /** 포상휴가로 전환한 일수 (전환 기록의 일수 합) */
  convertedDays: number;
  /** 곧 만료될(30일 이내) 적립 상점 (전환에 쓴 점수는 빼요) */
  expiringSoon: number;
  /** 지금 상점으로 바꿀 수 있는 포상휴가 일수 */
  convertibleDays: number;
  /** 다음 1일까지 모자란 점수 */
  pointsToNextDay: number;
  /** 계획(예정) 상점 합 */
  plannedEarned: number;
  /** 계획(예정) 벌점 합 (양수) */
  plannedDeducted: number;
  /** 계획까지 다 받으면 될 잔액 */
  expectedBalance: number;
  /** 계획까지 반영한 포상휴가 전환 가능 일수 */
  expectedConvertibleDays: number;
}

export function summarizeMerits(points: MeritPoint[], today?: ISODate): MeritSummary {
  const { remaining, unallocatedConverted } = allocateMeritConversions(points);
  let earned = 0;
  let totalEarned = 0;
  let expiredEarned = 0;
  let expiringSoon = 0;
  let deducted = 0;
  let converted = 0;
  let convertedDays = 0;
  let plannedEarned = 0;
  let plannedDeducted = 0;
  for (const p of points) {
    if (p.planned) {
      if (p.points > 0) plannedEarned += p.points;
      else plannedDeducted += -p.points;
      continue;
    }
    if (p.kind === "earn") {
      const exp = meritExpiresOn(p);
      const left = remaining.get(p.id) ?? 0;
      totalEarned += p.points;
      if (today && compareISODate(exp, today) < 0) {
        expiredEarned += left;
      } else {
        earned += left;
        if (today && diffDays(today, exp) <= 30) expiringSoon += left;
      }
    } else if (p.kind === "deduct") {
      deducted += -p.points;
    } else {
      converted += -p.points;
      convertedDays += p.convertedLeaveDays ?? -p.points / MERIT_POINTS_PER_REWARD_LEAVE_DAY;
    }
  }
  const balance = earned - deducted - unallocatedConverted;
  const convertibleDays = Math.max(0, Math.floor(balance / MERIT_POINTS_PER_REWARD_LEAVE_DAY));
  const rest = ((balance % MERIT_POINTS_PER_REWARD_LEAVE_DAY) + MERIT_POINTS_PER_REWARD_LEAVE_DAY) % MERIT_POINTS_PER_REWARD_LEAVE_DAY;
  return {
    balance,
    totalEarned,
    earned,
    expiredEarned,
    deducted,
    converted,
    convertedDays,
    expiringSoon,
    convertibleDays,
    pointsToNextDay: balance < 0 ? MERIT_POINTS_PER_REWARD_LEAVE_DAY - balance : MERIT_POINTS_PER_REWARD_LEAVE_DAY - rest,
    plannedEarned,
    plannedDeducted,
    expectedBalance: balance + plannedEarned - plannedDeducted,
    expectedConvertibleDays: Math.max(0, Math.floor((balance + plannedEarned - plannedDeducted) / MERIT_POINTS_PER_REWARD_LEAVE_DAY)),
  };
}

export interface MeritInput {
  kind: "earn" | "deduct";
  /** 양수로 받아요. 차감이면 음수로 저장해요 */
  points: number;
  occurredOn: ISODate;
  boardMonth?: string | null;
  boardRound?: BoardRound | null;
  expiresOn?: ISODate | null;
  reason: string | null;
  memo?: string | null;
  /** 계획(예정)으로 넣기 */
  planned?: boolean;
}

export function addMeritChanges(input: MeritInput, meta: RowMeta): RecordChanges {
  const abs = Math.abs(Math.trunc(input.points));
  if (abs === 0) throw new RangeError("상점은 1점 이상이어야 해요.");
  const changes = emptyChanges();
  changes.upsert.meritPoints.push({
    id: meta.newId(),
    userId: meta.userId,
    createdAt: meta.now,
    updatedAt: meta.now,
    kind: input.kind,
    points: input.kind === "earn" ? abs : -abs,
    occurredOn: input.occurredOn,
    boardMonth: input.boardMonth ?? null,
    boardRound: input.boardRound ?? null,
    expiresOn: input.kind === "earn" ? (input.expiresOn ?? addMonthsClamped(input.occurredOn, MERIT_VALID_MONTHS)) : null,
    reason: input.reason,
    convertedLeaveDays: null,
    memo: input.memo ?? null,
    ...(input.planned ? { planned: true } : {}),
  });
  return changes;
}

/** 상·벌점 수정 (구분·점수·날짜·심의·사유). 전환 기록은 고치지 않아요(지우고 다시 전환). */
export function updateMeritChanges(records: MililogRecords, id: string, input: MeritInput, now: string): RecordChanges {
  const changes = emptyChanges();
  const prev = records.meritPoints.find((p) => p.id === id);
  if (!prev || prev.kind === "convert") return changes;
  const abs = Math.abs(Math.trunc(input.points));
  if (abs === 0) throw new RangeError("상점은 1점 이상이어야 해요.");
  const dateChanged = prev.occurredOn !== input.occurredOn;
  changes.upsert.meritPoints.push({
    ...prev,
    updatedAt: now,
    kind: input.kind,
    points: input.kind === "earn" ? abs : -abs,
    occurredOn: input.occurredOn,
    boardMonth: input.boardMonth ?? null,
    boardRound: input.boardRound ?? null,
    expiresOn:
      input.kind === "earn"
        ? (input.expiresOn ?? (dateChanged || !prev.expiresOn ? addMonthsClamped(input.occurredOn, MERIT_VALID_MONTHS) : prev.expiresOn))
        : null,
    reason: input.reason,
    memo: input.memo ?? prev.memo,
    planned: Boolean(input.planned),
  });
  return changes;
}

/**
 * 계획 상·벌점을 실제로 받았을 때 확정해요. 날짜를 주면 그날로 바꾸고 유효기간(6개월)도 그날부터 다시 세요.
 */
export function confirmMeritChanges(records: MililogRecords, id: string, now: string, date?: ISODate): RecordChanges {
  const changes = emptyChanges();
  const prev = records.meritPoints.find((p) => p.id === id);
  if (!prev || !prev.planned) return changes;
  const occurredOn = date ?? prev.occurredOn;
  changes.upsert.meritPoints.push({
    ...prev,
    updatedAt: now,
    planned: false,
    occurredOn,
    expiresOn: prev.kind === "earn" ? addMonthsClamped(occurredOn, MERIT_VALID_MONTHS) : null,
  });
  return changes;
}

export type ConversionResult = { ok: true; changes: RecordChanges; merit: MeritPoint; leave: Leave } | { ok: false; error: string };

/** 상점 → 포상휴가 전환. 잔액이 모자라거나 포상휴가 한도(18일)를 넘으면 거절해요. */
export function planMeritConversion(
  records: MililogRecords,
  input: { days: number; date: ISODate; boardMonth?: string | null; boardRound?: BoardRound | null },
  meta: RowMeta,
): ConversionResult {
  const days = Math.trunc(input.days);
  if (days < 1) return { ok: false, error: "1일 이상 전환할 수 있어요." };
  const need = days * MERIT_POINTS_PER_REWARD_LEAVE_DAY;
  const balance = meritBalance(records.meritPoints, input.date);
  if (balance < need) return { ok: false, error: `상점이 모자라요 (필요 ${need}점, 보유 ${balance}점).` };

  // 계획(예정) 포상휴가는 아직 받은 게 아니라 한도에 넣지 않아요 (현황의 포상휴가 부여와 같은 기준).
  const currentRewardGranted = records.leaves
    .filter((l) => l.status !== "cancelled" && l.status !== "planned" && l.type === "reward" && l.direction === "granted")
    .reduce((s, l) => s + (l.days ?? 0), 0);
  if (currentRewardGranted + days > REWARD_LEAVE_CAP_DAYS) {
    const left = Math.max(0, REWARD_LEAVE_CAP_DAYS - currentRewardGranted);
    return { ok: false, error: `포상휴가는 최대 ${REWARD_LEAVE_CAP_DAYS}일까지 받을 수 있어요 (남은 한도 ${left}일).` };
  }

  const merit: MeritPoint = {
    id: meta.newId(),
    userId: meta.userId,
    createdAt: meta.now,
    updatedAt: meta.now,
    kind: "convert",
    points: -need,
    occurredOn: input.date,
    boardMonth: input.boardMonth ?? null,
    boardRound: input.boardRound ?? null,
    expiresOn: null,
    reason: `포상휴가 ${days}일 전환`,
    convertedLeaveDays: days,
    memo: null,
  };
  const leave: Leave = {
    id: meta.newId(),
    userId: meta.userId,
    createdAt: meta.now,
    updatedAt: meta.now,
    type: "reward",
    subType: null,
    status: "approved",
    direction: "granted",
    days,
    hours: null,
    startDate: input.date,
    endDate: input.date,
    meritConversionId: merit.id,
    boardMonth: input.boardMonth ?? null,
    boardRound: input.boardRound ?? null,
    expiresOn: addMonthsClamped(input.date, REWARD_VALID_MONTHS),
    grantedRank: null,
    reason: `상점 ${need}점 전환`,
    memo: null,
  };
  const changes = emptyChanges();
  changes.upsert.meritPoints.push(merit);
  changes.upsert.leaves.push(leave);
  return { ok: true, changes, merit, leave };
}

/** 상점 기록 삭제. 전환 기록이면 그 전환으로 생긴 포상휴가도 같이 지워요. */
export function deleteMeritChanges(records: MililogRecords, id: string): RecordChanges {
  const changes = emptyChanges();
  changes.remove.meritPoints.push(id);
  // 포상휴가에 연결된 캘린더 일정이 있으면 같이 지워요 (남기면 연결 기록 없는 일정이 돼요).
  for (const l of records.leaves) if (l.meritConversionId === id) removeWithLinked(records, "leaves", "leaves", l.id, changes);
  return changes;
}

export interface ExpiringMerit {
  point: MeritPoint;
  /** 전환에 쓰고 남은, 실제로 만료될 점수 */
  points: number;
  expiresOn: ISODate;
  /** 만료까지 남은 일수 (0 = 오늘 만료) */
  daysLeft: number;
}

/** 30일(기본) 안에 만료되는 확정 상점(전환에 다 쓴 상점은 빼요), 만료가 가까운 순 (summarizeMerits의 expiringSoon과 같은 기준) */
export function expiringSoonMerits(points: MeritPoint[], today: ISODate, withinDays = 30): ExpiringMerit[] {
  const { remaining } = allocateMeritConversions(points);
  const out: ExpiringMerit[] = [];
  for (const p of points) {
    if (p.planned || p.kind !== "earn") continue;
    const left = remaining.get(p.id) ?? 0;
    if (left <= 0) continue;
    const exp = meritExpiresOn(p);
    if (compareISODate(exp, today) < 0) continue;
    const daysLeft = diffDays(today, exp);
    if (daysLeft <= withinDays) out.push({ point: p, points: left, expiresOn: exp, daysLeft });
  }
  return out.sort((a, b) => a.expiresOn.localeCompare(b.expiresOn) || b.points - a.points);
}
