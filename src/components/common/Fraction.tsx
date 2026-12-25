import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * `0/2일`처럼 남은 값과 전체를 같이 보여 줄 때: 남은 값은 그대로, 전체(`/2일`)는 작고 회색으로 아래(글자 기준선)에 맞춰요.
 * `prefix`는 "잔여" 같은 앞 글자.
 */
export function Fraction({
  value,
  total,
  unit,
  prefix,
  className,
}: {
  value: ReactNode;
  total?: ReactNode;
  unit?: string;
  prefix?: ReactNode;
  className?: string;
}) {
  return (
    <span data-slot="fraction" className={cn("tabular inline-flex items-baseline whitespace-nowrap", className)}>
      {prefix && <span className="mr-1">{prefix}</span>}
      <span>{value}</span>
      {total !== undefined ? (
        <span data-slot="fraction-total" className="ml-0.5 text-[max(0.6em,10.5px)] font-semibold tracking-normal text-faint">
          /{total}
          {unit}
        </span>
      ) : (
        unit && <span data-slot="fraction-total" className="ml-0.5 text-[max(0.6em,10.5px)] font-semibold tracking-normal text-faint">{unit}</span>
      )}
    </span>
  );
}
