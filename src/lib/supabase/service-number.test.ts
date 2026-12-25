import { describe, expect, it } from "vitest";
import { accountLabel, normalizeServiceNumber, resolveLoginId, serviceNumberFromEmail, serviceNumberToEmail } from "./service-number";

describe("군번 로그인", () => {
  it("군번을 정규화해요", () => {
    expect(normalizeServiceNumber("25-12345678")).toBe("25-12345678");
    expect(normalizeServiceNumber(" 2512345678 ")).toBe("25-12345678");
    expect(normalizeServiceNumber("25 1234 5678")).toBe("25-12345678");
    expect(normalizeServiceNumber("123")).toBeNull();
    expect(normalizeServiceNumber("abc-1234567")).toBeNull();
  });

  it("군번과 내부 이메일을 오가요", () => {
    const email = serviceNumberToEmail("25-12345678");
    expect(email).toBe("sn-2512345678@users.mililog.vercel.app");
    expect(serviceNumberFromEmail(email)).toBe("25-12345678");
    expect(serviceNumberFromEmail("me@gmail.com")).toBeNull();
    expect(accountLabel(email)).toBe("군번 25-12345678");
    expect(accountLabel("me@gmail.com")).toBe("me@gmail.com");
  });

  it("@가 있으면 이메일, 없으면 군번으로 처리해요", () => {
    expect(resolveLoginId("Me@Gmail.com")).toEqual({ kind: "email", email: "me@gmail.com", label: "Me@Gmail.com" });
    expect(resolveLoginId("25-12345678")).toMatchObject({ kind: "service_number", serviceNumber: "25-12345678" });
    expect(resolveLoginId("me@")).toBeNull();
    expect(resolveLoginId("")).toBeNull();
  });
});
