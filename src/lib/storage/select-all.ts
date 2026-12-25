import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Supabase(PostgREST)는 한 번에 최대 1000행(프로젝트 기본 max-rows)만 돌려줘요.
 * TimeTree 가져오기처럼 일정이 많으면 뒤쪽 행이 잘리고, 동기화가 그 행을 "다른 기기에서 지운 것"으로 보고
 * 이 기기에서도 지워 버려요. 그래서 기록은 항상 쪽(page) 단위로 끝까지 읽어요.
 */
export const SELECT_PAGE_SIZE = 1000;

export async function selectAllRows(
  supabase: SupabaseClient,
  table: string,
  userId: string,
  pageSize: number = SELECT_PAGE_SIZE,
): Promise<{ data: Record<string, unknown>[]; error: { message: string } | null }> {
  const all: Record<string, unknown>[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .eq("user_id", userId)
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) return { data: [], error };
    const rows = (data ?? []) as Record<string, unknown>[];
    all.push(...rows);
    if (rows.length < pageSize) return { data: all, error: null };
  }
}

/** 긴 목록을 n개씩 나눠요 (upsert 본문 크기·delete URL 길이 제한 대비). */
export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
