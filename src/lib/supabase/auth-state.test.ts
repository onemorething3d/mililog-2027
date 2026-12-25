import { describe, expect, it } from "vitest";
import type { User } from "@supabase/supabase-js";
import { authStateOf } from "./auth";
import { userFromStoredSession } from "./client";
import { validName } from "@/components/settings/AuthForms";
import { cleanEmail, cleanName, isInternalEmail } from "@/lib/server/auth-admin";

const user = (email: string, meta: Record<string, unknown> = {}) => ({ id: "u1", email, user_metadata: meta }) as unknown as User;

describe("계정 상태", () => {
  it("새 군번 계정: 실제 이메일이 비밀번호 찾기 메일이에요", () => {
    expect(authStateOf(user("me@gmail.com", { service_number: "2512345678", name: " 홍길동 " }))).toMatchObject({
      status: "signed-in",
      name: "홍길동",
      serviceNumber: "25-12345678",
      recoveryEmail: "me@gmail.com",
    });
  });

  it("예전 군번 계정: 내부 주소라 비밀번호 찾기 메일이 없어요", () => {
    expect(authStateOf(user("sn-2512345678@users.mililog.vercel.app"))).toMatchObject({
      name: null,
      serviceNumber: "25-12345678",
      recoveryEmail: null,
    });
  });

  it("예전 이메일 계정", () => {
    expect(authStateOf(user("old@naver.com"))).toMatchObject({ serviceNumber: null, recoveryEmail: "old@naver.com" });
    expect(authStateOf(null)).toEqual({ status: "signed-out" });
  });

  it("입력 검사", () => {
    expect(validName(" 홍길동 ")).toBe(true);
    expect(validName("   ")).toBe(false);
    expect(validName("가".repeat(21))).toBe(false);
    expect(cleanName("  김  철수 ")).toBe("김 철수");
    expect(cleanName(3)).toBeNull();
    expect(cleanEmail(" Me@Gmail.COM ")).toBe("me@gmail.com");
    expect(cleanEmail("nope")).toBeNull();
    expect(isInternalEmail("sn-2512345678@users.mililog.vercel.app")).toBe(true);
    expect(isInternalEmail("me@gmail.com")).toBe(false);
  });
});

describe("오프라인 시작", () => {
  it("저장된 세션에 갱신 토큰과 사용자가 있으면 그 사용자로 열어요", () => {
    const raw = JSON.stringify({ access_token: "a", refresh_token: "r", expires_at: 1, user: { id: "u1", email: "me@gmail.com" } });
    expect(userFromStoredSession(raw)?.id).toBe("u1");
  });

  it("세션이 없거나 망가졌으면 로그아웃이에요", () => {
    expect(userFromStoredSession(null)).toBeNull();
    expect(userFromStoredSession("{")).toBeNull();
    expect(userFromStoredSession(JSON.stringify({ user: { id: "u1" } }))).toBeNull();
  });
});
