import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { chunk, selectAllRows } from "../select-all";

/** range(from, to)만 흉내 내는 가짜 Supabase */
function fakeSupabase(total: number) {
  const calls: [number, number][] = [];
  const rows = Array.from({ length: total }, (_, i) => ({ id: String(i).padStart(5, "0") }));
  const builder = {
    select: () => builder,
    eq: () => builder,
    order: () => builder,
    range: (from: number, to: number) => {
      calls.push([from, to]);
      return Promise.resolve({ data: rows.slice(from, to + 1), error: null });
    },
  };
  return { client: { from: () => builder } as unknown as SupabaseClient, calls };
}

describe("selectAllRows (1000행 제한 넘어 끝까지 읽기)", () => {
  it("2500행을 3쪽으로 다 읽어요", async () => {
    const { client, calls } = fakeSupabase(2500);
    const res = await selectAllRows(client, "calendar_events", "u", 1000);
    expect(res.data).toHaveLength(2500);
    expect(calls).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
  });

  it("딱 맞아떨어지면 빈 쪽을 한 번 더 보고 끝나요", async () => {
    const { client, calls } = fakeSupabase(2000);
    expect((await selectAllRows(client, "t", "u", 1000)).data).toHaveLength(2000);
    expect(calls).toHaveLength(3);
  });

  it("chunk", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});
