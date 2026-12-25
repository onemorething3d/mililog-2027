import {
  PROMOTION_RANKS,
  createServiceSettings,
  isValidISODate,
  validateServiceSettings,
  type PromotionRank,
  type ServiceSettings,
} from "@/lib/military";
import { DEFAULT_PREFS, parsePrefs, parseWeekStart, type MililogPrefs } from "./prefs-store";

/** 저장된 JSON(로컬·서버)을 안전하게 ServiceSettings로 바꿔요. 이상하면 null. */
export function parseStoredSettings(raw: unknown): ServiceSettings | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.enlistmentDate !== "string" || !isValidISODate(r.enlistmentDate)) return null;

  const rankMonths =
    r.rankMonths && typeof r.rankMonths === "object" ? (r.rankMonths as ServiceSettings["rankMonths"]) : undefined;

  const earlyPromotion: Partial<Record<PromotionRank, number>> = {};
  const customPromotionDates: Partial<Record<PromotionRank, string>> = {};
  const early = (r.earlyPromotion ?? {}) as Record<string, unknown>;
  const custom = (r.customPromotionDates ?? {}) as Record<string, unknown>;
  for (const rank of PROMOTION_RANKS) {
    const months = early[rank];
    if (typeof months === "number" && months > 0) earlyPromotion[rank] = months;
    const date = custom[rank];
    if (typeof date === "string" && isValidISODate(date)) customPromotionDates[rank] = date;
  }

  const settings = createServiceSettings(r.enlistmentDate, {
    serviceMonths: typeof r.serviceMonths === "number" ? r.serviceMonths : undefined,
    rankMonths,
    earlyPromotion,
    customPromotionDates,
  });
  return validateServiceSettings(settings).ok ? settings : null;
}

/** Supabase `service_profiles` 행 (snake_case) */
export interface ServiceProfileRow {
  user_id: string;
  enlistment_date: string;
  service_months: number;
  rank_months: ServiceSettings["rankMonths"];
  early_promotion: ServiceSettings["earlyPromotion"];
  custom_promotion_dates: ServiceSettings["customPromotionDates"];
  /** 기본 연가 일수 (0003). numeric이라 문자열로 올 수 있고, 마이그레이션 전 DB에는 없어요 */
  annual_leave_days?: number | string | null;
  /** 기본 신병위로 일수 (0005). numeric이라 문자열로 올 수 있고, 마이그레이션 전 DB에는 없어요 */
  recruit_consolation_days?: number | string | null;
  /** 달력 주 시작 요일 0·1 (0004). 마이그레이션 전 DB에는 없어요 */
  week_starts_on?: number | null;
  updated_at?: string;
}

/** 설정(+기기 공통 설정)을 `service_profiles` 행으로. prefs를 안 주면 연가 일수 컬럼은 건드리지 않아요. */
export function settingsToProfileRow(userId: string, s: ServiceSettings, prefs?: MililogPrefs): ServiceProfileRow {
  const row: ServiceProfileRow = {
    user_id: userId,
    enlistment_date: s.enlistmentDate,
    service_months: s.serviceMonths,
    rank_months: s.rankMonths,
    early_promotion: s.earlyPromotion,
    custom_promotion_dates: s.customPromotionDates,
  };
  if (prefs) {
    row.annual_leave_days = prefs.annualLeaveDays;
    row.recruit_consolation_days = prefs.recruitConsolationDays;
    row.week_starts_on = prefs.weekStartsOn;
  }
  return row;
}

/**
 * 행의 기기 공통 설정. 컬럼이 하나도 없으면(마이그레이션 전) null → 로컬 값을 그대로 써요.
 * 일부만 있으면 없는 값은 `fallback`(보통 이 기기 값)으로 채워요.
 */
export function profileRowToPrefs(row: ServiceProfileRow, fallback: MililogPrefs = DEFAULT_PREFS): MililogPrefs | null {
  const raw = row.annual_leave_days;
  const rawRecruit = row.recruit_consolation_days;
  const hasDays = !(raw === undefined || raw === null || raw === "");
  const hasRecruit = !(rawRecruit === undefined || rawRecruit === null || rawRecruit === "");
  const week = parseWeekStart(row.week_starts_on);
  if (!hasDays && !hasRecruit && week === null) return null;
  return parsePrefs({
    annualLeaveDays: hasDays ? (typeof raw === "string" ? Number(raw) : raw) : fallback.annualLeaveDays,
    recruitConsolationDays: hasRecruit ? (typeof rawRecruit === "string" ? Number(rawRecruit) : rawRecruit) : fallback.recruitConsolationDays,
    weekStartsOn: week ?? fallback.weekStartsOn,
  });
}

export function profileRowToSettings(row: ServiceProfileRow): ServiceSettings | null {
  return parseStoredSettings({
    enlistmentDate: row.enlistment_date,
    serviceMonths: row.service_months,
    rankMonths: row.rank_months,
    earlyPromotion: row.early_promotion,
    customPromotionDates: row.custom_promotion_dates,
  });
}
