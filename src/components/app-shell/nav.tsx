import { Award, CalendarDays, Clock, House, Luggage, Settings, Star, type LucideIcon } from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

/** 주요 메뉴: 휴대폰은 하단 탭, 태블릿은 왼쪽 레일, PC는 왼쪽 사이드바 */
export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "홈", icon: House },
  { href: "/leave", label: "출타", icon: Luggage },
  { href: "/merit", label: "상벌점", icon: Star },
  { href: "/duty", label: "근무", icon: Clock },
  { href: "/exams", label: "진급평가", icon: Award },
  { href: "/calendar", label: "캘린더", icon: CalendarDays },
];

export const SETTINGS_ITEM: NavItem = { href: "/settings", label: "설정", icon: Settings };

export function isActivePath(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}
