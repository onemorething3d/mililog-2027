import { formatKoreanDate } from "@/components/common/ui";
import { formatDDay, type TimelineItem } from "@/lib/military";
import { cn } from "@/lib/utils";

/**
 * 복무 타임라인: 왼쪽 1px 레일 위의 표식 + 오른쪽 장부 줄(머리카락 선으로 구분).
 * 지난 단계는 잉크로 채우고, 지금은 앰버, 다음 단계는 빈 표식이에요.
 */
export function Timeline({ items }: { items: TimelineItem[] }) {
  return (
    <ol className="relative">
      {items.map((item, i) => {
        const last = i === items.length - 1;
        const dot =
          item.status === "past"
            ? "bg-foreground border-foreground"
            : item.status === "current"
              ? "bg-highlight border-highlight ring-4 ring-highlight/20 motion-safe:animate-[pulse_2.4s_ease-in-out_infinite]"
              : "bg-background border-input";
        const tag =
          item.promotion?.source === "early"
            ? `-${item.promotion.monthsShortened}개월`
            : item.promotion?.source === "custom"
              ? "지정"
              : null;
        return (
          <li key={`${item.kind}-${item.date}-${i}`} className="relative flex gap-4">
            {!last && (
              <span
                aria-hidden="true"
                className={cn("absolute top-[23px] -bottom-[23px] left-[5px] w-px", item.status === "past" ? "bg-foreground" : "bg-border")}
              />
            )}
            <span aria-hidden="true" className={cn("relative z-10 mt-[18px] size-[11px] shrink-0 rounded-full border", dot)} />
            <div className={cn("flex min-w-0 flex-1 items-baseline justify-between gap-3 py-3", !last && "border-b border-border")}>
              <div className="min-w-0">
                <p className={cn("text-[14px] font-bold tracking-[-0.02em]", item.status === "upcoming" && "text-muted-foreground")}>
                  {item.label}
                  {tag && <span className="ml-1.5 rounded-sm bg-highlight-soft px-1.5 py-0.5 text-[11px] font-semibold text-highlight">{tag}</span>}
                </p>
                <p className="tabular mt-0.5 text-xs text-muted-foreground">{formatKoreanDate(item.date)}</p>
              </div>
              {item.status !== "past" && (
                <span className={cn("tabular shrink-0 text-[13px] font-bold", item.status === "current" ? "text-highlight" : "text-muted-foreground")}>
                  {formatDDay(item.daysFromToday)}
                </span>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
