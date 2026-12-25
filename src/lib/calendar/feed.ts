/** .ics 구독 URL 공통 (클라이언트·서버) */
export const FEED_TOKEN_RE = /^[a-f0-9]{32,64}$/;
export const FEED_PATH = "/api/calendar/feed.ics";

export function feedUrl(origin: string, token: string): string {
  return `${origin}${FEED_PATH}?token=${token}`;
}

/** 캘린더 앱이 바로 구독 창을 여는 webcal:// 주소 */
export function webcalUrl(httpUrl: string): string {
  return httpUrl.replace(/^https?:\/\//, "webcal://");
}

/** If-None-Match 비교 (`*`, 여러 값, 약한 비교 `W/` 허용) */
export function matchesEtag(header: string | null, etag: string): boolean {
  if (!header) return false;
  return header.split(",").some((v) => {
    const t = v.trim();
    return t === "*" || t.replace(/^W\//, "") === etag;
  });
}
