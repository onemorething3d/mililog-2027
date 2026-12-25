"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * 접고 펴는 내용 영역. 높이는 grid-template-rows(0fr ↔ 1fr)로 부드럽게 바뀌어요.
 * 닫혀 있을 때는 `inert`라서 안쪽 단추에 키보드 포커스가 가지 않아요.
 */
export function CollapsePanel({ open, id, children, className }: { open: boolean; id?: string; children: ReactNode; className?: string }) {
  return (
    <div id={id} className={cn("collapse-panel", className)} data-open={open || undefined} inert={!open}>
      <div className="collapse-panel__inner">{children}</div>
    </div>
  );
}

/** 펼침 단추에 붙는 갈매기 표시: 펼치면 위를 향해 돌아가요. */
export function Chevron({ open, className }: { open: boolean; className?: string }) {
  return (
    <ChevronDown
      aria-hidden="true"
      className={cn("size-4 shrink-0 text-faint transition-transform duration-450 ease-[var(--ease-out-quint)]", open && "rotate-180", className)}
    />
  );
}

/**
 * 접을 수 있는 지면 구획(Card와 같은 잉크 선). 제목 줄 전체가 펼침 단추예요.
 * `action`은 제목 줄 오른쪽(단추 밖)에 놓여요.
 */
export function CollapsibleCard({
  title,
  summary,
  action,
  defaultOpen = true,
  children,
  className,
  testId,
}: {
  title: ReactNode;
  /** 접혀 있어도 제목 옆에 보이는 짧은 요약 */
  summary?: ReactNode;
  action?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
  testId?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <section data-slot="section" data-testid={testId} className={cn("min-w-0 border-t border-border pt-5", className)}>
      <header className="flex min-h-8 items-start justify-between gap-3">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((v) => !v)}
          className="press group -mx-1 flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 pt-0.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <h2 className="text-[16px] leading-6 font-bold tracking-[-0.03em]">{title}</h2>
          <Chevron open={open} className="group-hover:text-foreground" />
          {summary && <span className="tabular ml-1 min-w-0 truncate text-[12.5px] font-medium text-muted-foreground">{summary}</span>}
        </button>
        {action && <div className="flex shrink-0 items-center gap-1.5">{action}</div>}
      </header>
      <CollapsePanel open={open} id={id}>
        <div className="pt-4">{children}</div>
      </CollapsePanel>
    </section>
  );
}
