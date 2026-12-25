import { connection } from "next/server";

/**
 * 상태 확인 + Supabase 깨우기 (`GET /api/health`).
 *
 * Supabase 무료 플랜은 7일 동안 DB 요청이 없으면 프로젝트를 일시정지해요.
 * GitHub Actions(`.github/workflows/supabase-keepalive.yml`)가 이 주소를 주기적으로 불러
 * PostgREST → Postgres까지 가는 아주 가벼운 쿼리를 하나 보내요.
 *
 * - 서비스 키가 있으면 `service_profiles`를 `HEAD` + `count=estimated`로 조회해요(행 내용은 안 받아요).
 * - 없으면 공개 키로 같은 요청을 보내요. RLS·권한 때문에 401/403이 와도 그 응답은 Postgres가 만든 것이라
 *   DB에 요청이 닿은 것으로 쳐요. 연결 자체가 안 되거나 5xx면 503을 돌려줘요.
 * - 응답에는 개인정보 없이 `{ ok, db }`만 담아요.
 */
const TIMEOUT_MS = 8_000;

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "cache-control": "no-store" } });

export async function GET() {
  await connection();

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return json({ ok: true, db: "not_configured" });

  try {
    const res = await fetch(`${url.replace(/\/$/, "")}/rest/v1/service_profiles?select=user_id&limit=1`, {
      method: "HEAD",
      headers: { apikey: key, Authorization: `Bearer ${key}`, Prefer: "count=estimated" },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status >= 500) return json({ ok: false, db: "error", status: res.status }, 503);
    return json({ ok: true, db: res.ok ? "reachable" : "reachable_restricted", status: res.status });
  } catch {
    return json({ ok: false, db: "unreachable" }, 503);
  }
}
