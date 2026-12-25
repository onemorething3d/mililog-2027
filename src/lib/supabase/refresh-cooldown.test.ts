import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { clearRefreshFailureCooldown } from "./client";

describe("clearRefreshFailureCooldown", () => {
  it("supabase-js가 캐시한 갱신 실패를 비워 다음 동기화가 서버에 다시 묻게 해요", () => {
    const auth = { lastRefreshFailure: { refreshToken: "r", expiresAt: Date.now() + 60_000, result: {} } };
    clearRefreshFailureCooldown({ auth } as unknown as SupabaseClient);
    expect(auth.lastRefreshFailure).toBeNull();
  });
});
