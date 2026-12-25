"use client";

import { useMemo } from "react";
import { RankInsignia } from "@/components/common/RankInsignia";
import { Card, CardTitle, Skeleton, formatKoreanDate } from "@/components/common/ui";
import { Fraction } from "@/components/common/Fraction";
import { usePrefs, useRecords, useServiceSettings, useToday } from "@/lib/hooks/use-service";
import { computeServiceStatus, type ServiceSettings, type ServiceStatus } from "@/lib/military";
import { QuickStart } from "./QuickStart";
import { TrackerSummary } from "./TrackerSummary";
import { HomeTimeline } from "./HomeTimeline";
import { Timeline } from "./Timeline";

export function Dashboard() {
  const settings = useServiceSettings();
  const today = useToday();

  if (settings === undefined || today === null) return <DashboardSkeleton />;
  if (settings === null) return <QuickStart />;
  return <DashboardView settings={settings} today={today} />;
}

function DashboardSkeleton() {
  return (
    <div className="grid gap-y-10 pt-4 lg:grid-cols-12 lg:gap-x-14" aria-busy="true" aria-label="불러오는 중">
      <div className="space-y-6 lg:col-span-7">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-64" />
        <Skeleton className="h-3" />
        <Skeleton className="h-40" />
      </div>
      <div className="space-y-6 lg:col-span-5">
        <Skeleton className="h-24" />
        <Skeleton className="h-72" />
      </div>
    </div>
  );
}

/**
 * 홈: 상자 없는 비대칭 2단 지면.
 * 왼쪽(넓은 단) — 휴가·외출·출장·근무를 끌어서 둘러보는 타임라인과 그 아래 복무 그래프·복무율이 한 판, 이어서 4칸 요약 줄.
 * 오른쪽(좁은 단) — 다음 진급, 복무 타임라인, 확인할 것.
 */
function DashboardView({ settings, today }: { settings: ServiceSettings; today: string }) {
  const status = useMemo(() => computeServiceStatus(settings, today), [settings, today]);
  return (
    <div className="grid gap-y-12 pt-3 lg:grid-cols-12 lg:items-start lg:gap-x-14 lg:pt-0 xl:gap-x-20">
      <div className="page-enter min-w-0 space-y-12 lg:col-span-7">
        <Hero status={status} />
        <TrackerSummaryLoader settings={settings} today={today} />
      </div>
      <div className="page-enter min-w-0 space-y-12 lg:sticky lg:top-10 lg:col-span-5">
        {status.nextPromotion && <NextPromotion status={status} />}
        <Card>
          <CardTitle>복무 타임라인</CardTitle>
          <Timeline items={status.timeline} />
        </Card>
        {status.warnings.length > 0 && (
          <Card className="border-destructive">
            <CardTitle>확인 필요</CardTitle>
            <ul className="list-disc space-y-1 pl-5 text-sm text-destructive">
              {status.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </div>
  );
}

function Hero({ status }: { status: ServiceStatus }) {
  return (
    <section aria-label="복무 현황" className="min-w-0">
      {/* 중심: 끌어서 둘러보는 일정 타임라인 + 복무 그래프(미니맵)·복무율이 한 판이에요 */}
      <HomeTimelineLoader status={status} />
    </section>
  );
}

/**
 * 복무율 숫자: 타임라인 판 맨 아래, 복무 그래프(미니맵) 바로 밑에 한 줄로.
 * 그래프는 타임라인과 같은 선·오늘 점으로 HomeTimeline이 그려요. 여기는 숫자만 또렷하게.
 */
function ServiceProgress({ status }: { status: ServiceStatus }) {
  const pct = status.progressPercent;
  const left = Math.max(0, status.totalDays - status.daysServed);
  return (
    <div className="service-progress" data-testid="service-progress">
      <div className="flex items-baseline gap-2">
        <span className="eyebrow">복무율</span>
        <span className="tabular text-[22px] leading-none font-bold tracking-[-0.05em]">
          {pct.toFixed(1)}
          <span className="ml-0.5 text-[13px] font-bold text-muted-foreground">%</span>
        </span>
      </div>
      <dl className="service-progress__stats tabular">
        <div>
          <dt>전역</dt>
          <dd>{formatKoreanDate(status.dischargeDate)}</dd>
        </div>
        <div>
          <dt>복무</dt>
          <dd>{status.daysServed}일</dd>
        </div>
        <div>
          <dt>남은 날</dt>
          <dd>
            <Fraction value={left} total={status.totalDays} unit="일" />
          </dd>
        </div>
      </dl>
    </div>
  );
}

function NextPromotion({ status }: { status: ServiceStatus }) {
  const next = status.nextPromotion!;
  const badge = next.source === "early" ? `조기 −${next.monthsShortened}개월` : next.source === "custom" ? "직접 지정" : null;
  return (
    <Card>
      <p className="eyebrow">다음 진급</p>
      <div className="mt-3 flex items-end justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <RankInsignia rank={next.rank} size={40} />
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-1.5 text-[18px] leading-6 font-bold tracking-[-0.03em]">
              {next.label}
              {badge && <span className="text-[11.5px] font-medium tracking-normal text-highlight">{badge}</span>}
            </p>
            <p className="tabular mt-0.5 text-[12px] text-faint">{formatKoreanDate(next.date)}</p>
          </div>
        </div>
        <p className="tabular shrink-0 text-[38px] leading-[0.85] font-bold tracking-[-0.055em] text-primary">D-{next.daysUntil}</p>
      </div>
    </Card>
  );
}

function TrackerSummaryLoader({ settings, today }: { settings: ServiceSettings; today: string }) {
  const records = useRecords();
  const prefs = usePrefs();
  if (!records || !prefs) return <Skeleton className="h-56" />;
  return <TrackerSummary records={records} prefs={prefs} settings={settings} today={today} />;
}

function HomeTimelineLoader({ status }: { status: ServiceStatus }) {
  const records = useRecords();
  const service = useMemo(
    () => ({ enlistmentDate: status.enlistmentDate, dischargeDate: status.dischargeDate, progressPercent: status.progressPercent }),
    [status.enlistmentDate, status.dischargeDate, status.progressPercent],
  );
  if (!records) return <Skeleton className="h-64" />;
  return (
    <HomeTimeline records={records} milestones={status.timeline} today={status.today} service={service} between={<ServiceProgress status={status} />} />
  );
}
