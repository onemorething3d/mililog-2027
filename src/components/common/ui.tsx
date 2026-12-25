import type { ReactNode } from "react";
import { Progress } from "@/components/ui/progress";
import { Skeleton as UISkeleton } from "@/components/ui/skeleton";
import { HelpTitle } from "@/components/common/HelpTitle";
import { cn } from "@/lib/utils";

/**
 * 지면 구획(섹션). 예전 이름(Card)을 그대로 쓰지만 상자가 아니에요:
 * 배경·테두리·그림자 없이 맨 위 머리카락 선 하나로 조용히 구획을 열고, 내용은 넉넉한 여백 위에 바로 놓여요.
 * 바깥은 `className`, 안쪽 배치는 `contentClassName`.
 */
export function Card({ children, className = "", contentClassName = "" }: { children: ReactNode; className?: string; contentClassName?: string }) {
  return (
    <section data-slot="section" className={cn("min-w-0 border-t border-border pt-5", className)}>
      <div className={cn("min-w-0", contentClassName)}>{children}</div>
    </section>
  );
}

/** 구획 머리글: 제목(왼쪽) · 동작(오른쪽) · 짧은 설명(제목 아래). 장식 막대나 아이콘 타일은 쓰지 않아요. */
export function CardTitle({
  children,
  action,
  description,
  help,
}: {
  children: ReactNode;
  action?: ReactNode;
  description?: ReactNode;
  /** 긴 설명: 제목 옆 ⓘ 단추로 접어 둬요(눌러서 펼침). */
  help?: ReactNode;
  /** 지면 디자인에서는 제목 옆 아이콘을 그리지 않아요(호환용으로만 받아요). */
  icon?: ReactNode;
}) {
  if (help) {
    return (
      <HelpTitle help={help} action={action} description={description}>
        {children}
      </HelpTitle>
    );
  }
  return (
    <header className="mb-5 flex min-h-8 items-start justify-between gap-3">
      <div className="min-w-0 pt-0.5">
        <h2 className="text-[16px] leading-6 font-bold tracking-[-0.03em]">{children}</h2>
        {description && <p className="mt-0.5 text-[12.5px] leading-5 text-faint">{description}</p>}
      </div>
      {action && <div className="flex shrink-0 items-center gap-1.5">{action}</div>}
    </header>
  );
}

/**
 * 넓은 화면(lg 이상)에서 2단으로 나누는 페이지 틀. 휴대폰·태블릿에서는 한 줄로 쌓여요.
 * 단 사이는 상자 대신 넓은 여백으로 갈라요. `wide`면 오른쪽 단을 더 넓게(2:3) 써요.
 */
export function PageColumns({ children, className, wide = false }: { children: ReactNode; className?: string; wide?: boolean }) {
  return (
    <div
      className={cn(
        "grid gap-y-12 lg:items-start lg:gap-x-14 xl:gap-x-20",
        wide ? "lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]" : "lg:grid-cols-2",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** `PageColumns`의 한 단. `sticky`면 PC에서 스크롤해도 위에 붙어 있어요(짧은 요약 단에만). */
export function Column({ children, className, sticky = false }: { children: ReactNode; className?: string; sticky?: boolean }) {
  return <div className={cn("page-enter min-w-0 space-y-12 lg:space-y-14", sticky && "lg:sticky lg:top-8", className)}>{children}</div>;
}

/** 페이지 제목(마스트헤드): 큰 제목과 조용한 설명. 상자·장식 점 없이 글자 크기로만 세워요. */
export function PageHeader({ title, description, action }: { title: ReactNode; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3 pt-6 pb-6 md:pt-2 md:pb-10">
      <div className="min-w-0">
        <h1 className="text-[30px] leading-[1.05] font-extrabold tracking-[-0.05em] md:text-[40px]">{title}</h1>
        {description && <div className="tabular mt-3 max-w-prose text-[12.5px] leading-5 text-faint">{description}</div>}
      </div>
      {action && <div className="flex shrink-0 items-center gap-1.5">{action}</div>}
    </div>
  );
}

/** 진행 막대 (shadcn Progress) */
export function ProgressBar({
  value,
  label,
  className = "",
  tone = "primary",
}: {
  value: number;
  label?: string;
  className?: string;
  tone?: "primary" | "highlight" | "on-hero";
}) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <Progress
      value={pct}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn(tone === "on-hero" && "bg-on-hero/20", className)}
      indicatorClassName={cn(tone === "highlight" && "bg-highlight", tone === "on-hero" && "bg-on-hero")}
    />
  );
}

export function formatKoreanDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const weekday = ["일", "월", "화", "수", "목", "금", "토"][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${y}. ${m}. ${d}. (${weekday})`;
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <UISkeleton className={cn("rounded-sm", className)} />;
}

export { MonthNav } from "./MonthNav";

/** 세그먼트 탭 (shadcn Tabs) — 값만 바꾸고 내용은 바깥에서 그려요. */
export { SegmentedTabs } from "./SegmentedTabs";
