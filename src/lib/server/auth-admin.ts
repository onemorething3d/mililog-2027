/**
 * 군번 계정 처리 (서버 전용). `SUPABASE_SERVICE_ROLE_KEY`는 서버에서만 써요.
 *
 * - 가입: 관리자 API로 계정을 만들고(`email_confirm: true`라 인증 메일이 안 나가요) 군번을 `account_service_numbers`에 등록
 * - 로그인: 군번 → 이메일을 서버에서 찾아 바로 로그인하고 세션 토큰만 돌려줘요(이메일은 응답에 넣지 않아요)
 * - 비밀번호 찾기: 군번이나 이메일로 계정 메일을 찾아 재설정 메일을 보내요
 */
import { createClient, type Session, type SupabaseClient, type User } from "@supabase/supabase-js";
import { normalizeServiceNumber, serviceNumberFromEmail, serviceNumberToEmail } from "@/lib/supabase/service-number";
import { clientIp, sharedRateLimiter, type RateLimitRule } from "./rate-limit";

export const NAME_MAX = 20;
export const PASSWORD_MIN = 6;
export const PASSWORD_MAX = 72;
/** 요청 본문 최대 크기 (바이트). 계정 API는 짧은 JSON만 받아요. */
export const MAX_JSON_BYTES = 4_000;

export class AuthApiError extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly headers: Record<string, string> = {},
  ) {
    super(message);
  }
}

/**
 * IP별 요청 제한 (계정 API). 넘으면 429 + Retry-After.
 * 부대 사이버지식정보방·공용 와이파이처럼 여러 병사가 IP 하나를 같이 쓰는 경우가 많아 넉넉하게 잡았어요.
 */
export const AUTH_RATE_LIMITS = {
  login: { max: 60, windowMs: 5 * 60_000 },
  signup: { max: 20, windowMs: 60 * 60_000 },
  reset: { max: 10, windowMs: 15 * 60_000 },
  account: { max: 30, windowMs: 5 * 60_000 },
} as const satisfies Record<string, RateLimitRule>;

export function enforceRateLimit(request: Request, bucket: keyof typeof AUTH_RATE_LIMITS): void {
  const r = sharedRateLimiter().hit(`auth:${bucket}:${clientIp(request)}`, AUTH_RATE_LIMITS[bucket]);
  if (!r.ok) {
    throw new AuthApiError("요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.", 429, { "retry-after": String(r.retryAfterSec) });
  }
}

/**
 * 재설정 메일 링크가 돌아올 주소의 origin.
 * `NEXT_PUBLIC_SITE_URL`이 있으면 그 값을 써요(Host 헤더를 바꿔 보낸 요청이 링크 주소를 정하지 못하게).
 */
export function siteOrigin(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) {
    try {
      const u = new URL(configured);
      if (u.protocol === "https:" || u.protocol === "http:") return u.origin;
    } catch {
      // 잘못된 값이면 요청 주소로 폴백해요.
    }
  }
  return new URL(request.url).origin;
}

function env() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !anon || !service) throw new AuthApiError("로그인 서버 설정이 끝나지 않았어요. 관리자에게 알려 주세요.", 503);
  return { url, anon, service };
}

const noSession = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } } as const;

export function adminClient(): SupabaseClient {
  const { url, service } = env();
  return createClient(url, service, noSession);
}

/** 사용자 대신 로그인·재설정 메일을 보낼 때 쓰는 공개 키 클라이언트 (implicit: 메일 링크가 #access_token으로 돌아와요) */
export function publicClient(): SupabaseClient {
  const { url, anon } = env();
  return createClient(url, anon, { auth: { ...noSession.auth, flowType: "implicit" } });
}

export function cleanName(input: unknown): string | null {
  if (typeof input !== "string") return null;
  // 제어 문자(줄바꿈·탭 등)는 공백으로 바꾸고 이어진 공백은 하나로 줄여요.
  const name = input.replace(/[\u0000-\u001f\u007f]/g, " ").trim().replace(/\s+/g, " ");
  return name.length >= 1 && name.length <= NAME_MAX ? name : null;
}

export function cleanEmail(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const email = input.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 ? email : null;
}

export function isInternalEmail(email: string | null | undefined): boolean {
  return serviceNumberFromEmail(email) !== null;
}

async function emailForUserId(admin: SupabaseClient, userId: string): Promise<string | null> {
  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error) return null;
  return data.user?.email ?? null;
}

/** 군번으로 계정 이메일을 찾아요. 등록이 없으면 예전 방식 내부 이메일로 폴백해요. */
export async function emailForServiceNumber(admin: SupabaseClient, serviceNumber: string): Promise<{ email: string; registered: boolean }> {
  const { data, error } = await admin.from("account_service_numbers").select("user_id").eq("service_number", serviceNumber).maybeSingle();
  if (error) throw new AuthApiError("군번을 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요.", 503);
  if (data?.user_id) {
    const email = await emailForUserId(admin, data.user_id);
    if (email) return { email, registered: true };
  }
  return { email: serviceNumberToEmail(serviceNumber), registered: false };
}

/** 군번을 계정에 등록해요. 다른 계정이 이미 쓰고 있으면 false */
export async function claimServiceNumber(admin: SupabaseClient, serviceNumber: string, userId: string): Promise<boolean> {
  const { error } = await admin.from("account_service_numbers").insert({ service_number: serviceNumber, user_id: userId });
  if (!error) return true;
  if (error.code === "23505") {
    const { data } = await admin.from("account_service_numbers").select("user_id").eq("service_number", serviceNumber).maybeSingle();
    return data?.user_id === userId;
  }
  throw new AuthApiError("군번을 등록하지 못했어요. 잠시 뒤 다시 시도해 주세요.", 503);
}

export async function isServiceNumberTaken(admin: SupabaseClient, serviceNumber: string): Promise<boolean> {
  const { data, error } = await admin.from("account_service_numbers").select("user_id").eq("service_number", serviceNumber).maybeSingle();
  if (error) throw new AuthApiError("군번을 확인하지 못했어요. 잠시 뒤 다시 시도해 주세요.", 503);
  if (data) return true;
  // 예전 방식(군번만으로 만든 계정)도 같은 군번이면 막아요.
  const legacy = await findUserByEmail(admin, serviceNumberToEmail(serviceNumber));
  return legacy !== null;
}

export async function findUserByEmail(admin: SupabaseClient, email: string): Promise<User | null> {
  // 관리자 API에는 이메일로 바로 찾는 함수가 없어 페이지를 넘기며 찾아요(사용자 수가 적은 앱 기준).
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) return null;
    const hit = data.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (hit) return hit;
    if (data.users.length < 1000) break;
  }
  return null;
}

export async function signInForSession(email: string, password: string): Promise<Session> {
  const { data, error } = await publicClient().auth.signInWithPassword({ email, password });
  if (error || !data.session) {
    if (error && /rate limit|security purposes/i.test(error.message)) throw new AuthApiError("잠시 뒤에 다시 시도해 주세요.", 429);
    throw new AuthApiError("군번(이메일) 또는 비밀번호가 맞지 않아요.", 401);
  }
  return data.session;
}

export function sessionPayload(session: Session) {
  return { access_token: session.access_token, refresh_token: session.refresh_token };
}

/** 요청의 Bearer 토큰으로 로그인한 사용자를 확인해요. */
export async function userFromRequest(request: Request): Promise<User> {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  if (!token) throw new AuthApiError("로그인이 필요해요.", 401);
  const { data, error } = await adminClient().auth.getUser(token);
  if (error || !data.user) throw new AuthApiError("로그인이 필요해요.", 401);
  return data.user;
}

export function serviceNumberOf(user: User): string | null {
  const meta = user.user_metadata?.service_number;
  return (typeof meta === "string" ? normalizeServiceNumber(meta) : null) ?? serviceNumberFromEmail(user.email);
}

/**
 * JSON 본문 읽기. `content-type: application/json`만 받아요.
 * (다른 사이트의 `<form>`·단순 요청은 이 헤더를 못 붙이고, 붙이면 CORS 사전 요청에서 막혀요 → CSRF 방어)
 */
export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const type = request.headers.get("content-type") ?? "";
  if (!/^application\/json\b/i.test(type.trim())) throw new AuthApiError("요청 형식이 잘못됐어요.", 415);
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_JSON_BYTES) throw new AuthApiError("요청이 너무 커요.", 413);
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_JSON_BYTES) throw new AuthApiError("요청이 너무 커요.", 413);
  let body: unknown;
  try {
    body = JSON.parse(text || "{}");
  } catch {
    throw new AuthApiError("요청 형식이 잘못됐어요.", 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new AuthApiError("요청 형식이 잘못됐어요.", 400);
  return body as Record<string, unknown>;
}

export function respond(fn: () => Promise<Record<string, unknown>>): Promise<Response> {
  const headers = { "cache-control": "no-store" };
  return fn().then(
    (body) => Response.json({ ok: true, ...body }, { headers }),
    (e: unknown) => {
      if (e instanceof AuthApiError) return Response.json({ ok: false, error: e.message }, { status: e.status, headers: { ...headers, ...e.headers } });
      console.error("[auth]", e);
      return Response.json({ ok: false, error: "알 수 없는 오류예요. 잠시 뒤 다시 시도해 주세요." }, { status: 500, headers });
    },
  );
}
