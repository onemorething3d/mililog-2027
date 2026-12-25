"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * 화면을 옮길 때 본문이 짧게 떠오르며 나타나요(transform·opacity만, 240ms).
 * 경로가 바뀔 때만 다시 그려서, 같은 화면 안의 상태 변화에는 끼어들지 않아요.
 */
export function RouteTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <div key={pathname} className="route-enter">
      {children}
    </div>
  );
}
