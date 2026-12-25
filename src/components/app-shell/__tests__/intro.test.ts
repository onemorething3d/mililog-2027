import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BottomNav } from "../BottomNav";
import { IntroSplash } from "../IntroSplash";
import { INTRO_BOOT_SCRIPT, INTRO_STORAGE_KEY, decideIntro } from "../intro-boot";

vi.mock("next/navigation", () => ({ usePathname: () => "/leave" }));

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    data,
  };
}

/** head 스크립트를 가짜 window·document로 실행해 붙인 data-intro 값을 돌려줘요. */
function runBootScript(storage: ReturnType<typeof memoryStorage> | "throws") {
  const attrs: Record<string, string> = {};
  const window = {} as { sessionStorage?: unknown };
  Object.defineProperty(window, "sessionStorage", {
    get() {
      if (storage === "throws") throw new Error("SecurityError");
      return storage;
    },
  });
  const document = { documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) } };
  new Function("window", "document", INTRO_BOOT_SCRIPT)(window, document);
  return attrs["data-intro"];
}

describe("인트로 세션 1회 판정", () => {
  it("처음 연 세션이면 재생하고 '봤음'을 남겨요", () => {
    const s = memoryStorage();
    expect(decideIntro(s)).toBe("play");
    expect(s.data.get(INTRO_STORAGE_KEY)).toBe("1");
    expect(decideIntro(s)).toBe("skip");
  });

  it("저장소를 못 쓰면(사생활 보호 모드 등) 그냥 재생해요", () => {
    expect(decideIntro(null)).toBe("play");
    expect(
      decideIntro({
        getItem: () => {
          throw new Error("blocked");
        },
        setItem: () => {},
      }),
    ).toBe("play");
  });

  it("head 스크립트도 같은 규칙으로 <html data-intro>를 붙여요", () => {
    const s = memoryStorage();
    expect(runBootScript(s)).toBe("play");
    expect(s.data.get(INTRO_STORAGE_KEY)).toBe("1");
    expect(runBootScript(s)).toBe("skip");
    expect(runBootScript(memoryStorage({ [INTRO_STORAGE_KEY]: "1" }))).toBe("skip");
    expect(runBootScript("throws")).toBe("play");
  });
});

describe("인트로 화면", () => {
  it("서버 HTML에 처음부터 들어 있고(첫 화면부터 재생) 스크린 리더에는 숨겨져요", () => {
    const html = renderToString(createElement(IntroSplash));
    expect(html).toContain('data-testid="intro-splash"');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('class="mlg-intro"');
    // MILILOG 글자가 한 글자씩 마스크 안에 있어요.
    expect(html.match(/class="mlg-intro__char"/g)).toHaveLength(7);
    expect(html).toContain("밀리로그");
    expect(html).toContain("복무의 모든 기록");
  });

  it("서버와 클라이언트 첫 렌더가 같아요(하이드레이션 불일치 없음)", () => {
    expect(renderToString(createElement(IntroSplash))).toBe(renderToString(createElement(IntroSplash)));
  });

  it("CSS: 본 세션은 숨기고, 움직임 줄이기와 다크 모드를 지원해요", () => {
    const css = readFileSync(new URL("../../../app/globals.css", import.meta.url), "utf8");
    expect(css).toMatch(/html\[data-intro="skip"\] \.mlg-intro \{\s*display: none;/);
    const reduced = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toMatch(/\.mlg-intro__stage \*\s*\{\s*animation: none !important;/);
    expect(css).toMatch(/@media \(prefers-color-scheme: dark\) \{\s*\.mlg-intro \{\s*--mi-bg: #0a0b10;/);
    // 인트로 키프레임은 transform·opacity·filter(+끝의 visibility)만 움직여요.
    const frames = [...css.matchAll(/@keyframes mlg-intro-[\w-]+ \{([\s\S]*?)\n\}/g)].map((m) => m[1]);
    expect(frames.length).toBeGreaterThan(5);
    for (const body of frames) {
      const props = [...body.matchAll(/([a-z-]+):/g)].map((m) => m[1]);
      for (const p of props) expect(["opacity", "transform", "filter", "visibility"]).toContain(p);
    }
  });
});

describe("하단 탭", () => {
  it("안전 영역 여백과 앱 모드 최소 여백 클래스를 갖고, 현재 탭을 표시해요", () => {
    const html = renderToString(createElement(BottomNav));
    expect(html).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(html).toContain("bottom-nav-safe");
    expect(html).toMatch(/aria-current="page"[^>]*href="\/leave"|href="\/leave"[^>]*aria-current="page"/);
  });

  it("앱(standalone) 휴대폰 폭에서는 제스처 바 위로 최소 1rem을 띄워요", () => {
    const css = readFileSync(new URL("../../../app/globals.css", import.meta.url), "utf8");
    expect(css).toMatch(/\(display-mode: standalone\) and \(pointer: coarse\) and \(max-width: 639\.98px\)/);
    expect(css).toMatch(/\.bottom-nav-safe \{\s*padding-bottom: max\(env\(safe-area-inset-bottom\), 1rem\);/);
  });
});
