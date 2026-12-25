import { describe, expect, it } from "vitest";
import { EMPTY_RECORDS, type MililogRecords } from "@/lib/calendar/records";
import type { Leave } from "@/lib/domain/types";
import { activeKeyAfterRemove, deriveDraft, draftTabLabels, draftsToBatch, initialLeaveDrafts, type LeaveDraft } from "../LeaveBatchForm";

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

const today = "2026-06-15";

describe("LeaveBatchForm 초기 목록", () => {
  const a = leave({ startDate: "2026-06-01", endDate: "2026-06-03", days: 3, reason: "1차" });
  const outing = leave({ type: "outing", subType: "weekday", days: null, hours: 4, startDate: "2026-06-04", endDate: "2026-06-04" });
  const b = leave({ type: "reward", startDate: "2026-06-04", endDate: "2026-06-05", days: 2, grantId: "g1" });
  const records: MililogRecords = { ...EMPTY_RECORDS, leaves: [b, outing, a] };

  it("붙여쓴 출타를 열면 묶음 전체를 시작일 순으로 함께 열어요", () => {
    const drafts = initialLeaveDrafts(records, b, today);
    expect(drafts.map((d) => d.original?.id)).toEqual([a.id, b.id]);
    expect(drafts[1]).toMatchObject({ kind: "reward", grantId: "g1", start: "2026-06-04", end: "2026-06-05" });
  });

  it("외출은 붙여쓰기 대상이 아니라 자기 하나만 열어요", () => {
    expect(initialLeaveDrafts(records, outing, today).map((d) => d.original?.id)).toEqual([outing.id]);
  });

  it("새 출타는 고른 기본 종류로 한 건을 열어요", () => {
    const drafts = initialLeaveDrafts(records, null, today, "outing:regular");
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ original: null, kind: "outing:regular", start: today });
  });

  it("지운 출타는 빼고 나머지를 저장 입력으로 바꾸며, 종류·날짜가 그대로면 일수를 지켜요", () => {
    const drafts = initialLeaveDrafts(records, a, today);
    drafts[1] = { ...drafts[1], removed: true };
    drafts.push({ ...drafts[0], key: "new", original: null, kind: "outing:regular", start: "2026-06-06", end: "2026-06-06", reason: "", grantId: "" });
    const batch = draftsToBatch(drafts, today, undefined, (d) => d.grantId);
    expect(batch).toHaveLength(2);
    expect(batch[0]).toMatchObject({ id: a.id, input: { type: "annual", days: 3, startDate: "2026-06-01", endDate: "2026-06-03", reason: "1차" } });
    expect(batch[1].id).toBeUndefined();
    expect(batch[1].input).toMatchObject({ type: "outing", subType: "regular", days: null, endDate: "2026-06-06" });
    expect(batch[1].input.hours).toBeGreaterThan(0);
  });

  it("외박은 일수로 보여주고 박 수로 저장해요", () => {
    const d = { ...initialLeaveDrafts(records, null, today)[0], kind: "overnight" as const, start: "2026-06-20", end: "2026-06-21" };
    const x = deriveDraft(d, today);
    expect(x).toMatchObject({ type: "overnight", subType: "regular", shownDays: 2, autoDays: 1, valid: true });
  });
});

describe("LeaveBatchForm 휴가별 탭", () => {
  const base = initialLeaveDrafts(EMPTY_RECORDS, null, today)[0];
  const draft = (over: Partial<LeaveDraft>): LeaveDraft => ({ ...base, ...over });

  it("탭 라벨은 종류·일수를 보여주고 같은 종류는 번호로 구분해요", () => {
    const drafts = [
      draft({ key: "a", kind: "reward", start: "2026-06-01", end: "2026-06-02" }),
      draft({ key: "b", kind: "annual", start: "2026-06-03", end: "2026-06-05" }),
      draft({ key: "c", kind: "reward", start: "2026-06-06", end: "2026-06-06" }),
      draft({ key: "d", kind: "outing:regular", start: "2026-06-07", end: "2026-06-07" }),
    ];
    const labels = draftTabLabels(drafts, today);
    expect(labels.get("a")).toEqual({ title: "포상 1 · 2일", sub: "6/1–6/2" });
    expect(labels.get("b")).toEqual({ title: "연가 · 3일", sub: "6/3–6/5" });
    expect(labels.get("c")).toEqual({ title: "포상 2 · 1일", sub: "6/6" });
    expect(labels.get("d")?.sub).toBe("6/7");
    expect(labels.get("d")?.title).not.toContain("일");
  });

  it("탭을 지우면 오른쪽, 없으면 왼쪽 이웃으로 옮겨 가고 지운 기록 탭은 건너뛰어요", () => {
    const original = leave({});
    const drafts = [
      draft({ key: "a" }),
      draft({ key: "b", original, removed: true }),
      draft({ key: "c" }),
      draft({ key: "d" }),
    ];
    expect(activeKeyAfterRemove(drafts, "c")).toBe("d");
    expect(activeKeyAfterRemove(drafts, "d")).toBe("c");
    expect(activeKeyAfterRemove(drafts, "a")).toBe("c");
    expect(activeKeyAfterRemove(drafts, "x")).toBeNull();
  });

  it("마지막 남은 기존 기록 탭을 지우면 그 탭에 머물러 되돌리기를 보여줘요", () => {
    const drafts = [draft({ key: "only", original: leave({}) })];
    expect(activeKeyAfterRemove(drafts, "only")).toBe("only");
  });
});
