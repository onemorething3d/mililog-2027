import { persist } from "./persist";
import type { ServiceSettings } from "@/lib/military";
import { parseStoredSettings } from "./serialize";

/**
 * 복무 설정 클라이언트 저장소.
 *
 * - 화면은 항상 이 저장소(로컬)를 읽어요. 그래서 Supabase 없이도 바로 동작해요.
 * - localStorage를 못 쓰면(사생활 보호 모드 등) 메모리에만 들고 있어요.
 * - Supabase가 설정돼 있고 로그인돼 있으면 `remote-sync.ts`가 서버와 맞춰요.
 *
 * snapshot 값
 * - `undefined`: 아직 못 읽음 (서버 렌더링)
 * - `null`: 저장된 설정 없음 (첫 실행)
 */
export const SETTINGS_STORAGE_KEY = "mililog:service-settings:v1";

type Listener = () => void;

let memory: ServiceSettings | null = null;
let cache: ServiceSettings | null | undefined;
const listeners = new Set<Listener>();

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function readFromStorage(): ServiceSettings | null {
  const s = storage();
  if (!s) return memory;
  try {
    const raw = s.getItem(SETTINGS_STORAGE_KEY);
    return raw ? parseStoredSettings(JSON.parse(raw)) : null;
  } catch {
    return memory;
  }
}

function emit() {
  for (const l of listeners) l();
}

function onStorage(e: StorageEvent) {
  if (e.key !== SETTINGS_STORAGE_KEY) return;
  cache = readFromStorage();
  emit();
}

export const settingsStore = {
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    if (listeners.size === 1 && typeof window !== "undefined") window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0 && typeof window !== "undefined") window.removeEventListener("storage", onStorage);
    };
  },

  getSnapshot(): ServiceSettings | null {
    if (cache === undefined) cache = readFromStorage();
    return cache;
  },

  getServerSnapshot(): ServiceSettings | null | undefined {
    return undefined;
  },

  set(settings: ServiceSettings | null): void {
    memory = settings;
    cache = settings;
    persist(SETTINGS_STORAGE_KEY, settings);
    emit();
  },
};
