/** 육군 병 계급 */
export type Rank = "private" | "private_first_class" | "corporal" | "sergeant";

/** 진급으로 올라가는 계급 (이병은 입대일에 자동으로 달아요) */
export type PromotionRank = Exclude<Rank, "private">;

export interface RankInfo {
  id: Rank;
  label: string; // 이병
  shortLabel: string; // 이
  order: number;
}

export const RANKS: readonly RankInfo[] = [
  { id: "private", label: "이병", shortLabel: "이", order: 0 },
  { id: "private_first_class", label: "일병", shortLabel: "일", order: 1 },
  { id: "corporal", label: "상병", shortLabel: "상", order: 2 },
  { id: "sergeant", label: "병장", shortLabel: "병", order: 3 },
] as const;

export const PROMOTION_RANKS: readonly PromotionRank[] = ["private_first_class", "corporal", "sergeant"];

export function rankInfo(rank: Rank): RankInfo {
  const info = RANKS.find((r) => r.id === rank);
  if (!info) throw new RangeError(`알 수 없는 계급이에요: ${rank}`);
  return info;
}

export function rankLabel(rank: Rank): string {
  return rankInfo(rank).label;
}

/** 바로 아래 계급 (일병 → 이병) */
export function previousRank(rank: PromotionRank): Rank {
  return RANKS[rankInfo(rank).order - 1].id;
}
