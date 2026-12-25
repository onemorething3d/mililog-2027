// 저장소 제한·용량 초과 시 메모리에서 편집은 계속하되, 새로고침 전 백업을 안내해요.
const failed = new Set<string>();
const listeners = new Set<() => void>();

export const storageHealth = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  hasFailure: () => failed.size > 0,
};

export function persist(key: string, value: unknown): void {
  if (typeof window === "undefined") return;
  const before = failed.size;
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
    failed.delete(key);
  } catch {
    failed.add(key);
  }
  if (before !== failed.size) for (const listener of listeners) listener();
}
