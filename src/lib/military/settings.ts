import { isValidISODate, type ISODate } from "./date";
import type { PromotionRank } from "./ranks";

/** 육군 기본 복무기간 (개월) */
export const DEFAULT_SERVICE_MONTHS = 18;

/**
 * 계급별 최저 복무기간 (개월). 병장은 전역까지 남은 기간이에요.
 * 육군 18개월 기준: 이병 2 · 일병 6 · 상병 6 · 병장 4
 */
export const DEFAULT_RANK_MONTHS = {
  private: 2,
  private_first_class: 6,
  corporal: 6,
} as const;

/** 조기진급으로 한 계급에서 줄일 수 있는 최대 개월 수 */
export const MAX_EARLY_PROMOTION_MONTHS = 2;

export interface RankMonths {
  private: number;
  private_first_class: number;
  corporal: number;
}

export interface ServiceSettings {
  /** 입대일 */
  enlistmentDate: ISODate;
  /** 복무기간(개월). 기본 18 */
  serviceMonths: number;
  /** 계급별 복무기간(개월). 기본 2/6/6 */
  rankMonths: RankMonths;
  /**
   * 조기진급(진급단축): 계급별로 진급일을 몇 개월 앞당길지 (0~2).
   * 각 진급일은 "세기 시작한 달(1일 입대가 아니면 입대 다음 달) + 누적 기본 개월 - 단축 개월"의 1일이에요.
   * 단축은 그 계급 진급일에만 적용되고 다음 계급으로 이어지지 않아요.
   */
  earlyPromotion: Partial<Record<PromotionRank, number>>;
  /** 직접 지정한 진급일. 있으면 계산값과 단축보다 우선해요. */
  customPromotionDates: Partial<Record<PromotionRank, ISODate>>;
}

export function createServiceSettings(
  enlistmentDate: ISODate,
  overrides: Partial<Omit<ServiceSettings, "enlistmentDate">> = {},
): ServiceSettings {
  return {
    enlistmentDate,
    serviceMonths: overrides.serviceMonths ?? DEFAULT_SERVICE_MONTHS,
    rankMonths: { ...DEFAULT_RANK_MONTHS, ...overrides.rankMonths },
    earlyPromotion: { ...overrides.earlyPromotion },
    customPromotionDates: { ...overrides.customPromotionDates },
  };
}

export interface SettingsValidation {
  ok: boolean;
  errors: string[];
}

export function validateServiceSettings(settings: ServiceSettings): SettingsValidation {
  const errors: string[] = [];
  if (!isValidISODate(settings.enlistmentDate)) errors.push("입대일 형식이 올바르지 않아요.");
  if (!Number.isInteger(settings.serviceMonths) || settings.serviceMonths < 1 || settings.serviceMonths > 60) {
    errors.push("복무기간은 1~60개월 사이 정수여야 해요.");
  }
  const { private: p, private_first_class: pfc, corporal: c } = settings.rankMonths;
  for (const [label, v] of [
    ["이병", p],
    ["일병", pfc],
    ["상병", c],
  ] as const) {
    if (!Number.isInteger(v) || v < 1) errors.push(`${label} 복무기간은 1개월 이상 정수여야 해요.`);
  }
  if (p + pfc + c >= settings.serviceMonths) {
    errors.push("이병·일병·상병 기간의 합이 복무기간보다 짧아야 병장 기간이 남아요.");
  }
  for (const [rank, months] of Object.entries(settings.earlyPromotion)) {
    if (months === undefined) continue;
    if (!Number.isInteger(months) || months < 0 || months > MAX_EARLY_PROMOTION_MONTHS) {
      errors.push(`${rank} 조기진급 단축은 0~${MAX_EARLY_PROMOTION_MONTHS}개월이어야 해요.`);
    }
  }
  for (const [rank, date] of Object.entries(settings.customPromotionDates)) {
    if (date && !isValidISODate(date)) errors.push(`${rank} 직접 지정 진급일 형식이 올바르지 않아요.`);
  }
  return { ok: errors.length === 0, errors };
}
