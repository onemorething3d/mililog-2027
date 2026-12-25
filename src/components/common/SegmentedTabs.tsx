"use client";

import type { ReactNode } from "react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

export function SegmentedTabs<T extends string>({
  value,
  onChange,
  items,
  label,
  className = "",
}: {
  value: T;
  onChange: (value: T) => void;
  items: readonly { value: T; label: ReactNode }[];
  label: string;
  className?: string;
}) {
  const index = Math.max(0, items.findIndex((it) => it.value === value));
  return (
    <Tabs value={value} onValueChange={(v) => onChange(v as T)} className={className}>
      <TabsList
        variant="line"
        aria-label={label}
        className="relative grid h-11! w-full rounded-none border-b border-border bg-transparent p-0"
        style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}
      >
        {/* 지금 탭 표시: 탭을 바꾸면 밑줄이 옆으로 미끄러져요 */}
        <span
          aria-hidden="true"
          data-slot="tab-indicator"
          className="tab-indicator pointer-events-none absolute bottom-[-1px] left-0 h-[2px] bg-foreground"
          style={{ width: `${100 / items.length}%`, transform: `translateX(${index * 100}%)` }}
        />
        {items.map((it) => (
          <TabsTrigger
            key={it.value}
            value={it.value}
            className="press -mb-px h-full rounded-none border-0 border-b-2 border-transparent bg-transparent text-[14px] font-semibold text-muted-foreground shadow-none transition-[color] duration-300 after:hidden hover:text-foreground data-active:bg-transparent data-active:text-foreground data-active:shadow-none dark:data-active:bg-transparent"
          >
            {it.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
