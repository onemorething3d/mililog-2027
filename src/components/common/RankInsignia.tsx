import { rankInfo, type Rank } from "@/lib/military";

/** 계급장: 이병 1줄 ~ 병장 4줄. 작대기는 촘촘하게 붙여 그려요. */
export function RankInsignia({ rank, size = 48, inverted = false }: { rank: Rank; size?: number; inverted?: boolean }) {
  const bars = rankInfo(rank).order + 1;
  const barH = 4.5;
  const gap = 2;
  const total = bars * barH + (bars - 1) * gap;
  const startY = (40 - total) / 2;
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} role="img" aria-label={`${rankInfo(rank).label} 계급장`} className="shrink-0">
      <rect
        x="0.5"
        y="0.5"
        width="39"
        height="39"
        rx="7"
        className={inverted ? "fill-on-hero/15 stroke-on-hero/25" : "fill-none stroke-input"}
        strokeWidth="1"
      />
      {Array.from({ length: bars }, (_, i) => (
        <rect key={i} x="11" y={startY + i * (barH + gap)} width="18" height={barH} rx="0.75" className={inverted ? "fill-on-hero" : "fill-foreground"} />
      ))}
    </svg>
  );
}
