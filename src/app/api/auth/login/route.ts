import { AuthApiError, adminClient, claimServiceNumber, emailForServiceNumber, enforceRateLimit, readJson, respond, sessionPayload, signInForSession, PASSWORD_MAX } from "@/lib/server/auth-admin";
import { resolveLoginId } from "@/lib/supabase/service-number";

/**
 * 로그인 `POST /api/auth/login` { loginId, password }
 * loginId가 군번이면 서버에서 계정 이메일을 찾아 로그인해요. 응답에는 세션 토큰만 담고 이메일은 넣지 않아요.
 */
export async function POST(request: Request) {
  return respond(async () => {
    enforceRateLimit(request, "login");
    const body = await readJson(request);
    const id = typeof body.loginId === "string" ? resolveLoginId(body.loginId) : null;
    const password = typeof body.password === "string" && body.password.length <= PASSWORD_MAX ? body.password : "";
    if (!id) throw new AuthApiError("군번(예: 25-12345678) 또는 이메일을 확인해 주세요.");
    if (!password) throw new AuthApiError("비밀번호를 넣어 주세요.");

    if (id.kind === "email") return { session: sessionPayload(await signInForSession(id.email, password)) };

    const admin = adminClient();
    const { email, registered } = await emailForServiceNumber(admin, id.serviceNumber);
    const session = await signInForSession(email, password);
    // 예전 방식 군번 계정: 처음 로그인할 때 군번을 등록해 같은 군번 가입을 막아요.
    if (!registered) await claimServiceNumber(admin, id.serviceNumber, session.user.id).catch(() => false);
    return { session: sessionPayload(session) };
  });
}
