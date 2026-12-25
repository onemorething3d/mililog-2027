import { describe, expect, it } from "vitest";
import { applyChanges, deleteEventChanges, EMPTY_RECORDS, type MililogRecords } from "@/lib/calendar/records";
import { classCategory } from "@/lib/calendar/classify";
import type { CalendarEvent, Leave, MeritPoint } from "@/lib/domain/types";
import { isPlansMigrationError, needsPlansMigration } from "@/lib/storage/remote-records";
import {
  addMeritChanges,
  confirmLeaveGrantChanges,
  confirmMeritChanges,
  countLeavesByKind,
  deleteMeritChanges,
  leaveStage,
  nextLeave,
  outingDefaultWindow,
  planMeritConversion,
  saveLeaveChanges,
  storedLeaveStatus,
  summarizeLeaves,
  summarizeMerits,
  updateMeritChanges,
} from "..";

let n = 0;
const meta = { userId: "local", now: "2026-12-01T00:00:00.000Z", newId: () => `p-${++n}` };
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
const merit = (over: Partial<MeritPoint>): MeritPoint => ({
  id: `m-${++n}`,
  userId: "local",
  createdAt: meta.now,
  updatedAt: meta.now,
  kind: "earn",
  points: 10,
  occurredOn: "2026-12-01",
  reason: null,
  convertedLeaveDays: null,
  memo: null,
  ...over,
});
const withRecords = (over: Partial<MililogRecords>): MililogRecords => ({ ...EMPTY_RECORDS, ...over });

describe("출타 진행 단계 (승인·사용 대신 날짜로)", () => {
  it("날짜로 예정 → 출타 중 → 다녀옴, 취소는 그대로", () => {
    const l = leave({ startDate: "2026-12-10", endDate: "2026-12-12" });
    expect(leaveStage(l, "2026-12-09")).toBe("upcoming");
    expect(leaveStage(l, "2026-12-11")).toBe("ongoing");
    expect(leaveStage(l, "2026-12-13")).toBe("done");
    expect(leaveStage({ ...l, status: "cancelled" }, "2026-12-13")).toBe("cancelled");
  });

  it("예전 상태값(planned·used)도 날짜 기준으로 읽어요", () => {
    expect(leaveStage(leave({ status: "planned", startDate: "2026-11-01", endDate: "2026-11-02" }), "2026-12-01")).toBe("done");
    expect(leaveStage(leave({ status: "used", startDate: "2027-01-01", endDate: "2027-01-02" }), "2026-12-01")).toBe("upcoming");
  });

  it("출타 시작·복귀 시각(평일 월~목 17:30~21:00, 금 16:00~21:00, 주말·휴가 07:30~21:00)으로 출타 중을 판정해요", () => {
    // 2026-12-10(목), 2026-12-11(금), 2026-12-12(토)
    expect(outingDefaultWindow("weekday", "2026-12-10")).toEqual({ startTime: "17:30", endTime: "21:00", hours: 3.5 });
    expect(outingDefaultWindow("weekday", "2026-12-11")).toEqual({ startTime: "16:00", endTime: "21:00", hours: 5 });
    expect(outingDefaultWindow("regular", "2026-12-12")).toEqual({ startTime: "07:30", endTime: "21:00", hours: 13.5 });

    const vac = leave({ type: "annual", startDate: "2026-12-10", endDate: "2026-12-12" });
    expect(leaveStage(vac, "2026-12-10", "07:29")).toBe("upcoming");
    expect(leaveStage(vac, "2026-12-10", "07:30")).toBe("ongoing");
    expect(leaveStage(vac, "2026-12-12", "20:59")).toBe("ongoing");
    expect(leaveStage(vac, "2026-12-12", "21:00")).toBe("done");
    expect(nextLeave([vac], "2026-12-10", "07:29")?.ongoing).toBe(false);
    expect(nextLeave([vac], "2026-12-10", "07:30")?.ongoing).toBe(true);
    expect(nextLeave([vac], "2026-12-12", "21:00")).toBeNull();

    const friOut = leave({ type: "outing", subType: "weekday", startDate: "2026-12-11", endDate: "2026-12-11", hours: 5, days: null });
    expect(leaveStage(friOut, "2026-12-11", "15:59")).toBe("upcoming");
    expect(leaveStage(friOut, "2026-12-11", "16:00")).toBe("ongoing");
    expect(leaveStage(friOut, "2026-12-11", "21:00")).toBe("done");
  });

  it("저장 상태는 복귀일이 지났으면 used, 아니면 approved", () => {
    expect(storedLeaveStatus(false, "2026-12-01", "2026-12-05")).toBe("used");
    expect(storedLeaveStatus(false, "2026-12-05", "2026-12-05")).toBe("approved");
    expect(storedLeaveStatus(true, "2026-12-01", "2026-12-05")).toBe("cancelled");
  });

  it("현황의 예정 일수는 날짜로 세요 (저장 상태가 used여도 아직 안 갔으면 예정)", () => {
    const s = summarizeLeaves([leave({ status: "used", days: 3, startDate: "2027-01-01", endDate: "2027-01-03" })], {
      annualLeaveDays: 24,
      today: "2026-12-01",
    });
    expect(s.balances.find((b) => b.type === "annual")).toMatchObject({ used: 3, upcoming: 3, remaining: 21 });
  });
});

describe("계획(예정) 휴가 부여", () => {
  const records = withRecords({
    leaves: [
      leave({ id: "g1", type: "reward", direction: "granted", status: "planned", days: 3, startDate: "2027-01-05", endDate: "2027-01-05" }),
      leave({ id: "g2", type: "consolation", direction: "granted", status: "approved", days: 6 }),
      leave({ id: "u1", type: "petition", days: 2 }),
    ],
  });

  it("계획은 잔여에 안 넣고 예상 잔여에만 더해요", () => {
    const s = summarizeLeaves(records.leaves, { annualLeaveDays: 24, recruitConsolationDays: 4, today: "2026-12-01" });
    const reward = s.balances.find((b) => b.type === "reward")!;
    expect(reward).toMatchObject({ granted: 0, planned: 3, remaining: 0, expectedRemaining: 3 });
    expect(s.balances.find((b) => b.type === "consolation")).toMatchObject({ granted: 10, remaining: 10 });
    expect(s.balances.find((b) => b.type === "petition")).toMatchObject({ used: 2, remaining: -2 });
    expect(s.plannedGrantedTotal).toBe(3);
    expect(s.expectedTotalRemaining).toBe(s.totalRemaining + 3);
    expect(s.rewardGrantedTotal).toBe(0);
    // 만료 알림은 확정된 포상휴가만
    expect(s.notices).toHaveLength(0);
  });

  it("확정하면 미래 날짜는 오늘로 당기고 유효기간을 새로 세요", () => {
    const c = confirmLeaveGrantChanges(records, "g1", meta, "2026-12-01");
    const g = c.upsert.leaves[0];
    expect(g).toMatchObject({ status: "approved", startDate: "2026-12-01", expiresOn: "2027-06-01" });
    const s = summarizeLeaves(applyChanges(records, c).leaves, { annualLeaveDays: 24, today: "2026-12-01" });
    expect(s.balances.find((b) => b.type === "reward")).toMatchObject({ granted: 3, planned: 0 });
  });

  it("상점 전환 한도에 계획 포상휴가는 안 세요", () => {
    const r = withRecords({
      leaves: [leave({ type: "reward", direction: "granted", status: "planned", days: 18 })],
      meritPoints: [merit({ points: 20 })],
    });
    expect(planMeritConversion(r, { days: 2, date: "2026-12-05" }, meta).ok).toBe(true);
  });

  it("휴가·외출 대분류 → 세부 종류별 건수·합계 (외출은 시간, 취소는 합계에서 빼요)", () => {
    const groups = countLeavesByKind([
      leave({ type: "annual", days: 2 }),
      leave({ type: "annual", days: 3, status: "cancelled" }),
      leave({ type: "overnight", subType: "regular", days: 1 }),
      leave({ type: "outing", subType: null, days: null, hours: 4 }),
      leave({ type: "outing", subType: "reward", days: null, hours: 6 }),
    ]);
    expect(groups).toEqual([
      {
        category: "vacation",
        count: 3,
        kinds: [
          { kind: "annual", category: "vacation", count: 2, amount: 2 },
          { kind: "overnight", category: "vacation", count: 1, amount: 2 }, // 외박 1박 2일 = 2일
        ],
      },
      {
        category: "outing",
        count: 2,
        kinds: [
          { kind: "outing:regular", category: "outing", count: 1, amount: 4 },
          { kind: "outing:reward", category: "outing", count: 1, amount: 6 },
        ],
      },
    ]);
  });
});

describe("계획(예정) 상·벌점", () => {
  it("계획은 잔액·전환에 안 들어가고 예상 잔액에만", () => {
    const pts = [merit({ points: 15 }), merit({ points: 10, planned: true }), merit({ kind: "deduct", points: -3, planned: true })];
    const s = summarizeMerits(pts, "2026-12-05");
    expect(s).toMatchObject({
      balance: 15,
      plannedEarned: 10,
      plannedDeducted: 3,
      expectedBalance: 22,
      convertibleDays: 1,
      expectedConvertibleDays: 2,
    });
    expect(planMeritConversion(withRecords({ meritPoints: pts }), { days: 2, date: "2026-12-05" }, meta).ok).toBe(false);
  });

  it("계획으로 넣고 확정하면 날짜·유효기간이 다시 정해져요", () => {
    const add = addMeritChanges({ kind: "earn", points: 5, occurredOn: "2027-01-10", reason: null, planned: true }, meta);
    const p = add.upsert.meritPoints[0];
    expect(p.planned).toBe(true);
    const records = withRecords({ meritPoints: [p] });
    const c = confirmMeritChanges(records, p.id, meta.now, "2026-12-05");
    expect(c.upsert.meritPoints[0]).toMatchObject({ planned: false, occurredOn: "2026-12-05", expiresOn: "2027-06-05" });
  });

  it("수정: 구분·점수를 바꾸고 전환 기록은 건드리지 않아요", () => {
    const p = merit({ id: "e1", points: 5 });
    const conv = merit({ id: "c1", kind: "convert", points: -10, convertedLeaveDays: 1 });
    const records = withRecords({ meritPoints: [p, conv] });
    const c = updateMeritChanges(records, "e1", { kind: "deduct", points: 2, occurredOn: "2026-12-01", reason: "지각" }, meta.now);
    expect(c.upsert.meritPoints[0]).toMatchObject({ kind: "deduct", points: -2, expiresOn: null, planned: false });
    expect(
      updateMeritChanges(records, "c1", { kind: "earn", points: 1, occurredOn: "2026-12-01", reason: null }, meta.now).upsert.meritPoints,
    ).toHaveLength(0);
  });
});

describe("삭제 연쇄 (고아 기록 방지)", () => {
  const ev = (over: Partial<CalendarEvent>): CalendarEvent => ({
    id: `e-${++n}`,
    userId: "local",
    createdAt: meta.now,
    updatedAt: meta.now,
    title: "포상휴가",
    description: null,
    location: null,
    allDay: true,
    startAt: "2026-12-10T00:00:00+09:00",
    endAt: "2026-12-11T00:00:00+09:00",
    recurrenceRule: null,
    category: "leave",
    linkedTable: "leaves",
    linkedId: "L",
    source: "mililog",
    externalUid: null,
    externalUpdatedAt: null,
    exportToIcs: true,
    ...over,
  });

  it("캘린더에서 상점 전환 휴가 일정을 지우면 전환 상점·같은 기록의 다른 일정도 지워요", () => {
    const records = withRecords({
      leaves: [leave({ id: "L", type: "reward", meritConversionId: "M" })],
      meritPoints: [merit({ id: "M", kind: "convert", points: -10, convertedLeaveDays: 1 })],
      calendarEvents: [ev({ id: "E1" }), ev({ id: "E2" })],
    });
    const c = deleteEventChanges(records, "E1");
    expect(c.remove).toMatchObject({ calendarEvents: ["E1", "E2"], leaves: ["L"], meritPoints: ["M"] });
  });

  it("상점 전환을 지우면 포상휴가와 그 연결 일정도 지워요", () => {
    const records = withRecords({
      leaves: [leave({ id: "L", type: "reward", meritConversionId: "M" })],
      meritPoints: [merit({ id: "M", kind: "convert", points: -10, convertedLeaveDays: 1 })],
      calendarEvents: [ev({ id: "E1" })],
    });
    expect(deleteMeritChanges(records, "M").remove).toMatchObject({ meritPoints: ["M"], leaves: ["L"], calendarEvents: ["E1"] });
  });

  it("부여(granted)로 바꾸면 연결 일정이 지워져요", () => {
    const l = leave({ id: "L" });
    const records = withRecords({ leaves: [l], calendarEvents: [ev({ id: "E1" })] });
    const c = saveLeaveChanges(records, { ...l, direction: "granted", status: "approved" }, meta, "L");
    expect(c.remove.calendarEvents).toEqual(["E1"]);
  });
});

describe("전투휴무 · 마이그레이션 0008 대비", () => {
  it("가져온 일정 제목이 전투휴무면 rest 분류", () => {
    expect(classCategory({ kind: "general" }, "전투 휴무")).toBe("rest");
    expect(classCategory({ kind: "general" }, "면회")).toBe("personal");
    expect(classCategory({ kind: "duty", dutyKind: "duty" }, "전투휴무")).toBe("duty");
  });

  it("0008 전 DB가 거절할 행과 오류를 알아봐요", () => {
    expect(needsPlansMigration("meritPoints", { planned: true })).toBe(true);
    expect(needsPlansMigration("meritPoints", { planned: false })).toBe(false);
    expect(needsPlansMigration("calendarEvents", { category: "rest" })).toBe(true);
    expect(isPlansMigrationError({ message: "Could not find the 'planned' column of 'merit_points' in the schema cache" })).toBe(true);
    expect(
      isPlansMigrationError({
        message: 'new row for relation "calendar_events" violates check constraint "calendar_events_category_check"',
      }),
    ).toBe(true);
    expect(isPlansMigrationError({ message: "JWT expired" })).toBe(false);
    // 0009 진급 점수제
    expect(needsPlansMigration("promotionExams", { subject: "conduct", details: null, title: null })).toBe(true);
    expect(needsPlansMigration("promotionExams", { subject: "physical", details: { run: 7 }, title: null })).toBe(true);
    expect(needsPlansMigration("promotionExams", { subject: "cbrn", details: null, title: null })).toBe(false);
    expect(isPlansMigrationError({ message: "Could not find the 'details' column of 'promotion_exams' in the schema cache" })).toBe(true);
    expect(isPlansMigrationError({ message: 'violates check constraint "promotion_exams_subject_check"' })).toBe(true);
  });
});

describe("formatGrantOptionLabel", () => {
  it("잔여/총 일수 형식으로 표시해요", async () => {
    const { formatGrantOptionLabel } = await import("@/lib/tracker/leave");
    expect(formatGrantOptionLabel({ title: "포상휴가", granted: 2, remaining: 1, planned: false })).toBe("포상휴가 — 잔여 1/2일");
    expect(formatGrantOptionLabel({ title: "위로휴가", granted: 1.5, remaining: 0.5, planned: true })).toBe("위로휴가 — 잔여 0.5/1.5일 · 계획");
  });
});
