import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTH_RATE_LIMITS } from "@/lib/server/auth-admin";
import { POST as login } from "../auth/login/route";
import { POST as signup } from "../auth/signup/route";
import { DELETE as feedDelete, GET as feedGet, PUT as feedPut } from "../calendar/feed.ics/route";

const TOKEN = "a".repeat(48);

describe("/api/calendar/feed.ics (로컬 모드)", () => {
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
  });
  afterEach(() => vi.unstubAllEnvs());

  const url = (token = TOKEN) => `https://app.test/api/calendar/feed.ics?token=${token}`;
  const settings = {
    enlistmentDate: "2026-02-02",
    serviceMonths: 18,
    rankMonths: { private: 2, private_first_class: 6, corporal: 6 },
    earlyPromotion: {},
    customPromotionDates: {},
  };

  it("토큰 형식이 틀리면 400, 없는 토큰이면 404", async () => {
    expect((await feedGet(new NextRequest(url("xyz")))).status).toBe(400);
    expect((await feedGet(new NextRequest(url("b".repeat(48))))).status).toBe(404);
  });

  it("올린 사본으로 .ics를 만들고, 같은 내용이면 ETag로 304를 돌려줘요", async () => {
    const put = await feedPut(
      new NextRequest(url(), { method: "PUT", body: JSON.stringify({ settings, records: {} }), headers: { "content-type": "application/json" } }),
    );
    expect(put.status).toBe(200);

    const first = await feedGet(new NextRequest(url()));
    expect(first.status).toBe(200);
    expect(first.headers.get("content-type")).toContain("text/calendar");
    expect(await first.text()).toContain("BEGIN:VCALENDAR");
    const etag = first.headers.get("etag");
    expect(etag).toMatch(/^".+"$/);

    const again = await feedGet(new NextRequest(url(), { headers: { "if-none-match": `W/${etag}` } }));
    expect(again.status).toBe(304);
    expect(await again.text()).toBe("");

    expect((await feedDelete(new NextRequest(url(), { method: "DELETE" }))).status).toBe(200);
    expect((await feedGet(new NextRequest(url()))).status).toBe(404);
  });

  it("너무 큰 본문은 읽기 전에 413", async () => {
    const res = await feedPut(new NextRequest(url(), { method: "PUT", body: "{}", headers: { "content-length": "3000000" } }));
    expect(res.status).toBe(413);
  });
});

describe("/api/auth/* 입력 검증", () => {
  // Supabase 설정 없이도 검증·형식 오류는 서버 호출 전에 걸러져요.
  const req = (path: string, body: unknown, ip: string, type = "application/json") =>
    new Request(`https://app.test/api/auth/${path}`, {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
      headers: { "content-type": type, "x-forwarded-for": ip },
    });

  it("JSON이 아닌 요청은 415", async () => {
    const res = await login(req("login", "loginId=1&password=2", "198.51.100.10", "application/x-www-form-urlencoded"));
    expect(res.status).toBe(415);
    expect(await res.json()).toMatchObject({ ok: false });
  });

  it("로그인: 아이디·비밀번호 형식 오류는 400", async () => {
    expect((await login(req("login", { loginId: "abc", password: "x" }, "198.51.100.11"))).status).toBe(400);
    expect((await login(req("login", { loginId: "25-12345678", password: "" }, "198.51.100.11"))).status).toBe(400);
  });

  it("가입: 비밀번호 길이 오류는 400", async () => {
    const res = await signup(req("signup", { serviceNumber: "25-12345678", name: "홍길동", email: "a@b.co", password: "123" }, "198.51.100.12"));
    expect(res.status).toBe(400);
  });

  it("로그인: 같은 IP에서 너무 많이 시도하면 429 + Retry-After", async () => {
    let last: Response | null = null;
    for (let i = 0; i <= AUTH_RATE_LIMITS.login.max; i++) last = await login(req("login", { loginId: "abc" }, "198.51.100.99"));
    expect(last!.status).toBe(429);
    expect(Number(last!.headers.get("retry-after"))).toBeGreaterThan(0);
  });
});
