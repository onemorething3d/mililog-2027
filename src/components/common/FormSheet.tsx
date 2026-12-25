"use client";

import type { ReactNode } from "react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";

/**
 * 추가·수정 폼. 휴대폰은 아래에서 올라오는 시트, 태블릿·PC(md 이상)는 화면 가운데 뜨는 대화상자로 보여 줘요.
 * 렌더되는 동안 열려 있어요.
 */
export function FormSheet({ title, description, onClose, children }: { title: string; description?: string; onClose: () => void; children: ReactNode }) {
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="bottom"
        className="mx-auto max-h-[92dvh] w-full max-w-lg gap-0 overflow-y-auto rounded-t-xl border-0 pb-[env(safe-area-inset-bottom)] shadow-raised ring-1 ring-border sm:bottom-6 sm:rounded-lg md:top-0 md:bottom-0 md:my-auto md:h-fit md:data-[side=bottom]:h-fit md:max-h-[86dvh] md:max-w-xl md:pb-0 md:shadow-raised"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <div aria-hidden="true" className="mx-auto mt-2.5 h-1 w-9 rounded-full bg-muted-strong sm:hidden" />
        <SheetHeader className="mx-5 border-b border-border px-0 pt-4 pb-3 md:pt-6">
          <SheetTitle className="text-[20px] leading-tight font-bold tracking-[-0.04em]">
            {title}
          </SheetTitle>
          <SheetDescription className={description ? "text-[13px]" : "sr-only"}>{description ?? `${title} 입력`}</SheetDescription>
        </SheetHeader>
        <div className="px-5 pt-5 pb-5">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
