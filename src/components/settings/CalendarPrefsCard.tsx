"use client";

import { CalendarDays } from "lucide-react";
import { SegmentedTabs } from "@/components/common/SegmentedTabs";
import { Card, CardTitle } from "@/components/common/ui";
import { usePrefs } from "@/lib/hooks/use-service";
import type { WeekStart } from "@/lib/storage/prefs-store";
import { savePrefs } from "@/lib/storage/remote-sync";

const WEEK_START_ITEMS = [
  { value: "0", label: "일요일" },
  { value: "1", label: "월요일" },
] as const;

/** 달력 보기 설정. 바로 저장되고 로그인하면 다른 기기에도 맞춰져요. */
export function CalendarPrefsCard() {
  const prefs = usePrefs();
  if (!prefs) return null;
  return (
    <div id="calendar-prefs" className="scroll-mt-20">
      <Card>
        <CardTitle icon={<CalendarDays />}>
          주 시작 요일
        </CardTitle>
        <SegmentedTabs
          label="주 시작 요일"
          value={String(prefs.weekStartsOn) as "0" | "1"}
          onChange={(v) => void savePrefs({ ...prefs, weekStartsOn: Number(v) as WeekStart })}
          items={WEEK_START_ITEMS}
        />
      </Card>
    </div>
  );
}
