import { describe, expect, it } from "vitest";
import type { MeritPoint } from "@/lib/domain/types";
import { EMPTY_RECORDS, applyChanges } from "@/lib/calendar/records";
import { allocateMeritConversions, expiringSoonMerits, meritBalance, planMeritConversion, summarizeMerits } from "..";

const mp = (over: Partial<MeritPoint>): MeritPoint => ({
  id: "m",
  userId: "local",
  createdAt: "2026-06-01T00:00:00.000Z",
  updatedAt: "2026-06-01T00:00:00.000Z",
  kind: "earn",
  points: 5,
  occurredOn: "2026-06-20",
  reason: null,
  convertedLeaveDays: null,
  memo: null,
  ...over,
});

describe("만료 예정 상점 목록", () => {
  it("30일 안에 만료되는 확정 상점만 만료 순으로, 합은 요약과 같아요", () => {
    const points = [
      mp({ id: "a", occurredOn: "2026-06-20", points: 5, reason: "사격 특급" }),
      mp({ id: "b", occurredOn: "2026-06-05", points: 10 }),
      mp({ id: "c", occurredOn: "2026-05-01", points: 3 }), // 이미 만료
      mp({ id: "d", occurredOn: "2026-10-01", points: 7 }), // 아직 멀어요
      mp({ id: "e", occurredOn: "2026-06-10", points: 4, planned: true }),
      mp({ id: "f", kind: "deduct", points: -2, occurredOn: "2026-06-10" }),
    ];
    const today = "2026-12-01";
    const list = expiringSoonMerits(points, today);
    expect(list.map((x) => x.point.id)).toEqual(["b", "a"]);
    expect(list.reduce((s, x) => s + x.points, 0)).toBe(summarizeMerits(points, today).expiringSoon);
    expect(list[0].daysLeft).toBeGreaterThanOrEqual(0);
  });
});

describe("상점 전환은 오래된 상점부터 (FIFO)", () => {
  const points = [
    mp({ id: "new", occurredOn: "2026-08-01", points: 10, createdAt: "2026-08-01T00:00:00.000Z" }),
    mp({ id: "old", occurredOn: "2026-06-05", points: 10, createdAt: "2026-06-05T00:00:00.000Z" }),
    mp({ id: "mid", occurredOn: "2026-06-20", points: 5, createdAt: "2026-06-20T00:00:00.000Z" }),
    mp({ id: "cv", kind: "convert", points: -10, occurredOn: "2026-09-01", convertedLeaveDays: 1 }),
  ];

  it("전환은 가장 오래된 상점부터 깎아요", () => {
    const { remaining, unallocatedConverted } = allocateMeritConversions(points);
    expect(remaining.get("old")).toBe(0);
    expect(remaining.get("mid")).toBe(5);
    expect(remaining.get("new")).toBe(10);
    expect(unallocatedConverted).toBe(0);
  });

  it("여러 상점에 걸치면 오래된 순서로 나눠 깎아요", () => {
    const more = [...points, mp({ id: "cv2", kind: "convert", points: -10, occurredOn: "2026-09-02", convertedLeaveDays: 1 })];
    const { remaining } = allocateMeritConversions(more);
    expect(remaining.get("mid")).toBe(0);
    expect(remaining.get("new")).toBe(5);
  });

  it("전환에 쓴 상점은 만료 예정·유효 상점에 안 들어가요", () => {
    const today = "2026-11-20"; // old(12-05 만료)·mid(12-20 만료)가 30일 안
    const list = expiringSoonMerits(points, today);
    expect(list.map((x) => x.point.id)).toEqual(["mid"]);
    expect(list[0].points).toBe(5);
    const s = summarizeMerits(points, today);
    expect(s.expiringSoon).toBe(5);
    expect(s.earned).toBe(15);
    expect(s.balance).toBe(15);
    expect(s.converted).toBe(10);
    expect(meritBalance(points, today)).toBe(15);
  });

  it("전환에 쓴 상점이 나중에 만료돼도 잔액이 또 줄지 않아요", () => {
    const today = "2026-12-10"; // old 만료(이미 전환에 다 씀)
    const s = summarizeMerits(points, today);
    expect(s.balance).toBe(15);
    expect(s.expiredEarned).toBe(0);
    expect(s.totalEarned).toBe(25);
  });

  it("전환에 쓰지 못하고 남은 점수만 만료로 세요", () => {
    const s = summarizeMerits(points, "2026-12-25"); // old·mid 만료, mid 5점 남은 채로 만료
    expect(s.expiredEarned).toBe(5);
    expect(s.balance).toBe(10);
  });
});

describe("포상휴가 5일 전환 (회귀: 상점이 5점으로 보이던 문제)", () => {
  let n = 0;
  const meta = { userId: "local", now: "2026-09-01T00:00:00.000Z", newId: () => `cv-${++n}` };
  const earns = [
    mp({ id: "e1", occurredOn: "2026-07-01", points: 20 }),
    mp({ id: "e2", occurredOn: "2026-07-15", points: 20 }),
    mp({ id: "e3", occurredOn: "2026-08-01", points: 15 }),
  ];

  it("5일 전환은 상점 50점을 쓰고, 상점(받은 점수)은 55점 그대로, 가용은 5점이에요", () => {
    const records = { ...EMPTY_RECORDS, meritPoints: earns };
    const res = planMeritConversion(records, { days: 5, date: "2026-09-01" }, meta);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.merit.points).toBe(-50);
    expect(res.merit.convertedLeaveDays).toBe(5);
    expect(res.leave.days).toBe(5);

    const after = applyChanges(records, res.changes);
    const s = summarizeMerits(after.meritPoints, "2026-09-01");
    expect(s.totalEarned).toBe(55); // 화면 '상점'은 받은 점수 그대로
    expect(s.converted).toBe(50); // 전환에 쓴 점수 = 5일 × 10점
    expect(s.convertedDays).toBe(5);
    expect(s.balance).toBe(5); // 가용 = 55 − 50
    expect(s.earned).toBe(5); // 전환에 안 쓴 유효 상점
    expect(s.totalEarned - s.deducted - s.converted - s.expiredEarned).toBe(s.balance);
    expect(meritBalance(after.meritPoints, "2026-09-01")).toBe(5);
  });
});
