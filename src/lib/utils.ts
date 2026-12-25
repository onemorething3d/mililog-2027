import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** shadcn/ui className 합치기: 뒤에 온 Tailwind 클래스가 앞의 같은 속성을 덮어써요. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
