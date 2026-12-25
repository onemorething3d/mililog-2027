import { persist } from "./persist";
import { DEFAULT_ANNUAL_LEAVE_DAYS, DEFAULT_RECRUIT_CONSOLATION_DAYS } from "@/lib/tracker/leave";

/**
 * 기기 공통 설정: 기본 연가 일수, 기본 신병위로 일수, 달력 주 시작 요일.
 * 로그인하면 `service_profiles.annual_leave_days`(0003)·`week_starts_on`(0004)·`recruit_consolation_days`(0005)으로 동기화돼요.
 * snapshot: 서버 렌더링 중 `undefined`.
 */
export const PREFS_STORAGE_KEY = "mililog:prefs:v1";

export interface MililogPrefs {
  /** 기본 연가 일수 (육군 18개월 24일) */
  annualLeaveDays: number;
  /** 기본 신병위로휴가 일수 (기본 4일) */
  recruitConsolationDays: number;
  /** 달력 주 시작 요일: 0 일요일(일~토), 1 월요일(월~일) */
  weekStartsOn: WeekStart;
}

export type WeekStart = 0 | 1;

export const DEFAULT_PREFS: MililogPrefs = {
  annualLeaveDays: DEFAULT_ANNUAL_LEAVE_DAYS,
  recruitConsolationDays: DEFAULT_RECRUIT_CONSOLATION_DAYS,
  weekStartsOn: 0,
};

export function parseWeekStart(raw: unknown): WeekStart | null {
  const n = typeof raw === "string" && raw.trim() !== "" ? Number(raw) : raw;
  return n === 0 || n === 1 ? n : null;
}

type Listener = () => void;
let memory: MililogPrefs = DEFAULT_PREFS;
let cache: MililogPrefs | undefined;
const listeners = new Set<Listener>();

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function parsePrefs(raw: unknown): MililogPrefs {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const days = r.annualLeaveDays;
  const recruit = r.recruitConsolationDays;
  return {
    annualLeaveDays:
      typeof days === "number" && Number.isFinite(days) && days >= 0 && days <= 365 ? Math.round(days * 10) / 10 : DEFAULT_ANNUAL_LEAVE_DAYS,
    recruitConsolationDays:
      typeof recruit === "number" && Number.isFinite(recruit) && recruit >= 0 && recruit <= 30
        ? Math.round(recruit * 10) / 10
        : DEFAULT_RECRUIT_CONSOLATION_DAYS,
    weekStartsOn: parseWeekStart(r.weekStartsOn) ?? DEFAULT_PREFS.weekStartsOn,
  };
}

function read(): MililogPrefs {
  const s = storage();
  if (!s) return memory;
  try {
    const raw = s.getItem(PREFS_STORAGE_KEY);
    return raw ? parsePrefs(JSON.parse(raw)) : DEFAULT_PREFS;
  } catch {
    return memory;
  }
}

function emit() {
  for (const l of listeners) l();
}

function onStorage(e: StorageEvent) {
  if (e.key !== PREFS_STORAGE_KEY) return;
  cache = read();
  emit();
}

export const prefsStore = {
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    if (listeners.size === 1 && typeof window !== "undefined") window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0 && typeof window !== "undefined") window.removeEventListener("storage", onStorage);
    };
  },
  getSnapshot(): MililogPrefs {
    if (cache === undefined) cache = read();
    return cache;
  },
  getServerSnapshot(): MililogPrefs | undefined {
    return undefined;
  },
  set(prefs: MililogPrefs): void {
    memory = prefs;
    cache = prefs;
    persist(PREFS_STORAGE_KEY, prefs);
    emit();
  },
};
