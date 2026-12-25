import {
  AuthApiError,
  PASSWORD_MAX,
  PASSWORD_MIN,
  adminClient,
  claimServiceNumber,
  cleanEmail,
  cleanName,
  enforceRateLimit,
  isServiceNumberTaken,
  readJson,
  respond,
  sessionPayload,
  signInForSession,
} from "@/lib/server/auth-admin";
import { normalizeServiceNumber } from "@/lib/supabase/service-number";

/**
 * 가입 `POST /api/auth/signup` { serviceNumber, name, email, password }
 * 메일 인증 없이 바로 계정을 만들고 세션을 돌려줘요. 이메일은 비밀번호 찾기에만 써요.
 */
export async function POST(request: Request) {
  return respond(async () => {
    enforceRateLimit(request, "signup");
    const body = await readJson(request);
    const serviceNumber = typeof body.serviceNumber === "string" ? normalizeServiceNumber(body.serviceNumber) : null;
    const name = cleanName(body.name);
    const email = cleanEmail(body.email);
    const password = typeof body.password === "string" ? body.password : "";
    if (!serviceNumber) throw new AuthApiError("군번을 확인해 주세요. (예: 25-12345678)");
    if (!name) throw new AuthApiError("이름을 1~20자로 넣어 주세요.");
    if (!email) throw new AuthApiError("비밀번호 찾기에 쓸 이메일을 확인해 주세요.");
    if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX) throw new AuthApiError(`비밀번호는 ${PASSWORD_MIN}~${PASSWORD_MAX}자로 정해 주세요.`);

    const admin = adminClient();
    if (await isServiceNumberTaken(admin, serviceNumber)) throw new AuthApiError("이미 가입된 군번이에요. 로그인하거나 비밀번호 찾기를 해 주세요.", 409);

    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { service_number: serviceNumber, name },
    });
    if (error || !data.user) {
      if (error && /already|exists|registered/i.test(error.message)) throw new AuthApiError("이미 가입된 이메일이에요. 다른 이메일을 쓰거나 비밀번호 찾기를 해 주세요.", 409);
      if (error && /password/i.test(error.message)) throw new AuthApiError("비밀번호가 너무 약해요. 다른 비밀번호로 정해 주세요.");
      throw new AuthApiError("가입하지 못했어요. 잠시 뒤 다시 시도해 주세요.", 502);
    }

    // 동시에 같은 군번으로 가입하면 한쪽만 등록되고, 진 쪽 계정은 지워요.
    if (!(await claimServiceNumber(admin, serviceNumber, data.user.id))) {
      await admin.auth.admin.deleteUser(data.user.id);
      throw new AuthApiError("이미 가입된 군번이에요. 로그인하거나 비밀번호 찾기를 해 주세요.", 409);
    }

    // 계정은 만들어졌어요. 바로 로그인만 실패했다면 "비밀번호가 틀렸다"가 아니라 다시 로그인하라고 안내해요.
    const session = await signInForSession(email, password).catch((e: unknown) => {
      if (e instanceof AuthApiError && e.status === 429) throw e;
      throw new AuthApiError("가입은 끝났어요. 로그인 탭에서 군번과 비밀번호로 로그인해 주세요.", 502);
    });
    return { session: sessionPayload(session) };
  });
}
