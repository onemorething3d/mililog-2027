"use client";

import { Info } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { CollapsePanel } from "@/components/common/Collapsible";
import { cn } from "@/lib/utils";

/**
 * 설명이 붙은 구획 머리글. 긴 설명 문단은 늘 펼쳐 두지 않고 제목 옆 ⓘ 단추로 접어 둬요.
 * 내용은 그대로 남아 있고(눌러서 펼침), 닫혀 있을 때도 화면 읽기 프로그램은 단추 이름으로 알 수 있어요.
 */
export function HelpTitle({
  children,
  help,
  action,
  description,
}: {
  children: ReactNode;
  help: ReactNode;
  action?: ReactNode;
  description?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <header className="mb-5">
      <div className="flex min-h-8 items-start justify-between gap-3">
        <div className="min-w-0 pt-0.5">
          <div className="flex items-center gap-1">
            <h2 className="text-[16px] leading-6 font-bold tracking-[-0.03em]">{children}</h2>
            <button
              type="button"
              aria-expanded={open}
              aria-controls={id}
              aria-label={open ? "설명 닫기" : "설명 보기"}
              onClick={() => setOpen((v) => !v)}
              className={cn(
                "press -my-1 grid size-7 place-items-center rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                open ? "text-primary" : "text-faint/70 hover:text-foreground",
              )}
            >
              <Info className="size-3.5" aria-hidden="true" />
            </button>
          </div>
          {description && <p className="mt-0.5 text-[12.5px] leading-5 text-faint">{description}</p>}
        </div>
        {action && <div className="flex shrink-0 items-center gap-1.5">{action}</div>}
      </div>
      <CollapsePanel open={open} id={id}>
        <div className="mt-2 rounded-md bg-muted/60 px-3 py-2.5 text-[12.5px] leading-relaxed break-keep text-muted-foreground">{help}</div>
      </CollapsePanel>
    </header>
  );
}
