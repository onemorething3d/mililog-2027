"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { FormSheet } from "@/components/common/FormSheet";
import { Fraction } from "@/components/common/Fraction";
import { Skeleton } from "@/components/common/ui";
import { Badge as UIBadge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { newId, type RecordChanges } from "@/lib/calendar/records";
import { currentUserId, saveRecordChanges } from "@/lib/storage/remote-records";
import type { RowMeta } from "@/lib/tracker";
import { cn } from "@/lib/utils";

export const btnPrimary = buttonVariants();
export const btnSecondary = buttonVariants({ variant: "outline" });
export const btnPill = buttonVariants({ variant: "soft", size: "sm" });

export async function rowMeta(): Promise<RowMeta> {
  return { userId: await currentUserId(), now: new Date().toISOString(), newId };
}

export function save(changes: RecordChanges) {
  return saveRecordChanges(changes);
}

export function PageSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="불러오는 중">
      <Skeleton className="mt-5 h-11 w-40" />
      <Skeleton className="h-40" />
      <Skeleton className="h-64" />
    </div>
  );
}

/** 라벨 + 입력칸 (shadcn Label) */
export function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return (
    <Label className={cn("block min-w-0 space-y-0 leading-normal", className)}>
      <span className="eyebrow">{label}</span>
      {children}
    </Label>
  );
}

/** 추가·수정 폼: 아래에서 올라오는 시트 안에 그려요. */
export function FormShell({
  label,
  onSubmit,
  onCancel,
  valid,
  saving,
  children,
  submitLabel = "저장",
}: {
  label: string;
  onSubmit: () => void;
  onCancel: () => void;
  valid: boolean;
  saving: boolean;
  children: ReactNode;
  submitLabel?: string;
}) {
  return (
    <FormSheet title={label} onClose={onCancel}>
      <form
        aria-label={label}
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (valid && !saving) onSubmit();
        }}
      >
        {children}
        <div className="sticky bottom-0 -mx-5 grid grid-cols-2 gap-2 border-t border-border bg-popover px-5 pt-3 pb-1 md:static md:mx-0 md:mt-6 md:px-0 md:pt-4">
          <Button variant="outline" onClick={onCancel}>
            취소
          </Button>
          <Button type="submit" disabled={!valid || saving}>
            {saving ? "저장 중…" : submitLabel}
          </Button>
        </div>
      </form>
    </FormSheet>
  );
}

/**
 * 요약 숫자 한 칸. `total`을 주면 `16/24일`처럼 전체(`/24일`)를 작고 회색으로, 글자 기준선에 맞춰 붙여요.
 */
export function Stat({
  label,
  value,
  total,
  unit,
  sub,
  tone = "default",
}: {
  label: string;
  value: string | number;
  total?: string | number;
  unit?: string;
  sub?: ReactNode;
  tone?: "default" | "destructive";
}) {
  return (
    <div className="min-w-0" data-tone={tone}>
      <p className="truncate text-[12px] font-medium text-faint">{label}</p>
      <p className={cn("tabular mt-2 text-[28px] leading-none font-bold tracking-[-0.05em]", tone === "destructive" && "text-destructive")}>
        {total !== undefined ? (
          <Fraction value={value} total={total} unit={unit} />
        ) : (
          <>
            {value}
            {unit && <span className="ml-1 text-[13px] font-semibold tracking-normal text-muted-foreground">{unit}</span>}
          </>
        )}
      </p>
      {sub && <p className="tabular mt-1.5 truncate text-[11.5px] text-faint">{sub}</p>}
    </div>
  );
}

/** 상태 배지 (shadcn Badge) */
export function Badge({ children, tone = "muted" }: { children: ReactNode; tone?: "muted" | "primary" | "highlight" | "destructive" | "success" }) {
  const variant = ({ muted: "secondary", primary: "soft", highlight: "highlight", destructive: "destructive", success: "success" } as const)[tone];
  return (
    <UIBadge
      variant={variant}
      // 배지는 아껴 써요: 회색(muted)은 바탕 없이 조용한 글자로만, 나머지는 옅은 바탕 하나.
      className={cn("h-5 rounded-full px-2 text-[11px] font-semibold", tone === "muted" && "bg-transparent px-0 font-medium text-faint")}
    >
      {children}
    </UIBadge>
  );
}

export function IconButton({ label, onClick, kind }: { label: string; onClick: () => void; kind: "edit" | "delete" }) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      onClick={onClick}
      aria-label={label}
      className={cn("text-faint", kind === "delete" && "hover:bg-destructive-soft hover:text-destructive")}
    >
      {kind === "delete" ? <Trash2 /> : <Pencil className="size-4" />}
    </Button>
  );
}

export function EmptyRow({ children }: { children: ReactNode }) {
  return (
    <p className="py-10 text-center text-[13px] text-faint">
      {children}
    </p>
  );
}

/** "2026-06-03" → "6. 3. (수)" */
export function shortDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const weekday = ["일", "월", "화", "수", "목", "금", "토"][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${m}. ${d}. (${weekday})`;
}

export function num(value: string): number | null {
  if (value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** 종류별 보기 칩 (가로로 넘치면 옆으로 밀어서 봐요). 고른 칩 밑줄이 옆으로 미끄러져 옮겨 가요. */
export function FilterChips<T extends string>({
  label,
  value,
  onChange,
  items,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  items: readonly { value: T; label: string; count?: number }[];
}) {
  const groupRef = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState<{ left: number; width: number } | null>(null);
  const itemsKey = items.map((it) => `${it.value}:${it.label}:${it.count ?? ""}`).join("|");

  useLayoutEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    const measure = () => {
      const btn = group.querySelector<HTMLButtonElement>('button[aria-pressed="true"]');
      setBar(btn ? { left: btn.offsetLeft, width: btn.offsetWidth } : null);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(group);
    return () => ro.disconnect();
  }, [value, itemsKey]);

  return (
    <div
      ref={groupRef}
      role="group"
      aria-label={label}
      className="relative flex gap-5 overflow-x-auto border-b border-border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {items.map((it) => {
        const active = it.value === value;
        return (
          <button
            key={it.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(it.value)}
            className={cn(
              "press -mb-px flex h-9 shrink-0 items-center gap-1 border-b-2 border-transparent text-[13.5px] font-semibold whitespace-nowrap transition-[color] duration-300 outline-none focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
              active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              // 측정 전(서버 그림·첫 그림)에는 칩 자체 밑줄로 보여 줘요.
              active && !bar && "border-foreground",
            )}
          >
            {it.label}
            {it.count !== undefined && <span className={cn("tabular text-[11.5px] transition-colors", active ? "text-primary" : "text-faint")}>{it.count}</span>}
          </button>
        );
      })}
      {bar && (
        <span
          aria-hidden="true"
          data-slot="tab-indicator"
          className="tab-indicator pointer-events-none absolute bottom-0 left-0 h-[2px] bg-foreground"
          style={{ width: bar.width, transform: `translateX(${bar.left}px)` }}
        />
      )}
    </div>
  );
}

