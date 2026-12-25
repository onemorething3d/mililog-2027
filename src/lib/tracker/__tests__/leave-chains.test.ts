import { describe, expect, it } from "vitest";
import { buildAgenda } from "@/lib/calendar/agenda";
import { EMPTY_RECORDS, applyChanges, type MililogRecords } from "@/lib/calendar/records";
import type { Leave } from "@/lib/domain/types";
import {
  buildLeaveChains,
  leaveChainOf,
  mergeRecordChanges,
  nextChainStart,
  saveLeaveBatchChanges,
  saveLeaveChanges,
  summarizeGrantUsageForDrafts,
  type RowMeta,
} from "@/lib/tracker";

let n = 0;
const leave = (over: Partial<Leave>): Leave => ({
  id: `l-${++n}`,
  userId: "local",
  createdAt: "2026-06-01T00:00:00.000Z",
  updatedAt: "2026-06-01T00:00:00.000Z",
  type: "annual",
  status: "approved",
  direction: "used",
  days: 1,
  hours: null,
  startDate: "2026-06-10",
  endDate: "2026-06-10",
  meritConversionId: null,
  reason: null,
  memo: null,
  ...over,
});

let idSeq = 0;
const meta: RowMeta = { userId: "local", now: "2026-06-01T00:00:00.000Z", newId: () => `id-${++idSeq}` };

describe("buildLeaveChains", () => {
  it("복귀 다음 날(또는 같은 날) 이어 쓴 휴가·외박을 묶고 외출·취소는 빼요", () => {
    const a = leave({ startDate: "2026-06-01", endDate: "2026-06-03", days: 3 });
    const outing = leave({ type: "outing", subType: "weekday", days: null, hours: 4, startDate: "2026-06-04", endDate: "2026-06-04" });
    const b = leave({ type: "reward", startDate: "2026-06-04", endDate: "2026-06-05", days: 2 });
    const c = leave({ type: "overnight", subType: "regular", startDate: "2026-06-05", endDate: "2026-06-06", days: 1 });
    const cancelled = leave({ status: "cancelled", startDate: "2026-06-07", endDate: "2026-06-08" });
    const alone = leave({ startDate: "2026-06-20", endDate: "2026-06-21" });
    const chains = buildLeaveChains([a, outing, b, c, cancelled, alone]);
    expect(chains.get(a.id)?.items.map((x) => x.id)).toEqual([a.id, b.id, c.id]);
    expect(chains.has(outing.id)).toBe(false);
    expect(chains.has(cancelled.id)).toBe(false);
    expect(chains.has(alone.id)).toBe(false);
    expect(leaveChainOf([a, b, c, alone], alone)).toEqual([alone]);
    expect(leaveChainOf([a, b, c, alone], b).map((x) => x.id)).toEqual([a.id, b.id, c.id]);
  });

  it("외출만 이어진 경우는 묶지 않아요", () => {
    const o1 = leave({ type: "outing", subType: "regular", days: null, startDate: "2026-06-06", endDate: "2026-06-06" });
    const o2 = leave({ type: "outing", subType: "regular", days: null, startDate: "2026-06-07", endDate: "2026-06-07" });
    expect(buildLeaveChains([o1, o2]).size).toBe(0);
  });

  it("다음 출타는 복귀일 다음 날부터 시작해요", () => {
    expect(nextChainStart({ startDate: "2026-06-01", endDate: "2026-06-03" })).toBe("2026-06-04");
    expect(nextChainStart({ startDate: "2026-06-01", endDate: null })).toBe("2026-06-02");
  });
});

describe("saveLeaveBatchChanges", () => {
  it("여러 출타를 한 번에 추가·수정·삭제하고 캘린더 일정도 맞춰요", () => {
    const base = applyChanges(
      EMPTY_RECORDS,
      mergeRecordChanges(
        saveLeaveChanges(EMPTY_RECORDS, { type: "annual", direction: "used", status: "approved", days: 2, hours: null, startDate: "2026-06-01", endDate: "2026-06-02", reason: "A", memo: null }, meta),
      ),
    );
    const withB = applyChanges(
      base,
      saveLeaveChanges(base, { type: "reward", direction: "used", status: "approved", days: 2, hours: null, startDate: "2026-06-03", endDate: "2026-06-04", reason: "B", memo: null }, meta),
    );
    const [a, b] = withB.leaves;
    expect(withB.calendarEvents).toHaveLength(2);

    const changes = saveLeaveBatchChanges(
      withB,
      [
        { id: a.id, input: { type: "annual", direction: "used", status: "approved", days: 3, hours: null, startDate: "2026-06-01", endDate: "2026-06-03", reason: "A2", memo: null } },
        { input: { type: "annual", direction: "used", status: "approved", days: 2, hours: null, startDate: "2026-06-04", endDate: "2026-06-05", reason: "C", memo: null } },
      ],
      [b.id],
      meta,
    );
    const next: MililogRecords = applyChanges(withB, changes);
    expect(next.leaves.map((l) => l.reason).sort()).toEqual(["A2", "C"]);
    expect(next.calendarEvents).toHaveLength(2);
    expect(next.calendarEvents.every((e) => e.linkedTable === "leaves" && next.leaves.some((l) => l.id === e.linkedId))).toBe(true);
    // 저장 뒤에도 두 휴가가 붙여쓴 묶음으로 이어져요.
    expect(buildLeaveChains(next.leaves).size).toBe(2);
  });

  it("캘린더 일정에 붙여쓴 묶음 정보를 실어요 (외출 제외)", () => {
    let r: MililogRecords = EMPTY_RECORDS;
    for (const input of [
      { type: "annual" as const, startDate: "2026-06-01", endDate: "2026-06-02", days: 2, hours: null },
      { type: "outing" as const, subType: "weekday" as const, startDate: "2026-06-03", endDate: "2026-06-03", days: null, hours: 4 },
      { type: "reward" as const, startDate: "2026-06-03", endDate: "2026-06-04", days: 2, hours: null },
    ]) {
      r = applyChanges(r, saveLeaveChanges(r, { direction: "used", status: "approved", reason: null, memo: null, ...input }, meta));
    }
    const agenda = buildAgenda(null, r, "2026-06-01", "2026-06-05");
    const day3 = agenda.get("2026-06-03")!;
    const reward = day3.find((x) => x.allDay && x.spanFirst === "2026-06-03")!;
    const outing = day3.find((x) => !x.allDay)!;
    expect(reward).toMatchObject({ chainIndex: 1, chainSize: 2 });
    expect(reward.chainId).toBeTruthy();
    expect(outing.chainId).toBeUndefined();
    expect(agenda.get("2026-06-01")![0].chainId).toBe(reward.chainId);
  });
});

describe("summarizeGrantUsageForDrafts", () => {
  it("고치는 출타의 기존 사용분은 빼고 같은 팝업의 다른 출타 사용분은 더해요", () => {
    const grant = leave({ id: "g1", type: "reward", direction: "granted", days: 4, startDate: "2026-05-01", endDate: "2026-05-01" });
    const used = leave({ id: "u1", type: "reward", grantId: "g1", days: 2, startDate: "2026-06-01", endDate: "2026-06-02" });
    const list = summarizeGrantUsageForDrafts([grant, used], "reward", ["u1"], [{ grantId: "g1", days: 3 }]);
    expect(list[0]).toMatchObject({ used: 3, remaining: 1 });
    const none = summarizeGrantUsageForDrafts([grant, used], "reward", [], []);
    expect(none[0]).toMatchObject({ used: 2, remaining: 2 });
  });
});
