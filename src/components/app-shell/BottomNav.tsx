"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { NAV_ITEMS, isActivePath } from "./nav";

/**
 * 휴대폰(세로) 하단 탭. 태블릿·PC(md 이상)에서는 왼쪽 레일(SideNav)로 바뀌어요.
 * 떠 있는 알약 대신 화면 아래에 붙은 평평한 띠예요. 지금 화면은 위쪽 경계선 위의 잉크 막대로 표시해요.
 * 아래 여백은 기기 안전 영역(홈 인디케이터·제스처 바)만큼 두고, 앱(TWA·홈 화면 앱)에서는 `bottom-nav-safe`가
 * 최소 1rem을 더 보장해요(일부 안드로이드 Chrome이 전체 화면으로 그리면서 안전 영역을 0으로 알려 주는 경우 대비).
 */
export function BottomNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="주요 메뉴"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] bottom-nav-safe backdrop-blur-md md:hidden"
    >
      <ul className="mx-auto grid max-w-xl grid-cols-6">
        {NAV_ITEMS.map((item) => {
          const active = isActivePath(pathname, item.href);
          const Icon = item.icon;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group relative flex h-[58px] flex-col items-center justify-center gap-1 text-[11px] font-semibold tracking-tight whitespace-nowrap transition-colors duration-300 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                  active ? "text-foreground" : "text-faint hover:text-muted-foreground",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute inset-x-3 -top-px h-[2px] bg-foreground transition-[opacity,transform] duration-450",
                    active ? "scale-x-100 opacity-100" : "scale-x-0 opacity-0",
                  )}
                />
                <Icon size={21} strokeWidth={active ? 2.2 : 1.7} aria-hidden="true" className="transition-transform duration-300 group-active:scale-90" />
                <span className={active ? "font-bold" : undefined}>{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
