import type { ReactNode } from "react";
import { FeedPublisher } from "@/components/calendar/FeedPublisher";
import { ConfirmHost } from "@/components/common/confirm";
import { AppHeader } from "./AppHeader";
import { AuthGate } from "./AuthGate";
import { BottomNav } from "./BottomNav";
import { ServiceWorkerRegister } from "./ServiceWorkerRegister";
import { RouteTransition } from "./RouteTransition";
import { SideNav } from "./SideNav";
import { ShellWidth } from "./ShellWidth";
import { SyncBootstrap } from "./SyncBootstrap";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <>
      <AuthGate>
        <div className="flex min-h-dvh flex-col">
          {/* 키보드 사용자가 탭 메뉴를 건너뛰고 본문으로 바로 가는 링크 (포커스될 때만 보여요) */}
          <a
            href="#main"
            className="sr-only focus:not-sr-only focus:fixed focus:top-[calc(0.75rem+env(safe-area-inset-top))] focus:left-3 focus:z-50 focus:rounded-md focus:bg-foreground focus:px-4 focus:py-2.5 focus:text-sm focus:font-bold focus:text-background"
          >
            본문으로 건너뛰기
          </a>
          <SideNav />
          <AppHeader />
          <div className="flex-1 md:pl-[5.5rem] xl:pl-60">
            <ShellWidth as="main" id="main" className="px-5 pt-2 pb-[calc(6rem+env(safe-area-inset-bottom))] md:px-10 md:pt-10 md:pb-16 xl:px-14">
              <SyncBootstrap />
              <RouteTransition>{children}</RouteTransition>
            </ShellWidth>
          </div>
          <BottomNav />
          <FeedPublisher />
        </div>
      </AuthGate>
      <ConfirmHost />
      <ServiceWorkerRegister />
    </>
  );
}
