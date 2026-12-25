"use client";

import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import type { MililogRecords } from "@/lib/calendar/records";
import { useNowTime } from "@/lib/hooks/use-service";
import {
  formatDDay,
  parseISODate,
  type ISODate,
  type ServiceSettings,
} from "@/lib/military";
import type { MililogPrefs } from "@/lib/storage/prefs-store";
import {
  dayOfWeekISO,
  groupMonthPlans,
  leaveDaysOf,
  nextLeave,
  summarizeDuties,
  summarizeLeaves,
  summarizeMerits,
  totalLeaveToDischarge,
} from "@/lib/tracker";

const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];

/** `12. 20. (토)` */
function shortDate(iso: ISODate): string {
  const { month, day } = parseISODate(iso);
  return `${month}. ${day}. (${WEEKDAY[dayOfWeekISO(iso)]})`;
}

/** 홈 2x2: 다음휴가 / 총 휴가일 / 상점 / 이번달 근무 */
export function TrackerSummary({
  records,
  prefs,
  settings,
  today,
}: {
  records: MililogRecords;
  prefs: MililogPrefs;
  settings: ServiceSettings;
  today: ISODate;
}) {
  const nowTime = useNowTime();
  const leave = useMemo(
    () => summarizeLeaves(records.leaves, { ...prefs, today, settings }),
    [records.leaves, prefs, today, settings],
  );
  const next = useMemo(
    () => nextLeave(records.leaves, today, nowTime ?? undefined),
    [records.leaves, today, nowTime],
  );
  const total = useMemo(
    () => totalLeaveToDischarge(records.leaves, leave, today, settings),
    [records.leaves, leave, today, settings],
  );
  const merit = useMemo(
    () => summarizeMerits(records.meritPoints, today),
    [records.meritPoints, today],
  );
  const duty = useMemo(
    () => summarizeDuties(records.duties, today.slice(0, 7)),
    [records.duties, today],
  );

  const monthPlanDays = useMemo(
    () => groupMonthPlans(records, today).find((g) => g.month === today.slice(0, 7))?.plannedDays ?? 0,
    [records, today],
  );
  const nextSub = next
    ? `${shortDate(next.leave.startDate!)} · ${leaveDaysOf(next.leave) ?? 0}일`
    : monthPlanDays > 0
      ? `이번 달 계획 ${monthPlanDays}일`
      : "예정 없음";

  return (
    <div
      className="ledger-grid grid-cols-2 border-y border-border sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4"
      data-testid="tracker-summary"
    >
      <Tile
        href="/leave"
        label="다음휴가"
        value={
          next ? (next.ongoing ? "출타 중" : formatDDay(next.daysUntil)) : "-"
        }
        sub={nextSub}
      />
      <Tile
        href="/leave"
        label="총 휴가일"
        value={total.total}
        unit="일"
        sub={`휴가 ${total.vacationDays}일 · 외박 ${total.overnightDays}일`}
      />
      <Tile
        href="/merit"
        label="상점"
        value={merit.totalEarned}
        unit="점"
      />
      <Tile
        href="/duty"
        label="이달 근무"
        value={duty.month.dutyCount + duty.month.messCount}
        unit="회"
        sub={`당직 ${duty.month.dutyCount} · 식기 ${duty.month.messCount}`}
      />
    </div>
  );
}

function Tile({
  href,
  label,
  value,
  unit,
  sub,
}: {
  href: string;
  label: string;
  value: number | string;
  unit?: string;
  sub?: string;
}) {
  return (
    <Link
      href={href}
      className="group relative min-w-0 py-5 outline-none transition-colors duration-300 hover:bg-muted focus-visible:bg-muted"
    >
      <p className="eyebrow truncate">
        {label}
      </p>
      <p className="tabular mt-2.5 truncate text-[30px] leading-none font-bold tracking-[-0.05em]">
        {value}
        {unit && (
          <span className="ml-1 text-[13px] font-semibold tracking-normal text-muted-foreground">
            {unit}
          </span>
        )}
      </p>
      {sub && (
        <p className="tabular mt-2 truncate text-[12px] text-faint">{sub}</p>
      )}
      <ArrowUpRight
        aria-hidden="true"
        className="absolute top-4 right-3 size-4 text-faint opacity-0 transition-[opacity,transform] duration-300 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:opacity-100 group-focus-visible:opacity-100"
      />
    </Link>
  );
}
