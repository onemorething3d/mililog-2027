import { describe, expect, it } from "vitest";
import { applyChanges, EMPTY_RECORDS, type MililogRecords } from "@/lib/calendar/records";
import type { Leave } from "@/lib/domain/types";
import { recordToRow, rowToRecord } from "@/lib/storage/record-rows";
import {
  buildLeaveChains,
  computePlanOverflow,
  countLeavesByKind,
  deleteMonthPlanChanges,
  formatGrantOptionLabel,
  groupMonthPlans,
  isMonthPlan,
  nextLeave,
  saveMonthPlanChanges,
  summarizeGrantUsage,
  summarizeLeaves,
  upcomingPlanMonths,
} from "..";

let n = 0;
const meta = { userId: "local", now: "2026-12-01T00:00:00.000Z", newId: () => `mp-${++n}` };
const leave = (over: Partial<Leave>): Leave => ({
  id: `l-${++n}`,
  userId: "local",
  createdAt: meta.now,
  updatedAt: meta.now,
  type: "annual",
  status: "approved",
  direction: "used",
  days: 1,
  hours: null,
  startDate: "2026-12-10",
  endDate: "2026-12-10",
  meritConversionId: null,
  reason: null,
  memo: null,
  ...over,
});

function withPlans(base: Leave[], plans: Parameters<typeof saveMonthPlanChanges>[1][]): MililogRecords {
  let records: MililogRecords = { ...EMPTY_RECORDS, leaves: base };
  for (const p of plans) records = applyChanges(records, saveMonthPlanChanges(records, p, meta));
  return records;
}

describe("월별 휴가 계획", () => {
  it("날짜 없이 leaves 행(used·planned·board_month)으로 저장하고 캘린더 일정은 만들지 않아요", () => {
    const changes = saveMonthPlanChanges(EMPTY_RECORDS, { month: "2027-01", kind: "annual", days: 3, memo: " 설 연휴 " }, meta);
    expect(changes.upsert.calendarEvents).toHaveLength(0);
    const [l] = changes.upsert.leaves;
    expect(l).toMatchObject({
      type: "annual",
      direction: "used",
      status: "planned",
      startDate: null,
      endDate: null,
      boardMonth: "2027-01",
      days: 3,
      memo: "설 연휴",
    });
    expect(isMonthPlan(l)).toBe(true);
    // DB 행으로 바꿔도 기존 컬럼만 써요 (grant는 memo 태그)
    const row = recordToRow("leaves", l);
    expect(Object.keys(row)).not.toContain("grant_id");
    expect(row.board_month).toBe("2027-01");
    expect(isMonthPlan(rowToRecord<Leave>("leaves", row))).toBe(true);
  });

  it("잘못된 달은 거부해요", () => {
    expect(() => saveMonthPlanChanges(EMPTY_RECORDS, { month: "2027-13", kind: "annual", days: 1 }, meta)).toThrow();
  });

  it("외박 계획은 일수를 박 수로 저장하고 다시 일수로 보여줘요", () => {
    const records = withPlans([], [{ month: "2026-12", kind: "overnight", days: 2 }]);
    expect(records.leaves[0]).toMatchObject({ type: "overnight", subType: "regular", days: 1 });
    const [g] = groupMonthPlans(records, "2026-12-11");
    expect(g.items[0].days).toBe(2);
    expect(g.items[0].title).toBe("외박");
  });

  it("수정·삭제가 같은 행을 고쳐요", () => {
    const records = withPlans([], [{ month: "2026-12", kind: "annual", days: 2 }]);
    const id = records.leaves[0].id;
    const edited = applyChanges(records, saveMonthPlanChanges(records, { month: "2027-02", kind: "reward", days: 1 }, meta, id));
    expect(edited.leaves).toHaveLength(1);
    expect(edited.leaves[0]).toMatchObject({ id, type: "reward", boardMonth: "2027-02", days: 1 });
    const removed = applyChanges(edited, deleteMonthPlanChanges(edited, id));
    expect(removed.leaves).toHaveLength(0);
  });

  it("잔여·실제 사용 집계에는 넣지 않고 사용 계획으로만 세요 (지난 달 계획 제외)", () => {
    const records = withPlans(
      [leave({ type: "annual", days: 2, startDate: "2026-12-03", endDate: "2026-12-04", status: "used" })],
      [
        { month: "2026-12", kind: "annual", days: 3 },
        { month: "2027-01", kind: "consolation", days: 4 },
        { month: "2027-01", kind: "overnight", days: 2 },
        { month: "2026-11", kind: "annual", days: 5 },
      ],
    );
    const s = summarizeLeaves(records.leaves, { annualLeaveDays: 24, recruitConsolationDays: 4, today: "2026-12-11" });
    const annual = s.balances.find((b) => b.type === "annual")!;
    expect(annual).toMatchObject({ used: 2, remaining: 22, plannedUse: 3 });
    expect(s.balances.find((b) => b.type === "consolation")).toMatchObject({ used: 0, remaining: 4, plannedUse: 4 });
    expect(s.overnight).toEqual({ count: 0, days: 0 });
    expect(s.plannedOvernightDays).toBe(2);
    expect(s.plannedUseTotal).toBe(9);
    expect(s.totalLeaveDays.vacationDays).toBe(2);
    // today 없이 부르면 모든 계획을 세요
    expect(summarizeLeaves(records.leaves, { annualLeaveDays: 24 }).balances.find((b) => b.type === "annual")!.plannedUse).toBe(8);
  });

  it("출타 목록·연속 출타·다음 휴가에는 나오지 않아요", () => {
    const records = withPlans([], [{ month: "2026-12", kind: "annual", days: 3 }]);
    expect(nextLeave(records.leaves, "2026-12-11")).toBeNull();
    expect(buildLeaveChains(records.leaves).size).toBe(0);
    // 목록 화면은 isActualUsedLeave로 걸러서 countLeavesByKind에 넘겨요
    expect(countLeavesByKind(records.leaves.filter((l) => !isMonthPlan(l)))).toEqual([]);
  });

  it("부여 항목을 고르면 잔여는 그대로 두고 사용 계획으로 보여줘요", () => {
    const grant = leave({ id: "g-1", type: "reward", direction: "granted", days: 3, startDate: "2026-11-01", endDate: "2026-11-01", reason: "사격 특급" });
    const records = withPlans(
      [grant, leave({ type: "reward", days: 1, grantId: "g-1", startDate: "2026-11-20", endDate: "2026-11-20", status: "used" })],
      [{ month: "2027-01", kind: "reward", days: 2, grantId: "g-1" }],
    );
    const [u] = summarizeGrantUsage(records.leaves, { type: "reward" });
    expect(u).toMatchObject({ granted: 3, used: 1, remaining: 2, plannedUse: 2 });
    expect(formatGrantOptionLabel(u)).toBe("사격 특급 — 잔여 2/3일 · 사용 계획 2일");
    const [g] = groupMonthPlans(records, "2026-12-11");
    expect(g.items[0].title).toBe("포상휴가 (사격 특급)");
  });

  it("달별로 묶어 계획 합과 그 달 실제 출타 일수를 보여줘요", () => {
    const records = withPlans(
      [
        leave({ type: "annual", days: 2, startDate: "2026-12-03", endDate: "2026-12-04" }),
        leave({ type: "outing", subType: "weekday", days: null, hours: 3.5, startDate: "2026-12-08", endDate: "2026-12-08" }),
        leave({ type: "annual", days: 1, startDate: "2026-12-20", endDate: "2026-12-20", status: "cancelled" }),
      ],
      [
        { month: "2027-01", kind: "reward", days: 1 },
        { month: "2026-12", kind: "consolation", days: 2 },
        { month: "2026-12", kind: "annual", days: 1.5 },
        { month: "2026-10", kind: "annual", days: 1 },
      ],
    );
    const groups = groupMonthPlans(records, "2026-12-11");
    expect(groups.map((g) => [g.month, g.plannedDays, g.actualDays, g.past])).toEqual([
      ["2026-10", 1, 0, true],
      ["2026-12", 3.5, 2, false],
      ["2027-01", 1, 0, false],
    ]);
    expect(groups[1].items.map((i) => i.kind)).toEqual(["annual", "consolation"]);
  });

  it("날짜 있는 예전 planned 사용 기록은 계획으로 보지 않아요", () => {
    expect(isMonthPlan(leave({ status: "planned" }))).toBe(false);
    expect(isMonthPlan(leave({ status: "planned", startDate: null, endDate: null }))).toBe(false);
    expect(isMonthPlan(leave({ status: "planned", direction: "granted", startDate: null, boardMonth: "2026-12" }))).toBe(false);
  });

  it("계획 달 선택지는 이번 달부터 이어져요 (연도 넘김)", () => {
    expect(upcomingPlanMonths("2026-11-30", 3)).toEqual(["2026-11", "2026-12", "2027-01"]);
  });
});

describe("계획 초과", () => {
  it("종류별 잔여보다 계획이 많으면 넘친 일수와 처음 넘친 계획을 알려 줘요", () => {
    const records = withPlans(
      [],
      [
        { month: "2026-12", kind: "annual", days: 10 },
        { month: "2027-01", kind: "annual", days: 10 },
        { month: "2027-02", kind: "annual", days: 8 },
        { month: "2027-02", kind: "overnight", days: 4 },
      ],
    );
    const s = summarizeLeaves(records.leaves, { annualLeaveDays: 24, recruitConsolationDays: 4, today: "2026-12-11" });
    const groups = groupMonthPlans(records, "2026-12-11");
    const o = computePlanOverflow(groups, s.balances);
    expect(o.lines).toEqual([{ type: "annual", available: 24, planned: 28, over: 4 }]);
    expect(o.totalOver).toBe(4);
    expect(o.byMonth.get("2027-02")).toBe(4);
    expect(o.byMonth.has("2027-01")).toBe(false);
    const feb = groups.find((g) => g.month === "2027-02")!.items.find((i) => i.kind === "annual")!;
    expect(o.byLeaveId.get(feb.leave.id)).toBe(4);
  });

  it("잔여 안이면 초과가 없어요", () => {
    const records = withPlans([], [{ month: "2027-01", kind: "annual", days: 3 }]);
    const s = summarizeLeaves(records.leaves, { annualLeaveDays: 24, today: "2026-12-11" });
    const o = computePlanOverflow(groupMonthPlans(records, "2026-12-11"), s.balances);
    expect(o.totalOver).toBe(0);
    expect(o.byLeaveId.size).toBe(0);
  });
});
