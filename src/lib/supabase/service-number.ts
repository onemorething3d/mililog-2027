/**
 * 군번 로그인.
 *
 * Supabase Auth는 이메일·비밀번호 계정을 쓰므로, 군번을 내부 이메일로 바꿔 저장해요.
 * 예: `25-12345678` → `sn-2512345678@users.mililog.vercel.app`
 * 메일 인증을 꺼 두었기 때문에(Confirm email OFF) 이 주소로 메일이 나가지 않고 가입하면 바로 로그인돼요.
 * 기존 이메일 계정은 그대로 쓸 수 있게, 입력에 `@`가 있으면 이메일로 처리해요.
 */
export const SERVICE_NUMBER_EMAIL_DOMAIN = "users.mililog.vercel.app";
const PREFIX = "sn-";

/** 숫자·하이픈·공백만 받아 `앞2자리-나머지` 모양으로 바꿔요. 군번이 아니면 null */
export function normalizeServiceNumber(input: string): string | null {
  const raw = input.trim();
  if (!/^[\d\s-]+$/.test(raw)) return null;
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 7 || digits.length > 12) return null;
  return `${digits.slice(0, 2)}-${digits.slice(2)}`;
}

export function serviceNumberToEmail(serviceNumber: string): string {
  return `${PREFIX}${serviceNumber.replace(/\D/g, "")}@${SERVICE_NUMBER_EMAIL_DOMAIN}`;
}

/** 내부 이메일이면 군번(`25-12345678`)을, 아니면 null */
export function serviceNumberFromEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  const m = new RegExp(`^${PREFIX}(\\d{7,12})@${SERVICE_NUMBER_EMAIL_DOMAIN.replace(/\./g, "\\.")}$`, "i").exec(email.trim());
  return m ? normalizeServiceNumber(m[1]) : null;
}

export type LoginId =
  | { kind: "email"; email: string; label: string }
  | { kind: "service_number"; email: string; serviceNumber: string; label: string };

/** 로그인 입력(군번 또는 이메일)을 Supabase에 넘길 이메일로 바꿔요. 형식이 틀리면 null */
export function resolveLoginId(input: string): LoginId | null {
  const value = input.trim();
  if (value.includes("@")) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? { kind: "email", email: value.toLowerCase(), label: value } : null;
  }
  const sn = normalizeServiceNumber(value);
  return sn ? { kind: "service_number", email: serviceNumberToEmail(sn), serviceNumber: sn, label: sn } : null;
}

/** 화면에 보여 줄 계정 이름 */
export function accountLabel(email: string | null | undefined): string {
  const sn = serviceNumberFromEmail(email);
  if (sn) return `군번 ${sn}`;
  return email ?? "계정 정보 없음";
}
