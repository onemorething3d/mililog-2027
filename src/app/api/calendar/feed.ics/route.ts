import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import { buildIcs, collectFeedEvents } from "@/lib/calendar/ics-build";
import { deleteLocalFeed, feedMode, loadFeedData, putLocalFeed } from "@/lib/server/feed-source";
import { FEED_TOKEN_RE, matchesEtag } from "@/lib/calendar/feed";

/**
 * 밀리로그 .ics 구독 피드.
 *
 * - `GET /api/calendar/feed.ics?token=<ics_feed_token>` → text/calendar
 * - `PUT` (로컬 모드 전용): 앱이 이 기기의 설정·기록 사본을 올려요. body `{ settings, records }`
 * - `DELETE` (로컬 모드 전용): 토큰 재발급 때 예전 사본을 지워요.
 */
const MAX_BODY_BYTES = 2_000_000;

function tokenOf(request: NextRequest): string | null {
  const token = request.nextUrl.searchParams.get("token")?.trim().toLowerCase() ?? "";
  return FEED_TOKEN_RE.test(token) ? token : null;
}

const text = (body: string, status: number) =>
  new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

export async function GET(request: NextRequest) {
  const token = tokenOf(request);
  if (!token) return text("구독 토큰이 없거나 형식이 잘못됐어요.", 400);

  let data;
  try {
    data = await loadFeedData(token);
  } catch (e) {
    console.error("[feed.ics]", e);
    return text("일정을 불러오지 못했어요.", 500);
  }
  if (!data) {
    return text(
      feedMode() === "local"
        ? "이 토큰의 일정이 없어요. 밀리로그 앱을 한 번 열면 이 기기 일정이 올라가요(로컬 모드)."
        : "구독 토큰이 맞지 않아요. 설정에서 새 구독 주소를 확인해 주세요.",
      404,
    );
  }

  const events = collectFeedEvents(data);
  // 캘린더 앱은 몇 시간마다 다시 받아요. 일정이 그대로면 304로 본문 없이 돌려줘요.
  // (본문의 DTSTAMP는 매번 바뀌므로 일정 목록으로 ETag를 만들어요)
  const etag = `"${createHash("sha256").update(JSON.stringify(events)).digest("base64url").slice(0, 27)}"`;
  const headers = {
    etag,
    "cache-control": "private, no-cache",
    "x-robots-tag": "noindex",
  };
  if (matchesEtag(request.headers.get("if-none-match"), etag)) return new Response(null, { status: 304, headers });
  return new Response(buildIcs(events, { calendarName: "밀리로그" }), {
    headers: {
      ...headers,
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": 'inline; filename="mililog.ics"',
    },
  });
}

export async function PUT(request: NextRequest) {
  if (feedMode() !== "local") return text("Supabase 모드에서는 서버 데이터로 피드를 만들어요.", 403);
  const token = tokenOf(request);
  if (!token) return text("구독 토큰이 없거나 형식이 잘못됐어요.", 400);
  if (Number(request.headers.get("content-length") ?? "0") > MAX_BODY_BYTES) return text("데이터가 너무 커요.", 413);
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return text("데이터가 너무 커요.", 413);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return text("JSON이 아니에요.", 400);
  }
  const data = putLocalFeed(token, body);
  return Response.json({ ok: true, events: collectFeedEvents(data).length });
}

export async function DELETE(request: NextRequest) {
  if (feedMode() !== "local") return text("Supabase 모드에서는 토큰을 재발급해 주세요.", 403);
  const token = tokenOf(request);
  if (!token) return text("구독 토큰이 없거나 형식이 잘못됐어요.", 400);
  return Response.json({ ok: deleteLocalFeed(token) });
}
