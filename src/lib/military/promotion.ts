import { compareISODate, diffDays, firstOfMonthAfter, maxISODate, parseISODate, type ISODate } from "./date";
import { PROMOTION_RANKS, previousRank, rankLabel, type PromotionRank, type Rank } from "./ranks";
import { MAX_EARLY_PROMOTION_MONTHS, type ServiceSettings } from "./settings";

export type PromotionSource = "standard" | "early" | "custom";

export interface PromotionEntry {
  rank: PromotionRank;
  /** 실제로 쓰는 진급일 */
  date: ISODate;
  /** 단축·지정 없이 기본 규칙으로 계산한 진급일 */
  standardDate: ISODate;
  /** 기본 진급일보다 며칠 빠른지 (늦으면 음수) */
  daysEarlier: number;
  /** 실제로 적용된 단축 개월 수 */
  monthsShortened: number;
  source: PromotionSource;
}

export interface PromotionSchedule {
  entries: PromotionEntry[];
  warnings: string[];
}

/** 입대 후 해당 계급까지 누적 기본 개월 수 (일병 2, 상병 8, 병장 14) */
export function cumulativeMonthsUntil(rank: PromotionRank, settings: ServiceSettings): number {
  const m = settings.rankMonths;
  switch (rank) {
    case "private_first_class":
      return m.private;
    case "corporal":
      return m.private + m.private_first_class;
    case "sergeant":
      return m.private + m.private_first_class + m.corporal;
  }
}

/**
 * 진급 복무기간을 세기 시작하는 달의 1일.
 * 1일에 입대하면 입대한 달부터, 아니면 그 달은 빼고 다음 달부터 세요.
 * 예) 2026-02-01 입대 → 2026-02-01, 2026-02-02 입대 → 2026-03-01
 */
export function promotionCountStart(enlistmentDate: ISODate): ISODate {
  return firstOfMonthAfter(enlistmentDate, parseISODate(enlistmentDate).day === 1 ? 0 : 1);
}

/**
 * 기본 진급일: 복무기간을 세기 시작한 달부터 누적 개월이 지난 달의 1일.
 * 예) 2026-02-02 입대 → 일병 2026-05-01, 상병 2026-11-01, 병장 2027-05-01
 *     2026-02-01 입대 → 일병 2026-04-01, 상병 2026-10-01, 병장 2027-04-01
 */
export function standardPromotionDate(rank: PromotionRank, settings: ServiceSettings): ISODate {
  return firstOfMonthAfter(promotionCountStart(settings.enlistmentDate), cumulativeMonthsUntil(rank, settings));
}

function clampShortening(months: number | undefined): number {
  if (!months || !Number.isFinite(months)) return 0;
  return Math.max(0, Math.min(MAX_EARLY_PROMOTION_MONTHS, Math.trunc(months)));
}

/**
 * 조기진급·직접 지정까지 반영한 진급 일정.
 *
 * 규칙
 * 1. 직접 지정한 날짜가 있으면 그 날짜를 써요. 단, 바로 아래 계급 진급일(이병은 입대일)보다
 *    늦어야 하고, 아니면 무시하고 경고를 남겨요.
 * 2. 없으면 기본 진급일(복무 개월은 `promotionCountStart`부터 세요)에서 단축 개월만큼 앞당긴 달의 1일이에요.
 *    아래 계급에서 최소 1개월은 지내도록 너무 많이 줄인 단축은 줄여서 적용하고 경고를 남겨요.
 * 3. 전역일은 이 일정과 상관없이 복무기간 기준 그대로예요.
 */
export function buildPromotionSchedule(settings: ServiceSettings): PromotionSchedule {
  const entries: PromotionEntry[] = [];
  const warnings: string[] = [];
  let prevDate: ISODate = settings.enlistmentDate;
  const countStart = promotionCountStart(settings.enlistmentDate);

  for (const rank of PROMOTION_RANKS) {
    const standardDate = standardPromotionDate(rank, settings);
    const custom = settings.customPromotionDates[rank];
    const label = rankLabel(rank);
    const prevLabel = rankLabel(previousRank(rank));
    let entry: PromotionEntry | null = null;

    if (custom) {
      if (compareISODate(custom, prevDate) > 0) {
        entry = {
          rank,
          date: custom,
          standardDate,
          daysEarlier: diffDays(custom, standardDate),
          monthsShortened: 0,
          source: "custom",
        };
      } else {
        warnings.push(`${label} 지정 진급일(${custom})이 ${prevLabel} 시작일(${prevDate})보다 늦지 않아 무시했어요.`);
      }
    }

    if (!entry) {
      const requested = clampShortening(settings.earlyPromotion[rank]);
      const base = cumulativeMonthsUntil(rank, settings);
      // 아래 계급에서 최소 한 달: 아래 계급 시작 달의 다음 달 1일보다 빠를 수 없어요.
      // 이병은 세기 시작한 달부터 한 달이에요 (1일 입대가 아니면 입대한 달은 빼요).
      const earliest = firstOfMonthAfter(maxISODate(prevDate, countStart), 1);
      let applied = requested;
      let date = firstOfMonthAfter(countStart, base - applied);
      while (applied > 0 && compareISODate(date, earliest) < 0) {
        applied -= 1;
        date = firstOfMonthAfter(countStart, base - applied);
      }
      if (applied < requested) {
        warnings.push(`${label} 조기진급은 ${prevLabel} 기간이 너무 짧아져서 ${requested}개월 대신 ${applied}개월만 적용했어요.`);
      }
      if (compareISODate(date, prevDate) <= 0) {
        // 직접 지정한 아래 계급 진급일이 기본 진급일보다 늦은 경우: 최소 한 달 뒤로 밀어요.
        date = earliest;
        warnings.push(`${label} 진급일이 ${prevLabel} 진급일보다 빨라서 ${date}로 맞췄어요.`);
      }
      entry = {
        rank,
        date,
        standardDate,
        daysEarlier: diffDays(date, standardDate),
        monthsShortened: applied,
        source: applied > 0 ? "early" : "standard",
      };
    }

    entries.push(entry);
    prevDate = entry.date;
  }

  return { entries, warnings };
}

/** 특정 날짜의 계급과 그 계급을 단 날 */
export function rankOn(
  date: ISODate,
  settings: ServiceSettings,
  schedule: PromotionSchedule = buildPromotionSchedule(settings),
): { rank: Rank; since: ISODate } {
  let current: { rank: Rank; since: ISODate } = { rank: "private", since: settings.enlistmentDate };
  for (const entry of schedule.entries) {
    if (compareISODate(entry.date, date) <= 0) current = { rank: entry.rank, since: entry.date };
  }
  return current;
}

export interface EarlyPromotionScenario {
  label: string;
  earlyPromotion: Partial<Record<PromotionRank, number>>;
  schedule: PromotionSchedule;
  /** 기본 일정 대비 병장을 며칠 먼저 다는지 */
  sergeantDaysEarlier: number;
}

/**
 * 조기진급 시뮬레이션: 상병·병장 진급을 0~2개월 줄였을 때의 일정 비교.
 * 직접 지정 날짜는 빼고 순수하게 단축 효과만 보여줘요.
 */
export function simulateEarlyPromotion(settings: ServiceSettings): EarlyPromotionScenario[] {
  const scenarios: EarlyPromotionScenario[] = [];
  for (let corporal = 0; corporal <= MAX_EARLY_PROMOTION_MONTHS; corporal++) {
    for (let sergeant = 0; sergeant <= MAX_EARLY_PROMOTION_MONTHS; sergeant++) {
      const earlyPromotion = { corporal, sergeant };
      const schedule = buildPromotionSchedule({ ...settings, earlyPromotion, customPromotionDates: {} });
      const sgt = schedule.entries.find((e) => e.rank === "sergeant")!;
      const parts = [corporal ? `상병 -${corporal}개월` : "", sergeant ? `병장 -${sergeant}개월` : ""].filter(Boolean);
      scenarios.push({
        label: parts.length ? parts.join(" · ") : "기본",
        earlyPromotion,
        schedule,
        sergeantDaysEarlier: sgt.daysEarlier,
      });
    }
  }
  return scenarios;
}
