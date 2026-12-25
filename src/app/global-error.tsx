"use client";

import { useEffect, type CSSProperties } from "react";

/**
 * 루트 레이아웃까지 무너졌을 때의 마지막 화면. 전역 CSS가 없으니 스타일을 직접 넣고,
 * 시스템 다크 모드를 따라가요.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error("[mililog] 앱 오류", error);
  }, [error]);

  return (
    <html lang="ko">
      <body style={styles.body}>
        <title>오류 · 밀리로그</title>
        <style>{`@media (prefers-color-scheme: dark){body{background:#0d0e12!important;color:#f3f1ec!important}button{background:#f3f1ec!important;color:#0d0e12!important}}`}</style>
        <main role="alert" style={styles.main}>
          <h1 style={styles.title}>앱을 여는 중에 문제가 생겼어요</h1>
          <p style={styles.text}>저장한 기록은 그대로 있어요. 다시 시도하거나 앱을 새로 고쳐 주세요.</p>
          <button type="button" onClick={() => retry()} style={styles.button}>
            다시 시도
          </button>
        </main>
      </body>
    </html>
  );
}

const styles = {
  body: {
    margin: 0,
    minHeight: "100dvh",
    display: "grid",
    placeItems: "center",
    background: "#faf9f7",
    color: "#131823",
    fontFamily: "Pretendard, -apple-system, BlinkMacSystemFont, system-ui, sans-serif",
  },
  main: { maxWidth: 360, padding: "0 20px", textAlign: "center" },
  title: { fontSize: 24, fontWeight: 800, letterSpacing: "-0.04em", margin: 0 },
  text: { fontSize: 14, lineHeight: 1.6, opacity: 0.7, margin: "10px 0 24px" },
  button: {
    height: 44,
    padding: "0 20px",
    border: 0,
    borderRadius: 8,
    background: "#16181f",
    color: "#fff",
    fontSize: 15,
    fontWeight: 700,
    cursor: "pointer",
  },
} satisfies Record<string, CSSProperties>;
