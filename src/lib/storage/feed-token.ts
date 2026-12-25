import { FEED_PATH, FEED_TOKEN_RE } from "@/lib/calendar/feed";
import { getSupabase, sessionUserId } from "@/lib/supabase/client";
import { recordsStore } from "./records-store";
import { settingsStore } from "./settings-store";

/**
 * .ics 구독 URL 토큰.
 *
 * - Supabase에 로그인돼 있으면 `service_profiles.ics_feed_token`을 써요(재발급 = 새 값으로 update).
 * - 아니면(로컬 모드) 이 기기 localStorage에 토큰을 두고, 앱이 서버 메모리에 일정 사본을 올려
 *   `/api/calendar/feed.ics?token=…`로 확인할 수 있게 해요(개발·시험용).
 */
export const FEED_TOKEN_STORAGE_KEY = "mililog:ics-feed-token:v1";

export type FeedTokenMode = "local" | "remote";

export interface FeedTokenInfo {
  token: string;
  mode: FeedTokenMode;
}

export function generateFeedToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

let memoryToken: string | null = null;

/** 로컬 모드 토큰 (없으면 만들어요). */
export function localFeedToken(): string {
  const s = storage();
  try {
    const saved = s?.getItem(FEED_TOKEN_STORAGE_KEY) ?? memoryToken;
    if (saved && FEED_TOKEN_RE.test(saved)) return saved;
  } catch {
    // 아래에서 새로 만들어요.
  }
  return setLocalFeedToken(generateFeedToken());
}

function setLocalFeedToken(token: string): string {
  memoryToken = token;
  try {
    storage()?.setItem(FEED_TOKEN_STORAGE_KEY, token);
  } catch {
    // 메모리 값으로 계속 써요.
  }
  return token;
}

/** 구독 주소를 만들 수 없을 때 (화면에 그대로 보여 줄 문구) */
export class FeedTokenError extends Error {}

/**
 * 구독 토큰. 로그인돼 있으면 서버 프로필의 토큰을 써요.
 * Supabase 모드에서는 서버 피드가 로컬 사본을 받지 않으므로, 로그인했는데 서버 토큰을 못 얻으면
 * 동작하지 않는 로컬 주소 대신 오류를 던져요.
 */
export async function getFeedToken(): Promise<FeedTokenInfo> {
  const supabase = getSupabase();
  const userId = await sessionUserId(supabase);
  if (supabase && userId) {
    const { data, error } = await supabase
      .from("service_profiles")
      .select("ics_feed_token")
      .eq("user_id", userId)
      .maybeSingle<{ ics_feed_token: string }>();
    if (error) throw new FeedTokenError("구독 주소를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 열어 주세요.");
    if (data?.ics_feed_token) return { token: data.ics_feed_token, mode: "remote" };
    throw new FeedTokenError("복무 설정(입대일)을 먼저 저장하면 구독 주소가 만들어져요.");
  }
  return { token: localFeedToken(), mode: "local" };
}

/** 토큰을 새로 만들어요. 예전 구독 URL은 더 이상 동작하지 않아요. */
export async function reissueFeedToken(): Promise<FeedTokenInfo> {
  const token = generateFeedToken();
  const supabase = getSupabase();
  const userId = await sessionUserId(supabase);
  if (supabase && userId) {
    // 행이 없으면 update는 오류 없이 0행을 바꿔요 → 돌려받은 행으로 실제로 바뀌었는지 확인해요.
    const { data, error } = await supabase
      .from("service_profiles")
      .update({ ics_feed_token: token })
      .eq("user_id", userId)
      .select("ics_feed_token");
    if (error || !data?.length) throw new FeedTokenError("구독 주소를 새로 만들지 못했어요. 잠시 뒤 다시 시도해 주세요.");
    return { token, mode: "remote" };
  }
  const previous = localFeedToken();
  setLocalFeedToken(token);
  // 로컬 서버 사본: 예전 토큰은 끊고 새 토큰으로 다시 올려요.
  await fetch(`${FEED_PATH}?token=${previous}`, { method: "DELETE" }).catch(() => undefined);
  await publishLocalFeed(token);
  return { token, mode: "local" };
}

/** 로컬 모드: 이 기기의 설정·기록 사본을 서버 메모리에 올려요. */
export async function publishLocalFeed(token: string = localFeedToken()): Promise<boolean> {
  try {
    const res = await fetch(`${FEED_PATH}?token=${token}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ settings: settingsStore.getSnapshot(), records: recordsStore.getSnapshot() }),
      keepalive: true,
    });
    return res.ok;
  } catch {
    return false;
  }
}
