"use client";

import { RotateCcw, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";
import { buttonVariants } from "@/components/ui/button";

/**
 * 화면을 그리다 난 오류를 잡는 경계(루트 레이아웃 안쪽). 앱 껍데기(탭·사이드바)는 그대로 두고 본문만 바꿔요.
 * 기록은 이 기기 저장소에 그대로 있으니 다시 시도하거나 홈으로 가면 돼요.
 */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error("[mililog] 화면 오류", error);
  }, [error]);

  return (
    <div role="alert" className="page-enter mx-auto flex max-w-md flex-col items-start px-0 py-16 md:py-24">
      <span className="grid size-14 place-items-center border-y border-border text-destructive">
        <TriangleAlert className="size-7" aria-hidden="true" />
      </span>
      <h1 className="mt-8 text-[34px] leading-[1.05] font-extrabold tracking-[-0.05em]">화면을 그리지 못했어요</h1>
      <p className="mt-3 text-[14px] leading-relaxed text-muted-foreground">
        잠깐 문제가 생겼어요. 저장한 기록은 이 기기와 서버에 그대로 있어요. 다시 시도해도 같으면 앱을 새로 고쳐 주세요.
      </p>
      <div className="mt-8 grid w-full grid-cols-2 gap-2">
        <button type="button" onClick={() => retry()} className={buttonVariants()}>
          <RotateCcw aria-hidden="true" />
          다시 시도
        </button>
        <Link href="/" className={buttonVariants({ variant: "outline" })}>
          홈으로
        </Link>
      </div>
    </div>
  );
}
