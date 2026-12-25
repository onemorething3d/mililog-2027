import { describe, expect, it } from "vitest";
import { linkErrorFrom } from "./link-error";

describe("linkErrorFrom", () => {
  it("오류가 없으면 null", () => {
    expect(linkErrorFrom("")).toBeNull();
    expect(linkErrorFrom("#access_token=abc&type=recovery")).toBeNull();
  });
  it("만료된 링크(otp_expired)를 알아봐요", () => {
    expect(linkErrorFrom("#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid")).toContain("만료");
    expect(linkErrorFrom("", "?error_code=otp_expired")).toContain("만료");
  });
  it("다른 오류는 일반 안내", () => {
    expect(linkErrorFrom("#error=server_error")).toContain("확인하지 못했어요");
  });
});
