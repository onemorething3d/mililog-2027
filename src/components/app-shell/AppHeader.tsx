"use client";

import { Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { BrandMark } from "@/components/common/BrandMark";
import { buttonVariants } from "@/components/ui/button";
import { useToday } from "@/lib/hooks/use-service";
import { parseISODate } from "@/lib/military";
import { cn } from "@/lib/utils";
import { ShellWidth } from "./ShellWidth";

const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];

/** `12월 12일 (토)` */
function todayLabel(iso: string): string {
  const { year, month, day } = parseISODate(iso);
  return `${month}월 ${day}일 (${WEEKDAY[new Date(Date.UTC(year, month - 1, day)).getUTCDay()]})`;
}

/**
 * 로고 묶음: 새 타임라인 마크 + 워드마크 + 오늘 날짜 한 줄 (지금 화면 이름은 탭이 보여 줘서 따로 안 적어요).
 * 휴대폰 헤더와 태블릿·PC 레일 머리에서 같이 써요. 화면이 바뀌면 상태 줄 글자가 아래에서 올라와요.
 */
export function BrandLockup({ compact = false, className }: { compact?: boolean; className?: string }) {
  const pathname = usePathname();
  const today = useToday();
  return (
    <span className={cn("brand-lockup flex min-w-0 items-center gap-2.5", className)}>
      <span className="brand-lockup__mark relative shrink-0 rounded-[24%] shadow-[0_8px_18px_-10px_rgb(58_47_181/0.85)]">
        <BrandMark size={compact ? 30 : 32} animated />
      </span>
      <span className={cn("min-w-0 flex-col leading-none", compact ? "hidden xl:flex" : "flex")}>
        <span className="flex items-baseline gap-1.5">
          <span className="text-[17px] font-black tracking-[-0.05em]">밀리로그</span>
        </span>
        <span className="mt-1 flex h-3.5 min-w-0 items-center overflow-hidden text-[11px] font-semibold text-muted-foreground">
          <span key={`${pathname}-${today}`} className="crumb-enter tabular truncate">
            {today ? todayLabel(today) : "복무의 모든 기록"}
          </span>
        </span>
      </span>
    </span>
  );
}

/** 휴대폰 상단 헤더: 내리면 아래 경계선과 흐림이 진해져요. */
export function AppHeader() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <header
      data-scrolled={scrolled || undefined}
      className="app-header sticky top-0 z-20 border-b border-transparent bg-background/90 pt-[env(safe-area-inset-top)] backdrop-blur-md transition-[border-color,background-color,box-shadow] duration-300 data-[scrolled]:border-border data-[scrolled]:bg-background/95 data-[scrolled]:shadow-[0_10px_24px_-22px_oklch(0.2_0.02_265/0.6)] md:hidden"
    >
      <ShellWidth className="flex h-[3.75rem] items-center justify-between gap-3 px-4">
        <Link href="/" aria-label="밀리로그 홈" className="group -m-1 min-w-0 rounded-md p-1 outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <BrandLockup />
        </Link>
        <Link
          href="/settings"
          aria-label="복무 설정"
          className={buttonVariants({
            variant: "ghost",
            size: "icon",
            className: "press text-muted-foreground [&_svg]:transition-transform [&_svg]:duration-500 hover:[&_svg]:rotate-45",
          })}
        >
          <Settings strokeWidth={1.9} aria-hidden="true" />
        </Link>
      </ShellWidth>
    </header>
  );
}
