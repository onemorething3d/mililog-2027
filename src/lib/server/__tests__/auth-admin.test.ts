import { afterEach, describe, expect, it, vi } from "vitest";
import { AUTH_RATE_LIMITS, AuthApiError, cleanEmail, cleanName, enforceRateLimit, readJson, respond, siteOrigin } from "../auth-admin";

const post = (body: string, headers: Record<string, string> = { "content-type": "application/json" }) =>
  new Request("https://app.test/api/auth/login", { method: "POST", body, headers });

describe("readJson", () => {
  it("JSON 객체를 읽어요", async () => {
    await expect(readJson(post('{"a":1}'))).resolves.toEqual({ a: 1 });
    await expect(readJson(post("", { "content-type": "application/json; charset=utf-8" }))).resolves.toEqual({});
  });

  it("content-type이 JSON이 아니면 415 (다른 사이트 form 전송 차단)", async () => {
    await expect(readJson(post('{"a":1}', { "content-type": "text/plain" }))).rejects.toMatchObject({ status: 415 });
    await expect(readJson(post('{"a":1}', {}))).rejects.toMatchObject({ status: 415 });
  });

  it("배열·원시값·깨진 JSON은 400", async () => {
    await expect(readJson(post("[1,2]"))).rejects.toMatchObject({ status: 400 });
    await expect(readJson(post('"x"'))).rejects.toMatchObject({ status: 400 });
    await expect(readJson(post("{oops"))).rejects.toMatchObject({ status: 400 });
  });

  it("너무 큰 본문은 413 (한글은 바이트로 세요)", async () => {
    await expect(readJson(post(JSON.stringify({ a: "가".repeat(1_500) })))).rejects.toMatchObject({ status: 413 });
  });
});

describe("cleanName · cleanEmail", () => {
  it("공백·제어 문자를 정리하고 길이를 확인해요", () => {
    expect(cleanName("  홍\n\t길동  ")).toBe("홍 길동");
    expect(cleanName("   ")).toBeNull();
    expect(cleanName("가".repeat(21))).toBeNull();
    expect(cleanName(3)).toBeNull();
  });
  it("이메일은 소문자로 바꾸고 형식을 확인해요", () => {
    expect(cleanEmail(" Me@Example.COM ")).toBe("me@example.com");
    expect(cleanEmail("nope")).toBeNull();
  });
});

describe("siteOrigin", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("NEXT_PUBLIC_SITE_URL이 있으면 그 origin을 써요", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://mililog.example.com/some/path");
    expect(siteOrigin(new Request("https://evil.test/api"))).toBe("https://mililog.example.com");
  });
  it("없거나 잘못되면 요청 주소를 써요", () => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "");
    expect(siteOrigin(new Request("https://app.test/api"))).toBe("https://app.test");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "javascript:alert(1)");
    expect(siteOrigin(new Request("https://app.test/api"))).toBe("https://app.test");
  });
});

describe("respond", () => {
  it("성공은 { ok: true, ... }, no-store", async () => {
    const res = await respond(async () => ({ hello: 1 }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ ok: true, hello: 1 });
  });
  it("AuthApiError는 상태 코드·헤더를 그대로 돌려줘요", async () => {
    const res = await respond(async () => {
      throw new AuthApiError("too many", 429, { "retry-after": "30" });
    });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("30");
    expect(await res.json()).toEqual({ ok: false, error: "too many" });
  });
  it("모르는 오류는 내용을 숨기고 500", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const res = await respond(async () => {
      throw new Error("db password leaked?");
    });
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("leaked");
    spy.mockRestore();
  });
});

describe("enforceRateLimit", () => {
  it("가입은 IP당 시간당 정해진 횟수까지", () => {
    const req = new Request("https://app.test/api/auth/signup", { headers: { "x-forwarded-for": "192.0.2.77" } });
    for (let i = 0; i < AUTH_RATE_LIMITS.signup.max; i++) enforceRateLimit(req, "signup");
    try {
      enforceRateLimit(req, "signup");
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(AuthApiError);
      expect((e as AuthApiError).status).toBe(429);
      expect(Number((e as AuthApiError).headers["retry-after"])).toBeGreaterThan(0);
    }
  });
});
