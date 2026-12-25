import { describe, expect, it } from "vitest";
import { RateLimiter, clientIp } from "../rate-limit";

describe("RateLimiter", () => {
  it("창 안에서 max번까지 허용하고 그다음부터 막아요", () => {
    let now = 1_000;
    const rl = new RateLimiter(() => now);
    const rule = { max: 3, windowMs: 60_000 };
    expect(rl.hit("a", rule)).toEqual({ ok: true, remaining: 2, retryAfterSec: 0 });
    expect(rl.hit("a", rule).ok).toBe(true);
    expect(rl.hit("a", rule)).toEqual({ ok: true, remaining: 0, retryAfterSec: 0 });
    now += 10_000;
    expect(rl.hit("a", rule)).toEqual({ ok: false, remaining: 0, retryAfterSec: 50 });
  });

  it("키마다 따로 세고, 창이 지나면 다시 허용해요", () => {
    let now = 0;
    const rl = new RateLimiter(() => now);
    const rule = { max: 1, windowMs: 1_000 };
    expect(rl.hit("a", rule).ok).toBe(true);
    expect(rl.hit("a", rule).ok).toBe(false);
    expect(rl.hit("b", rule).ok).toBe(true);
    now = 1_000;
    expect(rl.hit("a", rule).ok).toBe(true);
  });

  it("키가 너무 많아지면 오래된 것부터 정리해요", () => {
    const rl = new RateLimiter(() => 0);
    for (let i = 0; i < 10_050; i++) rl.hit(`k${i}`, { max: 1, windowMs: 1_000 });
    expect(rl.size).toBeLessThanOrEqual(10_000);
  });
});

describe("clientIp", () => {
  const req = (headers: Record<string, string>) => new Request("https://x.test/", { headers });
  it("x-forwarded-for의 첫 값을 써요", () => {
    expect(clientIp(req({ "x-forwarded-for": "203.0.113.1, 10.0.0.1" }))).toBe("203.0.113.1");
  });
  it("없으면 x-real-ip, 그것도 없으면 unknown", () => {
    expect(clientIp(req({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
    expect(clientIp(req({}))).toBe("unknown");
  });
});
