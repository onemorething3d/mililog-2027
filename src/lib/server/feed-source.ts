/**
 * 구독 피드 데이터 출처 (서버 전용).
 *
 * - Supabase 모드: `NEXT_PUBLIC_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`가 있으면
 *   `service_profiles.ics_feed_token`으로 사용자를 찾고 그 사용자의 기록을 읽어요(서비스 키는 서버에만).
 * - 로컬 모드: 위 값이 없으면 앱이 `PUT /api/calendar/feed.ics?token=…`로 올린 사본을
 *   서버 메모리에 두고 돌려줘요. 서버를 다시 켜면 사라지고, 앱을 열면 다시 올라와요(개발·시험용).
 */
import { createClient } from "@supabase/supabase-js";
import { EMPTY_RECORDS, type MililogRecords, type RecordTable } from "@/lib/calendar/records";
import type { ServiceSettings } from "@/lib/military";
import { RECORD_DB_TABLES, rowsToRecords } from "@/lib/storage/record-rows";
import { selectAllRows } from "@/lib/storage/select-all";
import { parseStoredRecords } from "@/lib/storage/records-store";
import { parseStoredSettings, profileRowToSettings, type ServiceProfileRow } from "@/lib/storage/serialize";

export interface FeedData {
  settings: ServiceSettings | null;
  records: MililogRecords;
}

export type FeedMode = "supabase" | "local";

export function feedMode(): FeedMode {
  return process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY ? "supabase" : "local";
}

// 로컬 모드 -------------------------------------------------------------------

interface LocalEntry extends FeedData {
  updatedAt: number;
}

const MAX_LOCAL_FEEDS = 100;

/** 개발 서버 HMR에도 유지되도록 globalThis에 둬요. */
function localFeeds(): Map<string, LocalEntry> {
  const g = globalThis as typeof globalThis & { __mililogLocalFeeds?: Map<string, LocalEntry> };
  g.__mililogLocalFeeds ??= new Map();
  return g.__mililogLocalFeeds;
}

/** 앱이 올린 JSON을 검증해 저장해요. */
export function putLocalFeed(token: string, body: unknown): FeedData {
  const b = (body && typeof body === "object" ? body : {}) as { settings?: unknown; records?: unknown };
  const data: FeedData = {
    settings: parseStoredSettings(b.settings),
    records: parseStoredRecords(b.records),
  };
  const feeds = localFeeds();
  feeds.delete(token);
  feeds.set(token, { ...data, updatedAt: Date.now() });
  // 오래된 것부터 정리
  while (feeds.size > MAX_LOCAL_FEEDS) feeds.delete(feeds.keys().next().value!);
  return data;
}

export function deleteLocalFeed(token: string): boolean {
  return localFeeds().delete(token);
}

// 공통 ----------------------------------------------------------------------

/** 토큰 → 피드 데이터. 없는 토큰이면 null. */
export async function loadFeedData(token: string): Promise<FeedData | null> {
  if (feedMode() === "local") {
    const entry = localFeeds().get(token);
    return entry ? { settings: entry.settings, records: entry.records } : null;
  }

  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: profile, error } = await supabase
    .from("service_profiles")
    .select("user_id, enlistment_date, service_months, rank_months, early_promotion, custom_promotion_dates")
    .eq("ics_feed_token", token)
    .maybeSingle<ServiceProfileRow>();
  if (error) throw new Error(`service_profiles 조회 실패: ${error.message}`);
  if (!profile) return null;

  const tables = Object.keys(EMPTY_RECORDS) as RecordTable[];
  const results = await Promise.all(
    tables.map((t) => selectAllRows(supabase, RECORD_DB_TABLES[t], profile.user_id)),
  );
  const failed = results.find((r) => r.error);
  if (failed?.error) throw new Error(`기록 조회 실패: ${failed.error.message}`);
  const rows = Object.fromEntries(tables.map((t, i) => [t, results[i].data])) as Record<
    RecordTable,
    Record<string, unknown>[]
  >;
  return { settings: profileRowToSettings(profile), records: rowsToRecords(rows) };
}
