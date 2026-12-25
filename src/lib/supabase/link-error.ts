/**
 * 메일 링크(비밀번호 재설정)가 만료됐거나 이미 쓰였으면 Supabase가 주소 뒤에
 * `#error=access_denied&error_code=otp_expired…`를 붙여 돌려보내요. 로그인 화면에서 이유를 알려 줘요.
 */
export function linkErrorFrom(hash: string, search = ""): string | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const query = new URLSearchParams(search.replace(/^\?/, ""));
  const code = params.get("error_code") ?? query.get("error_code");
  const error = params.get("error") ?? query.get("error");
  if (!code && !error) return null;
  if (code === "otp_expired" || error === "access_denied") {
    return "메일 링크가 만료됐거나 이미 쓰였어요. 아래 비밀번호 찾기에서 메일을 다시 받아 주세요.";
  }
  return "메일 링크를 확인하지 못했어요. 다시 로그인하거나 비밀번호 찾기를 해 주세요.";
}
