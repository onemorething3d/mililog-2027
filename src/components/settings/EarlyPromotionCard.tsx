"use client";

import { useMemo } from "react";
import { Card, CardTitle } from "@/components/common/ui";
import { simulateEarlyPromotion, type ServiceSettings } from "@/lib/military";
import { cn } from "@/lib/utils";

/** 조기진급 개월 수별 진급일 비교 (설정 화면) */
export function EarlyPromotionCard({ settings }: { settings: ServiceSettings }) {
  const rows = useMemo(() => {
    const scenarios = simulateEarlyPromotion(settings);
    return (["corporal", "sergeant"] as const).map((rank) => ({
      rank,
      label: rank === "corporal" ? "상병" : "병장",
      cells: [0, 1, 2].map((months) => {
        const s = scenarios.find(
          (x) => (x.earlyPromotion[rank] ?? 0) === months && (x.earlyPromotion[rank === "corporal" ? "sergeant" : "corporal"] ?? 0) === 0,
        )!;
        const entry = s.schedule.entries.find((e) => e.rank === rank)!;
        return {
          months,
          date: entry.date,
          applied: entry.monthsShortened === months,
        };
      }),
      current: settings.customPromotionDates[rank] ? null : (settings.earlyPromotion[rank] ?? 0),
    }));
  }, [settings]);

  return (
    <Card>
      <CardTitle>조기진급 시뮬레이션</CardTitle>
      <table className="tabular w-full text-sm">
        <thead>
          <tr className="text-[12px] text-muted-foreground">
            <th className="pb-2 text-left font-medium">진급</th>
            <th className="pb-2 font-medium">기본</th>
            <th className="pb-2 font-medium">-1개월</th>
            <th className="pb-2 font-medium">-2개월</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.rank} className="border-t border-border">
              <th scope="row" className="py-2.5 text-left font-bold">
                {row.label}
              </th>
              {row.cells.map((c) => (
                <td key={c.months} className="py-2.5 text-center">
                  <span
                    className={cn(
                      "inline-block rounded-sm px-2 py-1 text-[13px]",
                      row.current === c.months
                        ? "bg-foreground font-bold text-background"
                        : c.applied
                          ? "font-medium"
                          : "text-faint line-through",
                    )}
                  >
                    {c.date.slice(2).replaceAll("-", ".")}
                  </span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
