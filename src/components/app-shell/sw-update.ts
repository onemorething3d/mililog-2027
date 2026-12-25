export const UPDATE_CHECK_INTERVAL_MS = 15_000;
export const RELOAD_GUARD_KEY = "mililog-reloaded-build";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface UpdateCheckOptions {
  clientBuildId: string;
  isOnline?: boolean;
  fetchFn?: typeof fetch;
  storage?: StorageLike | null;
  clearPageCaches?: () => Promise<void>;
  updateRegistration?: () => Promise<unknown>;
  reload?: () => void;
}

export interface UpdateCheckResult {
  checked: boolean;
  reloaded: boolean;
  serverBuildId?: string;
}

export function shouldRunUpdateCheck(
  lastCheckedAt: number,
  now: number,
  minIntervalMs = UPDATE_CHECK_INTERVAL_MS,
): boolean {
  return lastCheckedAt <= 0 || now - lastCheckedAt >= minIntervalMs;
}

export async function clearMililogPageCaches(): Promise<void> {
  if (typeof caches === "undefined") return;
  try {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith("mililog-pages-")).map((k) => caches.delete(k)));
  } catch {
    // 캐시 접근이 제한된 환경에서도 새로고침은 진행해요.
  }
}

export async function checkForAppUpdate(options: UpdateCheckOptions): Promise<UpdateCheckResult> {
  if (options.isOnline === false) {
    return { checked: false, reloaded: false };
  }

  void options.updateRegistration?.().catch(() => {});

  const fetchFn = options.fetchFn ?? fetch;
  let serverBuildId = "";

  try {
    const res = await fetchFn("/api/version", { cache: "no-store" });
    if (!res.ok) return { checked: true, reloaded: false };
    const data = (await res.json()) as { buildId?: unknown };
    if (typeof data?.buildId === "string") {
      serverBuildId = data.buildId.trim();
    }
  } catch {
    return { checked: true, reloaded: false };
  }

  if (!serverBuildId || !options.clientBuildId || serverBuildId === options.clientBuildId) {
    return { checked: true, reloaded: false, serverBuildId };
  }

  try {
    if (options.storage?.getItem(RELOAD_GUARD_KEY) === serverBuildId) {
      return { checked: true, reloaded: false, serverBuildId };
    }
    options.storage?.setItem(RELOAD_GUARD_KEY, serverBuildId);
  } catch {
    // sessionStorage를 쓸 수 없는 환경에서도 한 번은 새로고침을 시도해요.
  }

  await options.clearPageCaches?.().catch(() => {});
  options.reload?.();
  return { checked: true, reloaded: true, serverBuildId };
}
