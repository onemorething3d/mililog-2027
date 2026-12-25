/**
 * 앱 첫 인트로(IntroSplash)를 세션마다 한 번만 보여 주기 위한 판정.
 *
 * 인트로는 서버 HTML에 처음부터 들어 있어 JS가 오기 전 첫 화면부터 그려져요(흰 화면 깜빡임 없음).
 * 이미 본 세션이면 `<head>`의 아주 작은 스크립트가 그리기 전에 `<html data-intro="skip">`을 붙여
 * CSS가 인트로를 숨겨요. 같은 탭 안의 화면 이동(클라이언트 라우팅)은 레이아웃이 그대로라 다시 재생되지 않아요.
 */
export const INTRO_STORAGE_KEY = "mililog-intro-seen";

export type IntroDecision = "play" | "skip";

type StorageLike = Pick<Storage, "getItem" | "setItem">;

/** 이번 페이지 로드에서 인트로를 재생할지 정하고, 재생한다면 "봤음"으로 표시해요. 저장소를 못 쓰면 재생해요. */
export function decideIntro(storage: StorageLike | null | undefined): IntroDecision {
  try {
    if (!storage) return "play";
    if (storage.getItem(INTRO_STORAGE_KEY)) return "skip";
    storage.setItem(INTRO_STORAGE_KEY, "1");
  } catch {
    // 사생활 보호 모드 등에서 sessionStorage 접근이 막혀도 인트로는 그냥 재생해요.
  }
  return "play";
}

/** `<head>`에 그대로 넣는 스크립트. `decideIntro`와 같은 규칙이에요(테스트에서 두 쪽을 함께 확인해요). */
export const INTRO_BOOT_SCRIPT = `(function(){var d="play";try{var s=window.sessionStorage;if(s.getItem(${JSON.stringify(
  INTRO_STORAGE_KEY,
)}))d="skip";else s.setItem(${JSON.stringify(INTRO_STORAGE_KEY)},"1")}catch(e){}document.documentElement.setAttribute("data-intro",d)})();`;
