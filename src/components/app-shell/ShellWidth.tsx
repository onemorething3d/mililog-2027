import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * 본문 폭. 휴대폰은 한 손 폭(max-w-lg), 태블릿은 max-w-3xl, PC는 넓게(lg 5xl · xl 6xl) 써요.
 * 넓은 화면에서 2단으로 나누는 건 각 화면(`PageColumns`)이 정해요.
 */
export function ShellWidth({
  as: Tag = "div",
  id,
  className,
  children,
}: {
  as?: "div" | "main";
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Tag id={id} tabIndex={id ? -1 : undefined} className={cn("mx-auto w-full max-w-lg outline-none md:max-w-3xl lg:max-w-5xl xl:max-w-6xl", className)}>
      {children}
    </Tag>
  );
}
