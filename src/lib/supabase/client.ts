import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";

/**
 * Supabase 브라우저 클라이언트.
 * `.env.local`에 NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY가 없으면 null이고,
 * 앱은 로컬 저장소만으로 동작해요.
 */
let client: SupabaseClient | null | undefined;

export function isSupabaseConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

export function getSupabase(): SupabaseClient | null {
  if (client !== undefined) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  client = url && key
    ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true }, global: { fetch: fetchWithTimeout } })
    : null;
  return client;
}

/** 연결은 됐는데 응답이 없는 망(군부대 와이파이 등)에서 동기화가 끝없이 멈추지 않게 요청마다 시간 제한을 둬요. */
export const SUPABASE_FETCH_TIMEOUT_MS = 15_000;

export function fetchWithTimeout(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const timeout = AbortSignal.timeout(SUPABASE_FETCH_TIMEOUT_MS);
  const signal = init.signal && typeof AbortSignal.any === "function" ? AbortSignal.any([init.signal, timeout]) : (init.signal ?? timeout);
  return fetch(input, { ...init, signal });
}

/**
 * supabase-js는 토큰 갱신이 네트워크 오류로 실패하면 같은 갱신 토큰으로는 60초 동안 다시 묻지 않고 그 실패를 돌려줘요.
 * 그러면 연결이 돌아온 직후의 자동 동기화와 "지금 동기화"가 서버에 묻지도 않고 바로 실패해요(E2E에서 확인).
 * 동기화는 연결 복귀·수동·저장·30초 재시도 때만 돌아서 폭주하지 않으니, 동기화를 시작할 때 이 대기를 비워요.
 */
export function clearRefreshFailureCooldown(supabase: SupabaseClient): void {
  const auth = supabase.auth as unknown as { lastRefreshFailure?: unknown };
  if (auth.lastRefreshFailure) auth.lastRefreshFailure = null;
}

/** 저장된 세션 JSON에서 사용자. 갱신 토큰이 있어야 진짜 세션이에요. */
export function userFromStoredSession(raw: string | null): User | null {
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as { refresh_token?: unknown; user?: { id?: unknown } | null } | null;
    return s && typeof s.refresh_token === "string" && s.refresh_token && typeof s.user?.id === "string" ? (s.user as User) : null;
  } catch {
    return null;
  }
}

/**
 * 이 기기 저장소에 남아 있는 세션의 사용자 (네트워크 없이).
 * 오프라인에서 만료된 토큰을 갱신하지 못하면 `getSession()`이 null을 주지만 세션은 저장소에 그대로 있어요.
 * 그때 로그인 화면으로 보내지 않고 이 기기 데이터로 앱을 열 때 써요. 서버 쓰기는 연결 뒤 토큰 갱신이 돼야 해요.
 */
export function storedSessionUser(supabase: SupabaseClient | null = getSupabase()): User | null {
  if (!supabase || typeof window === "undefined") return null;
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
    const key = (supabase.auth as unknown as { storageKey?: string }).storageKey ?? `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;
    return userFromStoredSession(window.localStorage.getItem(key));
  } catch {
    return null;
  }
}

/**
 * 지금 로그인한 사용자 id (없으면 null).
 *
 * `auth.getUser()`는 부를 때마다 Auth 서버에 묻는 네트워크 요청이라 저장할 때마다 쓰면 느리고, 오프라인이면 실패해요.
 * 여기서는 이 기기에 저장된 세션(`getSession`, 만료됐으면 자동 갱신)만 봐요. 실제 쓰기 권한은 서버 RLS가 토큰으로 다시 확인해요.
 */
export async function sessionUserId(supabase: SupabaseClient | null = getSupabase()): Promise<string | null> {
  if (!supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.user.id ?? null;
  } catch {
    return null;
  }
}
