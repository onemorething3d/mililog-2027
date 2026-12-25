import type { CalendarCategory } from "@/lib/domain/types";

export const CATEGORY_DOT: Record<CalendarCategory, string> = {
  promotion: "bg-cat-promotion",
  leave: "bg-cat-leave",
  duty: "bg-cat-duty",
  exam: "bg-cat-exam",
  personal: "bg-cat-personal",
  rest: "bg-cat-rest",
  other: "bg-faint",
};

/** 달력 막대(종일·여러 날 일정): 진한 색 + 대비 글자 */
export const CATEGORY_BAR: Record<CalendarCategory, string> = {
  promotion: "bg-cat-promotion text-[oklch(0.28_0.06_60)]",
  leave: "bg-cat-leave text-white dark:text-[oklch(0.16_0.02_270)]",
  duty: "bg-cat-duty text-white dark:text-[oklch(0.2_0.04_40)]",
  exam: "bg-cat-exam text-white dark:text-[oklch(0.2_0.04_200)]",
  personal: "bg-cat-personal text-white dark:text-[oklch(0.2_0.05_330)]",
  rest: "bg-cat-rest text-white dark:text-[oklch(0.2_0.05_160)]",
  other: "bg-faint text-white dark:text-[oklch(0.16_0.02_270)]",
};

/** 일정 목록 왼쪽 세로 띠 */
export const CATEGORY_STRIPE: Record<CalendarCategory, string> = {
  promotion: "bg-cat-promotion",
  leave: "bg-cat-leave",
  duty: "bg-cat-duty",
  exam: "bg-cat-exam",
  personal: "bg-cat-personal",
  rest: "bg-cat-rest",
  other: "bg-faint",
};

export const CATEGORY_NAMES: Record<CalendarCategory, string> = {
  promotion: "복무",
  leave: "출타",
  duty: "근무",
  exam: "진급시험",
  personal: "개인",
  rest: "전투휴무",
  other: "기타",
};

export function Dot({ category, className = "" }: { category: CalendarCategory; className?: string }) {
  return <span aria-hidden="true" className={`inline-block h-2 w-2 shrink-0 rounded-full ${CATEGORY_DOT[category]} ${className}`} />;
}

export function RepeatIcon() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" aria-label="반복" role="img" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17 2l3 3-3 3" />
      <path d="M4 11V9a4 4 0 0 1 4-4h12" />
      <path d="M7 22l-3-3 3-3" />
      <path d="M20 13v2a4 4 0 0 1-4 4H4" />
    </svg>
  );
}
