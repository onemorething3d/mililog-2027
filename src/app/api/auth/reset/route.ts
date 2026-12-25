import { AuthApiError, adminClient, emailForServiceNumber, enforceRateLimit, findUserByEmail, isInternalEmail, publicClient, readJson, respond, siteOrigin } from "@/lib/server/auth-admin";
import { resolveLoginId } from "@/lib/supabase/service-number";

/**
 * 비밀번호 찾기 `POST /api/auth/reset` { loginId }
 * 계정에 등록된 이메일로 재설정 메일을 보내요. 링크는 `/reset-password`로 돌아와요.
 * 계정이 있는지는 알려 주지 않아요(항상 같은 안내). 이메일이 없는 예전 군번 계정만 따로 안내해요.
 */
export async function POST(request: Request) {
  return respond(async () => {
    enforceRateLimit(request, "reset");
    const body = await readJson(request);
    const id = typeof body.loginId === "string" ? resolveLoginId(body.loginId) : null;
    if (!id) throw new AuthApiError("군번(예: 25-12345678) 또는 가입할 때 넣은 이메일을 확인해 주세요.");

    const sent = { message: "등록된 이메일이 있으면 비밀번호 재설정 메일을 보냈어요. 메일의 링크를 눌러 새 비밀번호를 정해 주세요." };
    const email = id.kind === "email" ? id.email : (await emailForServiceNumber(adminClient(), id.serviceNumber)).email;
    if (isInternalEmail(email)) {
      // 없는 군번이면 계정이 있는지 드러내지 않게 같은 안내를 돌려줘요.
      if (!(await findUserByEmail(adminClient(), email))) return sent;
      throw new AuthApiError("이 군번에는 비밀번호 찾기용 이메일이 등록돼 있지 않아요. 로그인한 뒤 설정에서 이메일을 등록하거나 관리자에게 문의해 주세요.", 422);
    }

    const origin = siteOrigin(request);
    const { error } = await publicClient().auth.resetPasswordForEmail(email, { redirectTo: `${origin}/reset-password` });
    if (error && /rate limit|security purposes/i.test(error.message)) throw new AuthApiError("메일을 너무 자주 보냈어요. 잠시 뒤 다시 시도해 주세요.", 429);
    if (error) console.error("[auth/reset]", error.message);
    return sent;
  });
}
