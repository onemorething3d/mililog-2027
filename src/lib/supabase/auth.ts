"use client";

import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { getSupabase, isSupabaseConfigured, storedSessionUser } from "./client";
import { normalizeServiceNumber, serviceNumberFromEmail } from "./service-number";

export type AuthState =
  | { status: "unconfigured" }
  | { status: "loading" }
  | { status: "signed-out" }
  | {
      status: "signed-in";
      userId: string;
      /** Auth 계정 이메일 (예전 군번 계정은 내부 주소 `sn-…@users.mililog.vercel.app`) */
      email: string | null;
      name: string | null;
      serviceNumber: string | null;
      /** 비밀번호 찾기 메일을 받을 수 있는 실제 이메일 */
      recoveryEmail: string | null;
    };

export function authStateOf(user: User | null | undefined): AuthState {
  if (!user) return { status: "signed-out" };
  const meta = user.user_metadata ?? {};
  const name = typeof meta.name === "string" && meta.name.trim() ? meta.name.trim() : null;
  const metaSn = typeof meta.service_number === "string" ? normalizeServiceNumber(meta.service_number) : null;
  const internalSn = serviceNumberFromEmail(user.email);
  return {
    status: "signed-in",
    userId: user.id,
    email: user.email ?? null,
    name,
    serviceNumber: metaSn ?? internalSn,
    recoveryEmail: internalSn ? null : (user.email ?? null),
  };
}

/** 지금 로그인 상태. Supabase 환경변수가 없으면 "unconfigured" */
export function useAuth(): AuthState {
  const [state, setState] = useState<AuthState>(() => (isSupabaseConfigured() ? { status: "loading" } : { status: "unconfigured" }));
  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return;
    let alive = true;
    // 저장된 세션이 있으면 네트워크를 기다리지 않고 바로 앱을 열어요(오프라인 시작).
    // getSession()은 만료 토큰 갱신을 오프라인에서 최대 30초까지 재시도한 뒤 null을 줘요.
    const stored = storedSessionUser(supabase);
    if (stored) queueMicrotask(() => {
      if (alive) setState((prev) => (prev.status === "loading" ? authStateOf(stored) : prev));
    });
    // 세션이 null이어도 저장소에 남아 있으면(갱신만 실패) 로그인 상태로 둬요. 진짜 로그아웃이면 저장소도 비어요.
    const resolve = (user: User | null | undefined) => authStateOf(user ?? storedSessionUser(supabase));
    supabase.auth.getSession().then(
      ({ data }) => {
        if (alive) setState(resolve(data.session?.user));
      },
      // 저장된 세션을 못 읽으면(손상된 저장소 등) 스플래시에 멈추지 않고 로그인 화면으로 보내요.
      () => {
        if (alive) setState(resolve(null));
      },
    );
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      setState(event === "SIGNED_OUT" ? authStateOf(null) : resolve(session?.user));
    });
    return () => {
      alive = false;
      sub.subscription.unsubscribe();
    };
  }, []);
  return state;
}

export type AuthResult = { ok: true; message?: string } | { ok: false; error: string };

function client() {
  const supabase = getSupabase();
  if (!supabase) throw new Error("Supabase가 설정되지 않았어요.");
  return supabase;
}

type ApiBody = { ok: boolean; error?: string; message?: string; session?: { access_token: string; refresh_token: string } };

const AUTH_API_TIMEOUT_MS = 20_000;

/** 계정 API 호출. 네트워크 오류·시간 초과도 던지지 않고 `{ ok: false, error }`로 돌려줘요. */
export async function callAuthApi(path: string, body: unknown, token?: string): Promise<ApiBody> {
  let res: Response;
  try {
    res = await fetch(`/api/auth/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(AUTH_API_TIMEOUT_MS),
    });
  } catch (e) {
    const timedOut = e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError");
    return {
      ok: false,
      error: timedOut ? "서버 응답이 너무 늦어요. 잠시 뒤 다시 시도해 주세요." : "서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.",
    };
  }
  const data = (await res.json().catch(() => null)) as ApiBody | null;
  if (data && typeof data.ok === "boolean") return data;
  if (res.status === 429) return { ok: false, error: "요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요." };
  return { ok: false, error: `서버 응답이 이상해요. (${res.status})` };
}

async function adoptSession(r: ApiBody): Promise<AuthResult> {
  if (!r.ok || !r.session) return { ok: false, error: r.error ?? "로그인하지 못했어요." };
  try {
    const { error } = await client().auth.setSession(r.session);
    return error ? { ok: false, error: "로그인 정보를 저장하지 못했어요. 다시 시도해 주세요." } : { ok: true };
  } catch {
    return { ok: false, error: "로그인 정보를 저장하지 못했어요. 다시 시도해 주세요." };
  }
}

/** 군번 또는 이메일 + 비밀번호로 로그인. 군번이면 서버가 계정 이메일을 찾아 로그인해 줘요. */
export async function signInWithPassword(loginId: string, password: string): Promise<AuthResult> {
  return adoptSession(await callAuthApi("login", { loginId, password }));
}

export interface SignUpInput {
  serviceNumber: string;
  name: string;
  email: string;
  password: string;
}

/** 군번 · 이름 · 이메일(비밀번호 찾기용) · 비밀번호로 가입하고 바로 로그인해요. 인증 메일은 안 보내요. */
export async function signUp(input: SignUpInput): Promise<AuthResult> {
  return adoptSession(await callAuthApi("signup", input));
}

/** 비밀번호 재설정 메일 보내기 (군번 또는 이메일) */
export async function requestPasswordReset(loginId: string): Promise<AuthResult> {
  const r = await callAuthApi("reset", { loginId });
  return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.error ?? "메일을 보내지 못했어요." };
}

/** 재설정 링크로 들어온 뒤(또는 로그인한 상태에서) 새 비밀번호 저장 */
export async function updatePassword(password: string): Promise<AuthResult> {
  let error: { message: string } | null;
  try {
    ({ error } = await client().auth.updateUser({ password }));
  } catch {
    return { ok: false, error: "서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요." };
  }
  if (!error) return { ok: true, message: "새 비밀번호를 저장했어요." };
  if (/should be different|same/i.test(error.message)) return { ok: false, error: "지금 비밀번호와 다른 비밀번호로 정해 주세요." };
  if (/password/i.test(error.message)) return { ok: false, error: "비밀번호가 너무 약해요. 다른 비밀번호로 정해 주세요." };
  return { ok: false, error: "저장하지 못했어요. 재설정 메일을 다시 받아 주세요." };
}

/** 이름·비밀번호 찾기용 이메일 바꾸기 */
export async function updateAccount(patch: { name?: string; email?: string }): Promise<AuthResult> {
  const supabase = client();
  const token = await supabase.auth
    .getSession()
    .then(({ data }) => data.session?.access_token)
    .catch(() => undefined);
  if (!token) return { ok: false, error: "로그인이 필요해요." };
  const r = await callAuthApi("account", patch, token);
  if (!r.ok) return { ok: false, error: r.error ?? "저장하지 못했어요." };
  // 서버에서 바꾼 정보를 세션에 반영해요(onAuthStateChange로 화면도 바뀌어요). 실패해도 저장은 끝났어요.
  await supabase.auth.refreshSession().catch(() => undefined);
  return { ok: true, message: "저장했어요." };
}

export async function signOut(): Promise<void> {
  await client().auth.signOut();
}
