import { AuthApiError, adminClient, claimServiceNumber, cleanEmail, enforceRateLimit, cleanName, isInternalEmail, readJson, respond, serviceNumberOf, userFromRequest } from "@/lib/server/auth-admin";

/**
 * 내 계정 정보 바꾸기 `POST /api/auth/account` (Authorization: Bearer <access_token>)
 * { name?, email? } — 이름, 비밀번호 찾기용 이메일
 * 메일 인증을 쓰지 않으므로 이메일은 관리자 API로 바로 바꿔요(군번 로그인은 군번→이메일을 서버가 찾아서 그대로 돼요).
 */
export async function POST(request: Request) {
  return respond(async () => {
    enforceRateLimit(request, "account");
    const user = await userFromRequest(request);
    const body = await readJson(request);
    const update: { email?: string; email_confirm?: boolean; user_metadata?: Record<string, unknown> } = {};

    if (body.name !== undefined) {
      const name = cleanName(body.name);
      if (!name) throw new AuthApiError("이름을 1~20자로 넣어 주세요.");
      update.user_metadata = { ...user.user_metadata, name };
    }
    if (body.email !== undefined) {
      const email = cleanEmail(body.email);
      if (!email || isInternalEmail(email)) throw new AuthApiError("이메일을 확인해 주세요.");
      const serviceNumber = serviceNumberOf(user);
      if (!serviceNumber) throw new AuthApiError("군번 계정만 여기서 이메일을 바꿀 수 있어요.");
      // 이메일이 바뀌어도 군번 로그인이 되도록 군번을 먼저 이 계정에 등록해요.
      if (!(await claimServiceNumber(adminClient(), serviceNumber, user.id))) throw new AuthApiError("이 군번은 다른 계정에 등록돼 있어요. 관리자에게 문의해 주세요.", 409);
      if (email !== user.email?.toLowerCase()) {
        update.email = email;
        update.email_confirm = true;
      }
    }
    if (!update.user_metadata && !update.email) return {};

    const { error } = await adminClient().auth.admin.updateUserById(user.id, update);
    if (error) {
      if (/already|exists|registered/i.test(error.message)) throw new AuthApiError("다른 계정이 쓰고 있는 이메일이에요.", 409);
      throw new AuthApiError("저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.", 502);
    }
    return {};
  });
}
