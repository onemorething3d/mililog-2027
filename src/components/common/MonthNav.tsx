import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";

export function MonthNav({ label, onPrev, onNext, extra }: { label: ReactNode; onPrev: () => void; onNext: () => void; extra?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <Button variant="outline" size="icon-sm" className="text-muted-foreground" onClick={onPrev} aria-label="이전 달">
        <ChevronLeft />
      </Button>
      <div className="tabular flex items-center gap-1.5 text-[18px] font-bold tracking-[-0.04em]" aria-live="polite">
        {label}
        {extra}
      </div>
      <Button variant="outline" size="icon-sm" className="text-muted-foreground" onClick={onNext} aria-label="다음 달">
        <ChevronRight />
      </Button>
    </div>
  );
}
