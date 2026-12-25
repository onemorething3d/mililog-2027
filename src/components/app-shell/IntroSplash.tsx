"use client";

import { useEffect, useRef, useState } from "react";

const WORDMARK = "MILILOG";

/** 끝 애니메이션이 안 끝나는 드문 경우(백그라운드 탭 등)에도 인트로를 치우는 안전 시간 */
const FAILSAFE_MS = 2600;

/**
 * 앱을 처음 열 때 한 번 재생하는 인트로 (약 1.4초).
 *
 * - 서버 HTML에 들어 있고 움직임은 전부 CSS(`globals.css`의 `.mlg-intro`)라서 JS가 늦게 와도 첫 화면부터 재생돼요.
 * - 세션마다 한 번: `<head>`의 INTRO_BOOT_SCRIPT가 이미 본 세션이면 `<html data-intro="skip">`을 붙여 숨겨요.
 * - 누르거나 키를 누르면 바로 넘어가요. `prefers-reduced-motion: reduce`면 움직임 없이 짧게 사라져요.
 * - 다크/라이트는 CSS 미디어 쿼리로 처음부터 맞춰요(다크 모드에서 흰 화면이 번쩍이지 않아요).
 */
export function IntroSplash() {
  const [phase, setPhase] = useState<"play" | "exit" | "done">("play");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const skip = document.documentElement.getAttribute("data-intro") === "skip";
    const finish = () => setPhase("done");
    if (skip) {
      const raf = requestAnimationFrame(finish);
      return () => cancelAnimationFrame(raf);
    }
    const leave = () => setPhase((p) => (p === "play" ? "exit" : p));
    const failsafe = window.setTimeout(finish, FAILSAFE_MS);
    window.addEventListener("keydown", leave);
    return () => {
      window.clearTimeout(failsafe);
      window.removeEventListener("keydown", leave);
    };
  }, []);

  if (phase === "done") return null;

  return (
    <div
      ref={ref}
      aria-hidden="true"
      data-testid="intro-splash"
      className={phase === "exit" ? "mlg-intro is-exiting" : "mlg-intro"}
      onPointerDown={() => setPhase("exit")}
      onAnimationEnd={(e) => {
        // 자식 요소의 애니메이션 끝 이벤트도 올라오므로, 바깥 판 자체의 퇴장이 끝났을 때만 치워요.
        if (e.target === ref.current && e.animationName.startsWith("mlg-intro-out")) setPhase("done");
      }}
    >
      <div className="mlg-intro__stage">
        <svg className="mlg-intro__mark" viewBox="0 0 512 512" width="88" height="88" focusable="false">
          <defs>
            <linearGradient id="mlg-intro-bg" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#5b55f0" />
              <stop offset="1" stopColor="#3a2fb5" />
            </linearGradient>
            <radialGradient id="mlg-intro-sheen" cx="0.18" cy="0.02" r="1">
              <stop offset="0" stopColor="#fff" stopOpacity="0.28" />
              <stop offset="0.55" stopColor="#fff" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="512" height="512" rx="116" fill="url(#mlg-intro-bg)" />
          <rect width="512" height="512" rx="116" fill="url(#mlg-intro-sheen)" />
          <rect className="mlg-i-bar mlg-i-bar--1" x="92" y="138" width="180" height="62" rx="31" fill="#fff" fillOpacity="0.42" />
          <rect className="mlg-i-bar mlg-i-bar--2" x="164" y="226" width="256" height="62" rx="31" fill="#fff" />
          <rect className="mlg-i-bar mlg-i-bar--3" x="248" y="314" width="140" height="62" rx="31" fill="#fff" fillOpacity="0.78" />
          <rect className="mlg-i-stem" x="286" y="108" width="28" height="304" rx="14" fill="#fbbf24" />
          <circle className="mlg-i-ring" cx="300" cy="108" r="40" fill="none" stroke="#fbbf24" strokeWidth="10" />
          <g className="mlg-i-node mlg-i-node--2">
            <circle cx="300" cy="108" r="34" fill="#fbbf24" />
            <circle cx="300" cy="108" r="13" fill="#3a2fb5" />
          </g>
        </svg>

        <p className="mlg-intro__word">
          {WORDMARK.split("").map((ch, i) => (
            <span key={i} className="mlg-intro__mask">
              <span className="mlg-intro__char" style={{ animationDelay: `${380 + i * 34}ms` }}>
                {ch}
              </span>
            </span>
          ))}
        </p>
        <span className="mlg-intro__rule" />
        <p className="mlg-intro__sub">
          밀리로그<span className="mlg-intro__dot">·</span>복무의 모든 기록
        </p>
      </div>
    </div>
  );
}
