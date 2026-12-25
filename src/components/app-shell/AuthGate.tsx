"use client";

import { LockKeyhole } from "lucide-react";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { BrandMark } from "@/components/common/BrandMark";
import { SignInForm } from "@/components/settings/AccountCard";
import { useSyncMeta } from "@/lib/hooks/use-service";
import { hasPending, syncMetaStore } from "@/lib/storage/sync-meta";
import { SyncBootstrap } from "./SyncBootstrap";
import { signOut, useAuth } from "@/lib/supabase/auth";
import { linkErrorFrom } from "@/lib/supabase/link-error";

/** 로컬 모드 허용 (개발·시연용). 배포에서는 켜지 않아요. */
const ALLOW_LOCAL_MODE = process.env.NEXT_PUBLIC_ALLOW_LOCAL_MODE === "1";

/**
 * 앱 전체 입구. 로그인해야 앱 화면(탭·기록)을 보여 줘요.
 * - Supabase 설정 없음: 로그인할 수 없다는 안내 (`NEXT_PUBLIC_ALLOW_LOCAL_MODE=1`이면 예전처럼 로컬 모드)
 * - 세션 확인 중: 스플래시
 * - 로그아웃 상태: 로그인 화면
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const meta = useSyncMeta();
  const userId = auth.status === "signed-in" ? auth.userId : null;
  useEffect(() => {
    if (userId && !syncMetaStore.getSnapshot().userId) syncMetaStore.update({ userId });
  }, [userId]);
  if (userId) {
    if (!meta?.userId) return <Splash />;
    if (meta.userId === userId) return <>{children}</>;
    const pending = hasPending(meta);
    return (
      <main className="mx-auto max-w-md space-y-4 px-5 py-20 text-center text-sm">
        {pending ? <p>이전 계정으로 다시 로그인해 저장된 변경 사항을 먼저 동기화해 주세요.</p> : (
          <>
            <p>새 계정의 데이터를 불러오는 중이에요.</p>
            <SyncBootstrap />
          </>
        )}
        <button type="button" className="underline" onClick={() => void signOut()}>로그아웃</button>
      </main>
    );
  }
  if (auth.status === "unconfigured" && ALLOW_LOCAL_MODE) return <>{children}</>;
  if (auth.status === "loading") return <Splash />;
  return <LoginScreen unconfigured={auth.status === "unconfigured"} />;
}

function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center" aria-busy="true" aria-label="불러오는 중">
      <BrandMark size={64} className="animate-pulse" />
    </div>
  );
}

function LoginScreen({ unconfigured }: { unconfigured: boolean }) {
  return (
    <main className="flex min-h-dvh flex-col justify-center px-5 py-[calc(2.5rem+env(safe-area-inset-top))] md:px-10">
      <div className="mx-auto grid w-full max-w-4xl gap-10 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] md:items-end md:gap-16">
        <div className="min-w-0">
          <BrandMark size={52} />
          <h1 className="mt-8 text-[48px] leading-[0.95] font-black tracking-[-0.06em] md:text-[76px]">밀리로그</h1>
          <p className="mt-4 border-t border-rule pt-4 text-[15px] text-muted-foreground md:text-[16px]">전역일·진급·출타·근무를 한곳에서</p>
        </div>

        <section className="page-enter min-w-0 border-t border-rule pt-5" aria-label="로그인">
          {unconfigured ? (
            <div className="space-y-2 text-center" role="alert">
              <LockKeyhole className="mx-auto size-6 text-muted-foreground" aria-hidden="true" />
              <p className="text-[15px] font-bold">로그인 서버가 설정되지 않았어요</p>
              <p className="text-[13px] leading-relaxed text-muted-foreground">
                배포 환경변수에 <code>NEXT_PUBLIC_SUPABASE_URL</code>과 <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>를 넣고 다시 빌드해 주세요.
              </p>
            </div>
          ) : (
            <>
              <LinkErrorNotice />
              <SignInForm intro={false} />
            </>
          )}
        </section>
      </div>
    </main>
  );
}

function subscribeLocation(callback: () => void) {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

function LinkErrorNotice() {
  const message = useSyncExternalStore(
    subscribeLocation,
    () => linkErrorFrom(window.location.hash, window.location.search),
    () => null,
  );
  if (!message) return null;
  return (
    <p role="alert" className="mb-4 border-l-2 border-destructive py-1 pl-3 text-[13px] leading-relaxed text-destructive">
      {message}
    </p>
  );
}
