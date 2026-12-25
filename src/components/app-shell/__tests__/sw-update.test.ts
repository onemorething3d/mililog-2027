import { describe, expect, it, vi } from "vitest";
import {
  checkForAppUpdate,
  RELOAD_GUARD_KEY,
  shouldRunUpdateCheck,
  type StorageLike,
  UPDATE_CHECK_INTERVAL_MS,
} from "../sw-update";

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
}

describe("sw-update", () => {
  it("서버와 클라이언트 buildId가 다르면 캐시를 비우고 한 번만 새로고침해요", async () => {
    const storage = createMemoryStorage();
    const reload = vi.fn();
    const clearPageCaches = vi.fn(async () => {});
    const updateRegistration = vi.fn(async () => {});
    const fetchFn = vi.fn(async () => Response.json({ buildId: "build-new" })) as unknown as typeof fetch;

    const first = await checkForAppUpdate({
      clientBuildId: "build-old",
      isOnline: true,
      fetchFn,
      storage,
      clearPageCaches,
      updateRegistration,
      reload,
    });

    expect(first).toEqual({ checked: true, reloaded: true, serverBuildId: "build-new" });
    expect(updateRegistration).toHaveBeenCalledTimes(1);
    expect(clearPageCaches).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(storage.getItem(RELOAD_GUARD_KEY)).toBe("build-new");

    const second = await checkForAppUpdate({
      clientBuildId: "build-old",
      isOnline: true,
      fetchFn,
      storage,
      clearPageCaches,
      updateRegistration,
      reload,
    });

    expect(second).toEqual({ checked: true, reloaded: false, serverBuildId: "build-new" });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("buildId가 같으면 새로고침하지 않아요", async () => {
    const reload = vi.fn();
    const fetchFn = vi.fn(async () => Response.json({ buildId: "build-same" })) as unknown as typeof fetch;

    const result = await checkForAppUpdate({
      clientBuildId: "build-same",
      isOnline: true,
      fetchFn,
      storage: createMemoryStorage(),
      reload,
    });

    expect(result).toEqual({ checked: true, reloaded: false, serverBuildId: "build-same" });
    expect(reload).not.toHaveBeenCalled();
  });

  it("오프라인이면 버전 확인을 건너뛰어요", async () => {
    const fetchFn = vi.fn() as unknown as typeof fetch;
    const reload = vi.fn();

    const result = await checkForAppUpdate({
      clientBuildId: "build-old",
      isOnline: false,
      fetchFn,
      reload,
    });

    expect(result).toEqual({ checked: false, reloaded: false });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it("버전 응답이 실패하거나 네트워크 오류여도 새로고침하지 않아요", async () => {
    const reload = vi.fn();
    const failFetch = vi.fn(async () => new Response("error", { status: 503 })) as unknown as typeof fetch;

    const res1 = await checkForAppUpdate({
      clientBuildId: "build-old",
      isOnline: true,
      fetchFn: failFetch,
      reload,
    });
    expect(res1).toEqual({ checked: true, reloaded: false });
    expect(reload).not.toHaveBeenCalled();

    const throwFetch = vi.fn(async () => {
      throw new Error("network error");
    }) as unknown as typeof fetch;
    const res2 = await checkForAppUpdate({
      clientBuildId: "build-old",
      isOnline: true,
      fetchFn: throwFetch,
      reload,
    });
    expect(res2).toEqual({ checked: true, reloaded: false });
    expect(reload).not.toHaveBeenCalled();
  });

  it("shouldRunUpdateCheck는 최소 15초 간격을 지켜요", () => {
    expect(shouldRunUpdateCheck(0, 1_000)).toBe(true);
    expect(shouldRunUpdateCheck(10_000, 10_000 + UPDATE_CHECK_INTERVAL_MS - 1)).toBe(false);
    expect(shouldRunUpdateCheck(10_000, 10_000 + UPDATE_CHECK_INTERVAL_MS)).toBe(true);
  });
});
