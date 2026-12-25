import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    connection: vi.fn(async () => {}),
  };
});

import { GET } from "../route";

describe("GET /api/version", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("buildId와 no-store 캐시 헤더를 돌려줘요", async () => {
    vi.stubEnv("NEXT_PUBLIC_BUILD_ID", "test-build-123");

    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store, no-cache, must-revalidate");
    expect(await res.json()).toEqual({ buildId: "test-build-123" });
  });
});
