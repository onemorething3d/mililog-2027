import type { Metadata } from "next";
import { Compass } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export const metadata: Metadata = { title: "페이지 없음" };

/** 없는 주소 (404). 앱 껍데기 안에서 보여 주고 홈·캘린더로 돌려보내요. */
export default function NotFound() {
  return (
    <div className="page-enter mx-auto flex max-w-md flex-col items-start px-0 py-16 md:py-24">
      <span className="grid size-14 place-items-center border-y border-border text-primary">
        <Compass className="size-7" aria-hidden="true" />
      </span>
      <h1 className="mt-8 text-[34px] leading-[1.05] font-extrabold tracking-[-0.05em]">페이지를 찾을 수 없어요</h1>
      <p className="mt-3 text-[14px] leading-relaxed text-muted-foreground">주소가 바뀌었거나 없는 화면이에요.</p>
      <div className="mt-8 grid w-full grid-cols-2 gap-2">
        <Link href="/" className={buttonVariants()}>
          홈으로
        </Link>
        <Link href="/calendar" className={buttonVariants({ variant: "outline" })}>
          캘린더
        </Link>
      </div>
    </div>
  );
}
