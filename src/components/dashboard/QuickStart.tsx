"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { BrandMark } from "@/components/common/BrandMark";
import { buttonVariants } from "@/components/ui/button";
import { DEFAULT_SERVICE_MONTHS, createServiceSettings, isValidISODate } from "@/lib/military";
import { saveSettings } from "@/lib/storage/remote-sync";
import { Input } from "@/components/ui/input";

/** 첫 실행: 입대일만 넣으면 바로 시작해요. 상자 없이 지면 위에 큰 제목과 입력 한 칸만 둬요. */
export function QuickStart() {
  const [date, setDate] = useState("");
  const valid = isValidISODate(date);

  return (
    <section className="page-enter mx-auto mt-6 grid max-w-4xl gap-10 md:mt-14 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-16">
      <div className="min-w-0">
        <BrandMark size={44} />
        <h1 className="mt-8 text-[36px] leading-[1.05] font-extrabold tracking-[-0.05em] md:text-[48px]">입대일을 알려주세요</h1>
        <p className="tabular mt-4 max-w-md text-[13.5px] leading-relaxed text-faint">
          전역일·계급·진급일을 계산해요 · 육군 {DEFAULT_SERVICE_MONTHS}개월 기준
        </p>
      </div>
      <div className="min-w-0 border-t border-border pt-5 lg:mt-[5.25rem]">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) void saveSettings(createServiceSettings(date));
          }}
        >
          <label className="block">
            <span className="eyebrow">입대일</span>
            <Input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className="mt-2 h-12" />
          </label>
          <button type="submit" disabled={!valid} className={buttonVariants({ size: "lg", className: "w-full" })}>
            시작하기
          </button>
        </form>
        <Link
          href="/settings"
          className="mt-4 flex items-center justify-between border-t border-border pt-4 text-[14px] font-semibold text-muted-foreground transition-colors hover:text-foreground"
        >
          자세히 설정
          <ChevronRight size={16} aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}
