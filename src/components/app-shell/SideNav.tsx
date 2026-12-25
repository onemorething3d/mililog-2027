"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { BrandLockup } from "./AppHeader";
import { NAV_ITEMS, SETTINGS_ITEM, isActivePath, type NavItem } from "./nav";

/**
 * 태블릿·PC(가로) 왼쪽 내비게이션 — 지면 가장자리에 붙은 평평한 레일.
 * - md~lg: 아이콘 + 작은 이름을 세로로 쌓은 레일 (폭 5.5rem)
 * - xl 이상: 메뉴 이름이 놓인 목차형 사이드바 (폭 15rem)
 * 배경·알약 모양 없이, 지금 화면은 레일 오른쪽 경계에 붙은 잉크 막대와 굵은 글자로만 표시해요.
 */
export function SideNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="주요 메뉴"
      className="fixed inset-y-0 left-0 z-20 hidden w-[5.5rem] flex-col border-r border-border bg-background pt-[env(safe-area-inset-top)] md:flex xl:w-60"
    >
      <Link
        href="/"
        className="group flex h-[4.75rem] shrink-0 items-center justify-center gap-3 border-b border-border outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset xl:justify-start xl:px-5"
        aria-label="밀리로그 홈"
      >
        <BrandLockup compact />
      </Link>
      <ul className="flex flex-1 flex-col overflow-x-hidden overflow-y-auto py-3 xl:py-5">
        {NAV_ITEMS.map((item) => (
          <li key={item.href}>
            <SideLink item={item} active={isActivePath(pathname, item.href)} />
          </li>
        ))}
      </ul>
      <div className="border-t border-border py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <SideLink item={SETTINGS_ITEM} active={isActivePath(pathname, SETTINGS_ITEM.href)} />
      </div>
    </nav>
  );
}

function SideLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex flex-col items-center gap-1 py-3 text-[11px] font-semibold tracking-tight transition-colors duration-300 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
        "xl:flex-row xl:gap-3.5 xl:px-6 xl:py-2.5 xl:text-[15px]",
        active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {/* 지금 화면 표시: 레일 오른쪽 경계에 붙은 잉크 막대 */}
      <span
        aria-hidden="true"
        className={cn(
          "absolute inset-y-1.5 right-0 w-[2px] bg-foreground transition-[opacity,transform] duration-450",
          active ? "scale-y-100 opacity-100" : "scale-y-0 opacity-0",
        )}
      />
      <Icon size={20} strokeWidth={active ? 2.2 : 1.7} aria-hidden="true" className="xl:hidden" />
      <span className={cn(active && "font-bold", "xl:tracking-[-0.02em]")}>{item.label}</span>
    </Link>
  );
}
