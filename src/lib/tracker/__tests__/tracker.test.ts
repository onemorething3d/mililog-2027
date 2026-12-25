import { describe, expect, it } from "vitest";
import { EMPTY_RECORDS, applyChanges, type MililogRecords } from "@/lib/calendar/records";
import type { CalendarEvent, Duty, Leave, PromotionExam } from "@/lib/domain/types";
import { addDays, buildPromotionSchedule, createServiceSettings } from "@/lib/military";
import { parseStoredSettings } from "@/lib/storage/serialize";
import {
  isEarlyPromotionDone,
  withEarlyPromotionDone,
  addMeritChanges,
  deleteLeaveChanges,
  deleteMeritChanges,
  defaultLeaveDays,
  formatMinutes,
  formatOvertimeHours,
  minutesToOvertimeHours,
  parseOvertimeHoursToMinutes,
  planMeritConversion,
  deleteDutyChanges,
  saveDutyChanges,
  saveExamChanges,
  saveLeaveChanges,
  summarizeDuties,
  summarizeExams,
  summarizeLeaves,
  examEventPatch,
  examPoints,
  physicalTotal,
  summarizeMerits,
  tripDays,
  leaveTitle,
  validatePassUsage,
  nextLeave,
  totalLeaveToDischarge,
} from "..";

let n = 0;
const meta = { userId: "local", now: "2026-06-01T00:00:00.000Z", newId: () => `id-${++n}` };

const leave = (over: Partial<Leave>): Leave => ({
  id: `l-${++n}`,
  userId: "local",
  createdAt: meta.now,
  updatedAt: meta.now,
  type: "annual",
  status: "used",
  direction: "used",
  days: 1,
  hours: null,
  startDate: "2026-05-01",
  endDate: "2026-05-01",
  meritConversionId: null,
  reason: null,
  memo: null,
  ...over,
});

const duty = (over: Partial<Duty>): Duty => ({
  id: `d-${++n}`,
  userId: "local",
  createdAt: meta.now,
  updatedAt: meta.now,
  kind: "duty",
  title: "불침번",
  startAt: "2026-06-03T22:00:00+09:00",
  endAt: "2026-06-04T00:00:00+09:00",
  minutes: null,
  location: null,
  memo: null,
  ...over,
});

const exam = (over: Partial<PromotionExam>): PromotionExam => ({
  id: `x-${++n}`,
  userId: "local",
  createdAt: meta.now,
  updatedAt: meta.now,
  subject: "marksmanship",
  targetRank: "corporal",
  takenOn: "2026-05-10",
  grade: "first",
  passed: true,
  score: null,
  memo: null,
  ...over,
});

const withMerits = (...points: number[]): MililogRecords => {
  let r = EMPTY_RECORDS;
  for (const p of points) {
    r = applyChanges(
      r,
      addMeritChanges({ kind: p > 0 ? "earn" : "deduct", points: Math.abs(p), occurredOn: "2026-05-01", reason: null }, meta),
    );
  }
  return r;
};

const calEvent = (over: Partial<CalendarEvent>): CalendarEvent => ({
  id: `ev-${++n}`,
  userId: "local",
  createdAt: meta.now,
  updatedAt: meta.now,
  title: "",
  description: null,
  location: null,
  allDay: true,
  startAt: "2026-06-01T00:00:00+09:00",
  endAt: "2026-06-02T00:00:00+09:00",
  recurrenceRule: null,
  category: "personal",
  linkedTable: null,
  linkedId: null,
  source: "mililog",
  externalUid: null,
  externalUpdatedAt: null,
  exportToIcs: true,
  ...over,
});

describe("잔여 휴가 계산", () => {
  it("연가 기본 일수 + 부여 − 사용, 취소는 빼고 외출·외박은 따로 세요", () => {
    const s = summarizeLeaves(
      [
        leave({ type: "annual", days: 5 }),
        leave({ type: "annual", days: 2, status: "approved" }),
        leave({ type: "annual", days: 3, status: "cancelled" }),
        leave({ type: "consolation", direction: "granted", days: 4, status: "approved" }),
        leave({ type: "consolation", days: 1 }),
        leave({ type: "outing", days: null, hours: 4.5 }),
        leave({ type: "overnight", days: 1 }),
      ],
      { annualLeaveDays: 24 },
    );
    const annual = s.balances.find((b) => b.type === "annual")!;
    expect(annual).toMatchObject({ granted: 24, used: 7, upcoming: 2, remaining: 17 });
    expect(s.balances.find((b) => b.type === "consolation")!.remaining).toBe(3);
    expect(s.totalRemaining).toBe(20);
    expect(s.outing).toEqual({ count: 1, hours: 4.5 });
    expect(s.overnight).toEqual({ count: 1, days: 2 }); // 1박 2일 = 2일
  });

  it("기본 연가 일수를 바꾸면 잔여가 따라 바뀌어요", () => {
    expect(summarizeLeaves([], { annualLeaveDays: 28 }).totalRemaining).toBe(28);
  });

  it("기간에서 기본 일수를 정해요 (휴가 포함 일수, 외박 박 수, 외출 없음)", () => {
    expect(defaultLeaveDays("annual", "2026-05-01", "2026-05-04")).toBe(4);
    expect(defaultLeaveDays("overnight", "2026-05-01", "2026-05-02")).toBe(1);
    expect(defaultLeaveDays("outing", "2026-05-01", "2026-05-01")).toBeNull();
  });

  it("출타를 고치면 연결된 캘린더 일정 날짜도 맞춰요, 지우면 같이 지워요", () => {
    const l = leave({ id: "lv", startDate: "2026-05-01", endDate: "2026-05-02", days: 2 });
    const ev = { id: "ev", linkedTable: "leaves", linkedId: "lv", title: "휴가", allDay: true } as CalendarEvent;
    const records: MililogRecords = { ...EMPTY_RECORDS, leaves: [l], calendarEvents: [ev] };
    const changes = saveLeaveChanges(records, { ...l, startDate: "2026-05-10", endDate: "2026-05-12", days: 3 }, meta, "lv");
    expect(changes.upsert.calendarEvents[0]).toMatchObject({
      id: "ev",
      startAt: "2026-05-10T00:00:00+09:00",
      endAt: "2026-05-13T00:00:00+09:00",
    });
    expect(deleteLeaveChanges(records, "lv").remove).toMatchObject({ leaves: ["lv"], calendarEvents: ["ev"] });
  });
});

describe("상점 → 포상휴가 전환", () => {
  it("상점 10점이 포상휴가 1일이 되고, 두 기록이 한 변경분으로 같이 들어가요", () => {
    const records = withMerits(15, 12, -3); // 24점
    expect(summarizeMerits(records.meritPoints)).toMatchObject({ balance: 24, convertibleDays: 2, pointsToNextDay: 6 });

    const res = planMeritConversion(records, { days: 2, date: "2026-06-01" }, meta);
    if (!res.ok) throw new Error(res.error);
    expect(res.merit).toMatchObject({ kind: "convert", points: -20, convertedLeaveDays: 2 });
    expect(res.leave).toMatchObject({ type: "reward", direction: "granted", days: 2, meritConversionId: res.merit.id });
    expect(res.changes.upsert.meritPoints).toHaveLength(1);
    expect(res.changes.upsert.leaves).toHaveLength(1);

    const after = applyChanges(records, res.changes);
    expect(summarizeMerits(after.meritPoints).balance).toBe(4);
    const leaves = summarizeLeaves(after.leaves, { annualLeaveDays: 24 });
    expect(leaves.balances.find((b) => b.type === "reward")!.remaining).toBe(2);
    expect(leaves.rewardFromMerit).toBe(2);
    expect(leaves.totalRemaining).toBe(26);
  });

  it("잔액이 모자라거나 0일이면 아무것도 안 만들어요", () => {
    const records = withMerits(9);
    expect(planMeritConversion(records, { days: 1, date: "2026-06-01" }, meta)).toMatchObject({ ok: false });
    expect(planMeritConversion(withMerits(30), { days: 0, date: "2026-06-01" }, meta)).toMatchObject({ ok: false });
  });

  it("전환을 지우면 포상휴가도 같이 지워지고, 포상휴가를 지우면 상점이 돌아와요", () => {
    const records = withMerits(10);
    const res = planMeritConversion(records, { days: 1, date: "2026-06-01" }, meta);
    if (!res.ok) throw new Error(res.error);
    const after = applyChanges(records, res.changes);

    const undo1 = applyChanges(after, deleteMeritChanges(after, res.merit.id));
    expect(undo1.leaves).toHaveLength(0);
    expect(summarizeMerits(undo1.meritPoints).balance).toBe(10);

    const undo2 = applyChanges(after, deleteLeaveChanges(after, res.leave.id));
    expect(undo2.leaves).toHaveLength(0);
    expect(summarizeMerits(undo2.meritPoints).balance).toBe(10);
  });

  it("차감은 음수로 저장해요", () => {
    expect(withMerits(-5).meritPoints[0]).toMatchObject({ kind: "deduct", points: -5 });
    expect(() => addMeritChanges({ kind: "earn", points: 0, occurredOn: "2026-06-01", reason: null }, meta)).toThrow();
  });
});

describe("초과근무·근무 누적", () => {
  const duties = [
    duty({ kind: "duty" }),
    duty({ kind: "duty", startAt: "2026-05-20T22:00:00+09:00", endAt: "2026-05-21T06:00:00+09:00" }),
    duty({ kind: "overtime", title: "야간", startAt: "2026-06-05T18:00:00+09:00", endAt: "2026-06-05T20:30:00+09:00" }),
    duty({ kind: "overtime", title: "주말", startAt: "2026-06-07T09:00:00+09:00", endAt: null, minutes: 180 }),
    duty({ kind: "overtime", title: "5월", startAt: "2026-05-02T18:00:00+09:00", endAt: "2026-05-02T19:00:00+09:00" }),
    duty({ kind: "business_trip", title: "출장", startAt: "2026-06-10T00:00:00+09:00", endAt: "2026-06-13T00:00:00+09:00" }),
    duty({ kind: "mess_duty", title: "아침 식기", startAt: "2026-06-03T06:00:00+09:00", endAt: "2026-06-03T08:00:00+09:00" }),
    duty({ kind: "mess_duty", title: "점심 식기", startAt: "2026-05-03T11:00:00+09:00", endAt: "2026-05-03T13:00:00+09:00" }),
  ];

  it("월별·누적 횟수와 초과근무 시간, 출장 일수를 세요", () => {
    const s = summarizeDuties(duties, "2026-06");
    expect(s.month).toEqual({ dutyCount: 1, messCount: 1, tripCount: 1, tripDays: 3, overtimeCount: 2, overtimeMinutes: 330 });
    expect(s.total).toEqual({ dutyCount: 2, messCount: 2, tripCount: 1, tripDays: 3, overtimeCount: 3, overtimeMinutes: 390 });
    expect(formatMinutes(330)).toBe("5시간 30분");
    expect(formatMinutes(120)).toBe("2시간");
    expect(formatMinutes(45)).toBe("45분");
  });

  it("초과근무는 시간 기준(.x시간)으로 파싱·합산·표기해요", () => {
    expect(parseOvertimeHoursToMinutes("")).toBeNull();
    expect(parseOvertimeHoursToMinutes("   ")).toBeNull();
    expect(parseOvertimeHoursToMinutes("0.5")).toBe(30);
    expect(parseOvertimeHoursToMinutes(".5")).toBe(30);
    expect(parseOvertimeHoursToMinutes("1.5")).toBe(90);
    expect(parseOvertimeHoursToMinutes("2")).toBe(120);
    expect(parseOvertimeHoursToMinutes("0")).toBe(0);
    expect(parseOvertimeHoursToMinutes("-1")).toBeUndefined();
    expect(parseOvertimeHoursToMinutes("abc")).toBeUndefined();

    // 부동소수 오차 없이 깔끔하게 합산·표기해요 (예: 0.1시간 + 0.2시간 = 18분 → 0.3시간)
    const m1 = parseOvertimeHoursToMinutes("0.1")!;
    const m2 = parseOvertimeHoursToMinutes("0.2")!;
    expect(m1 + m2).toBe(18);
    expect(minutesToOvertimeHours(m1 + m2)).toBe(0.3);
    expect(formatOvertimeHours(m1 + m2)).toBe("0.3시간");

    expect(formatOvertimeHours(0)).toBe("0시간");
    expect(formatOvertimeHours(30)).toBe("0.5시간");
    expect(formatOvertimeHours(90)).toBe("1.5시간");
    expect(formatOvertimeHours(120)).toBe("2시간");
    expect(formatOvertimeHours(330)).toBe("5.5시간");
  });

  it("시간이 있는 출장은 걸친 날짜 수로 세요", () => {
    expect(tripDays({ startAt: "2026-06-10T09:00:00+09:00", endAt: "2026-06-11T18:00:00+09:00" })).toBe(2);
  });

  it("새 기록은 제목이 비면 종류 이름을 쓰고 캘린더 일정도 같이 만들어요", () => {
    const c = saveDutyChanges(
      EMPTY_RECORDS,
      { kind: "overtime", title: " ", startAt: duties[2].startAt, endAt: duties[2].endAt, minutes: null, location: null, memo: null },
      meta,
    );
    expect(c.upsert.duties[0].title).toBe("초과근무");
    expect(c.upsert.calendarEvents[0]).toMatchObject({
      linkedTable: "duties",
      linkedId: c.upsert.duties[0].id,
      category: "duty",
      title: "초과근무",
    });
  });

  const dutyInput = {
    kind: "mess_duty" as const,
    title: "",
    startAt: "2026-06-03T06:00:00+09:00",
    endAt: "2026-06-03T08:00:00+09:00",
    minutes: null,
    location: "취사장",
    memo: null,
  };

  it("식기근무도 캘린더 일정과 같이 만들고, 고치면 연결 일정이 따라와요", () => {
    const created = saveDutyChanges(EMPTY_RECORDS, dutyInput, meta);
    expect(created.upsert.duties[0]).toMatchObject({ kind: "mess_duty", title: "식기" });
    expect(created.upsert.calendarEvents[0]).toMatchObject({ category: "duty", title: "식기", location: "취사장" });
    const records = applyChanges(EMPTY_RECORDS, created);
    const id = created.upsert.duties[0].id;
    const edited = saveDutyChanges(
      records,
      { ...dutyInput, title: "저녁 식기", startAt: "2026-06-03T17:00:00+09:00", endAt: "2026-06-03T19:00:00+09:00" },
      meta,
      id,
    );
    expect(edited.upsert.calendarEvents).toHaveLength(1);
    expect(edited.upsert.calendarEvents[0]).toMatchObject({
      id: created.upsert.calendarEvents[0].id,
      title: "저녁 식기",
      startAt: "2026-06-03T17:00:00+09:00",
    });
    const removed = deleteDutyChanges(records, id);
    expect(removed.remove.calendarEvents).toEqual([created.upsert.calendarEvents[0].id]);
  });

  it("캘린더의 연결 안 된 일정을 근무로 바꾸면 그 일정을 재사용해 연결해요", () => {
    const ev = calEvent({
      id: "ev-1",
      title: "식기",
      category: "personal",
      startAt: dutyInput.startAt,
      endAt: dutyInput.endAt,
      allDay: false,
    });
    const records: MililogRecords = { ...EMPTY_RECORDS, calendarEvents: [ev] };
    const c = saveDutyChanges(records, dutyInput, meta, undefined, { linkEventId: "ev-1", exportToIcs: false });
    expect(c.upsert.calendarEvents).toHaveLength(1);
    expect(c.upsert.calendarEvents[0]).toMatchObject({
      id: "ev-1",
      category: "duty",
      linkedTable: "duties",
      linkedId: c.upsert.duties[0].id,
      exportToIcs: false,
    });
  });
});

describe("진급 점수제 (100점 만점)", () => {
  it("항목별 최신 기록의 점수를 더하고 기준(상병 60점)과 비교해요", () => {
    const exams = [
      exam({ subject: "marksmanship", score: 10, takenOn: "2026-04-01" }),
      exam({ subject: "marksmanship", score: 18, takenOn: "2026-05-01" }), // 최신
      exam({ subject: "physical", score: null, details: { run: 6, situp: 4, pushup: 3.5 } }),
      exam({ subject: "cbrn", score: 12 }),
      exam({ subject: "first_aid", score: 15, targetRank: "sergeant" }), // 다른 계급
      exam({ subject: "conduct", score: 24, title: "소대장 평가" }),
    ];
    const p = summarizeExams(exams, "corporal");
    expect(p.score).toBe(18 + 13.5 + 12 + 24);
    expect(p).toMatchObject({ passScore: 60, earlyScore: 80, allPassed: true, earlyEligible: false, automatic: false, scoredCount: 4 });
    expect(p.pointsToEarly).toBe(80 - p.score);
    expect(p.subjects.find((s) => s.subject === "conduct")).toMatchObject({ label: "소대장 평가", points: 24, max: 30 });
    expect(p.remainingMax).toBe(15 + 5);
  });

  it("상병 → 병장은 70점, 조기진급 80점", () => {
    const full = (score: number) => [
      exam({ subject: "conduct", targetRank: "sergeant", score: 30 }),
      exam({ subject: "marksmanship", targetRank: "sergeant", score }),
    ];
    expect(summarizeExams([...full(20), exam({ subject: "cbrn", targetRank: "sergeant", score: 15 })], "sergeant")).toMatchObject({
      score: 65,
      allPassed: false,
      pointsToPass: 5,
      pointsToEarly: 15,
    });
    const p = summarizeExams(
      [
        ...full(20),
        exam({ subject: "cbrn", targetRank: "sergeant", score: 15 }),
        exam({ subject: "first_aid", targetRank: "sergeant", score: 15 }),
      ],
      "sergeant",
    );
    expect(p).toMatchObject({ score: 80, allPassed: true, earlyEligible: true, pointsToEarly: 0 });
  });

  it("상병 진급도 80점이면 조기진급 신청 가능", () => {
    const exams = [
      exam({ subject: "conduct", score: 30 }),
      exam({ subject: "marksmanship", score: 20 }),
      exam({ subject: "cbrn", score: 15 }),
      exam({ subject: "first_aid", score: 15 }),
    ];
    expect(summarizeExams(exams, "corporal")).toMatchObject({ score: 80, earlyScore: 80, earlyEligible: true, pointsToEarly: 0 });
    expect(summarizeExams([], "private_first_class")).toMatchObject({ earlyScore: null, earlyEligible: false });
  });

  it("조기진급 완료 체크는 설정의 단축 개월로 저장되고 진급일·저장 형식에 반영돼요", () => {
    const base = createServiceSettings("2026-01-15");
    expect(isEarlyPromotionDone(base, "corporal")).toBe(false);
    expect(isEarlyPromotionDone(null, "corporal")).toBe(false);

    const done = withEarlyPromotionDone(base, "corporal", true);
    expect(done.earlyPromotion).toEqual({ corporal: 1 });
    expect(base.earlyPromotion).toEqual({}); // 원본은 그대로
    expect(isEarlyPromotionDone(done, "corporal")).toBe(true);
    const cpl = buildPromotionSchedule(done).entries.find((e) => e.rank === "corporal")!;
    expect(cpl).toMatchObject({ source: "early", monthsShortened: 1 });

    // 이미 고른 단축 개월은 유지
    const two = withEarlyPromotionDone(createServiceSettings("2026-01-15", { earlyPromotion: { sergeant: 2 } }), "sergeant", true);
    expect(two.earlyPromotion).toEqual({ sergeant: 2 });

    // 끄면 그 계급만 지워요
    const off = withEarlyPromotionDone({ ...done, earlyPromotion: { corporal: 1, sergeant: 2 } }, "corporal", false);
    expect(off.earlyPromotion).toEqual({ sergeant: 2 });

    // 로컬·서버 JSON 왕복 후에도 그대로
    expect(parseStoredSettings(JSON.parse(JSON.stringify(done)))?.earlyPromotion).toEqual({ corporal: 1 });
  });

  it("이병 → 일병은 자동진급", () => {
    expect(summarizeExams([], "private_first_class")).toMatchObject({ automatic: true, allPassed: true, passScore: null, pointsToPass: 0 });
  });

  it("예전 원점수(배점 밖)·등급만 있는 기록은 점수 필요로 보고 합계에서 빼요", () => {
    const p = summarizeExams(
      [exam({ subject: "physical", score: 80, grade: "first" }), exam({ subject: "cbrn", score: null, grade: "special" })],
      "corporal",
    );
    expect(p.score).toBe(0);
    expect(p.subjects.filter((s) => s.status === "needs_score").map((s) => s.subject)).toEqual(["physical", "cbrn"]);
  });

  it("체력 세부 점수는 항목 배점까지만 더해요", () => {
    expect(physicalTotal({ run: 9, situp: 4, pushup: null })).toBe(11);
    expect(physicalTotal({})).toBeNull();
    expect(examPoints(exam({ subject: "mental_readiness", score: 6 }))).toBeNull();
  });

  it("소대장 평가는 날짜가 있어도 캘린더에 넣지 않아요", () => {
    const c = saveExamChanges(
      EMPTY_RECORDS,
      { subject: "conduct", targetRank: "corporal", takenOn: "2026-05-01", grade: null, passed: null, score: 25, memo: null },
      meta,
    );
    expect(c.upsert.calendarEvents).toHaveLength(0);
    expect(examEventPatch(exam({ subject: "physical", takenOn: "2026-05-01" }))?.title).toBe("체력 진급시험");
  });
});

describe("진급시험 ↔ 캘린더", () => {
  it("응시일이 있으면 새 시험 기록도 캘린더 일정을 만들고, 응시일을 지우면 일정도 지워요", () => {
    const input = {
      subject: "physical" as const,
      targetRank: "corporal" as const,
      takenOn: "2026-06-20",
      grade: null,
      passed: null,
      score: null,
      memo: null,
    };
    const c = saveExamChanges(EMPTY_RECORDS, input, meta);
    expect(c.upsert.calendarEvents[0]).toMatchObject({
      category: "exam",
      linkedTable: "promotion_exams",
      title: "체력 진급시험",
      allDay: true,
    });
    const records = applyChanges(EMPTY_RECORDS, c);
    const cleared = saveExamChanges(records, { ...input, takenOn: null }, meta, c.upsert.promotionExams[0].id);
    expect(cleared.remove.calendarEvents).toEqual([c.upsert.calendarEvents[0].id]);
  });
});

describe("신병위로·포상한도·외출외박·상벌심의·유효기간 규정", () => {
  it("기본 연가 24일 + 신병위로 4일이 반영되고 포상휴가 18일 한도를 계산해요", () => {
    const s = summarizeLeaves([leave({ type: "reward", direction: "granted", days: 20, startDate: "2026-05-01" })], {
      annualLeaveDays: 24,
      recruitConsolationDays: 4,
    });
    expect(s.balances.find((b) => b.type === "consolation")!.granted).toBe(4);
    expect(s.rewardGrantedTotal).toBe(20);
    expect(s.rewardOverCap).toBe(2);
    expect(s.rewardRemainingToCap).toBe(0);
    expect(s.totalGranted).toBe(48);
  });

  it("정기외박(분기 1회)·정기외출(토/일, 월 1회, 같은 달 정기외박 불가)·평일외출(월 2회)을 검증해요", () => {
    const usedOvernight = leave({
      id: "ov1",
      type: "overnight",
      subType: "regular",
      direction: "used",
      status: "approved",
      startDate: "2026-06-06", // 토요일
      endDate: "2026-06-07",
      days: 1,
    });
    // 같은 달 정기외출 시도 → 정기외박과 같은 달 불가
    const w1 = validatePassUsage([usedOvernight], {
      type: "outing",
      subType: "regular",
      direction: "used",
      status: "approved",
      startDate: "2026-06-13", // 토요일
    });
    expect(w1.some((m) => m.includes("정기외박"))).toBe(true);

    // 평일에 정기외출 시도 → 토·일만 가능
    const w2 = validatePassUsage([], {
      type: "outing",
      subType: "regular",
      direction: "used",
      status: "approved",
      startDate: "2026-06-10", // 수요일
    });
    expect(w2.some((m) => m.includes("토요일·일요일"))).toBe(true);

    // 평일외출 2회 사용 후 3회째 → 초과
    const wk1 = leave({ id: "wk1", type: "outing", subType: "weekday", startDate: "2026-06-03", hours: 4 });
    const wk2 = leave({ id: "wk2", type: "outing", subType: "weekday", startDate: "2026-06-10", hours: 4 });
    const w3 = validatePassUsage([wk1, wk2], {
      type: "outing",
      subType: "weekday",
      direction: "used",
      status: "approved",
      startDate: "2026-06-17",
    });
    expect(w3.some((m) => m.includes("2회"))).toBe(true);

    // 분기 내 정기외박 잔여 0, 같은 달 정기외출 잔여 0, 잔여휴가에 외박 포함 확인
    const s = summarizeLeaves([usedOvernight, wk1], { annualLeaveDays: 24, recruitConsolationDays: 4, today: "2026-06-15" });
    expect(s.passQuota).toMatchObject({
      regularOvernightRemaining: 0,
      regularOutingBlockedByOvernight: true,
      regularOutingRemaining: 0,
      weekdayOutingRemaining: 1,
    });
    expect(s.leaveOnlyRemaining).toBe(28);
    expect(s.overnightRemaining).toBe(0);
    expect(s.totalRemaining).toBe(28);

    // 정기외박 미사용 시 잔여휴가에 정기외박(1회 = 1박 2일 = 2일)이 포함되고, 연가와 붙여쓰기도 충돌 없이 허용돼요
    const chainedLeave = leave({ id: "an1", type: "annual", startDate: "2026-06-08", endDate: "2026-06-10", days: 3 });
    const sUnused = summarizeLeaves([chainedLeave], { annualLeaveDays: 24, recruitConsolationDays: 4, today: "2026-06-15" });
    expect(sUnused.leaveOnlyRemaining).toBe(25);
    expect(sUnused.overnightRemaining).toBe(1);
    expect(sUnused.overnightRemainingDays).toBe(2);
    expect(sUnused.totalRemaining).toBe(27);
    expect(
      validatePassUsage([chainedLeave], {
        type: "overnight",
        subType: "regular",
        direction: "used",
        status: "approved",
        startDate: "2026-06-06",
      }),
    ).toEqual([]);
  });

  it("포상외출은 요일·횟수 제한이 없고 정기외출·정기외박 한도와 휴가 일수에 섞이지 않아요", () => {
    const ov = leave({ id: "ov1", type: "overnight", subType: "regular", startDate: "2026-06-06", endDate: "2026-06-07", days: 1 });
    const ro1 = leave({ id: "ro1", type: "outing", subType: "reward", startDate: "2026-06-10", hours: 6, days: null });
    const ro2 = leave({ id: "ro2", type: "outing", subType: "reward", startDate: "2026-06-11", hours: 6, days: null });
    // 수요일·같은 달 정기외박·이미 포상외출 2회여도 경고 없음
    expect(
      validatePassUsage([ov, ro1, ro2], { type: "outing", subType: "reward", direction: "used", status: "approved", startDate: "2026-06-17" }),
    ).toEqual([]);
    // 포상외출이 있어도 정기외출(토) 1회는 그대로 남아요 (정기외박이 없는 달)
    expect(
      validatePassUsage([ro1, ro2], { type: "outing", subType: "regular", direction: "used", status: "approved", startDate: "2026-06-13" }),
    ).toEqual([]);
    // 포상외출이 있어도 정기외박은 막히지 않아요
    expect(
      validatePassUsage([ro1], { type: "overnight", subType: "regular", direction: "used", status: "approved", startDate: "2026-06-20" }),
    ).toEqual([]);
    const s = summarizeLeaves([ro1, ro2], { annualLeaveDays: 24, recruitConsolationDays: 4, today: "2026-06-15" });
    expect(s.passQuota).toMatchObject({ regularOutingRemaining: 1, regularOvernightRemaining: 1, rewardOutingUsed: 2, weekdayOutingRemaining: 2 });
    expect(s.balances.find((b) => b.type === "reward")!.used).toBe(0);
    expect(s.leaveOnlyRemaining).toBe(28);
    expect(s.outing).toEqual({ count: 2, hours: 12 });
    expect(leaveTitle(ro1)).toBe("포상외출");
    expect(leaveTitle(leave({ type: "reward", direction: "used" }))).toBe("포상휴가");
  });

  it("상점은 6개월이 지나면 만료되고 상벌심의 월/차수를 저장해요", () => {
    const c = addMeritChanges(
      { kind: "earn", points: 10, occurredOn: "2026-01-10", boardMonth: "2026-01", boardRound: 2, reason: "모범" },
      meta,
    );
    expect(c.upsert.meritPoints[0]).toMatchObject({ boardMonth: "2026-01", boardRound: 2, expiresOn: "2026-07-10" });
    const after = applyChanges(EMPTY_RECORDS, c);
    expect(summarizeMerits(after.meritPoints, "2026-07-09").balance).toBe(10);
    expect(summarizeMerits(after.meritPoints, "2026-07-11")).toMatchObject({ balance: 0, expiredEarned: 10 });
  });

  it("포상휴가 만료 및 위로휴가 계급 경과 알림을 생성하고, 사용 출타 저장 시 캘린더 일정을 자동 생성해요", () => {
    const settings = createServiceSettings("2026-01-01");
    const c = saveLeaveChanges(
      EMPTY_RECORDS,
      {
        type: "annual",
        direction: "used",
        status: "approved",
        days: 3,
        hours: null,
        startDate: "2026-08-01",
        endDate: "2026-08-03",
        reason: "정기휴가",
        memo: null,
      },
      meta,
    );
    expect(c.upsert.calendarEvents).toHaveLength(1);
    expect(c.upsert.calendarEvents[0]).toMatchObject({ linkedTable: "leaves", category: "leave", title: "정기휴가" });

    const expiredReward = leave({
      id: "rw1",
      type: "reward",
      direction: "granted",
      days: 2,
      startDate: "2026-01-01",
      expiresOn: "2026-07-01",
    });
    const oldConsolation = leave({
      id: "cn1",
      type: "consolation",
      direction: "granted",
      days: 6,
      grantedRank: "private",
    });
    const sum = summarizeLeaves([expiredReward, oldConsolation], {
      annualLeaveDays: 24,
      recruitConsolationDays: 4,
      today: "2026-08-01",
      settings,
    });
    expect(sum.notices.map((n) => n.kind)).toEqual(["reward_expired", "consolation_rank_passed"]);
  });
});

describe("총 휴가일 (외박 포함)", () => {
  it("사용 휴가 일수와 외박 일수(박 + 1)를 더하고 취소·외출·부여는 빼요", () => {
    const s = summarizeLeaves(
      [
        leave({ type: "annual", days: 5, startDate: "2026-05-01", endDate: "2026-05-05" }),
        leave({ type: "consolation", days: 4, startDate: "2026-07-01", endDate: "2026-07-04", status: "approved" }),
        leave({ type: "overnight", days: 2, startDate: "2026-05-16", endDate: "2026-05-18" }),
        leave({ type: "overnight", days: 1, startDate: "2026-07-11", endDate: "2026-07-12", status: "approved" }),
        leave({ type: "annual", days: 3, status: "cancelled" }),
        leave({ type: "outing", days: null, hours: 8 }),
        leave({ type: "reward", direction: "granted", status: "approved", days: 2 }),
        leave({ type: "reward", direction: "granted", status: "planned", days: 3 }),
      ],
      { annualLeaveDays: 24, recruitConsolationDays: 4, today: "2026-06-15" },
    );
    // 외박 2박 3일 = 3일 + 1박 2일 = 2일 → 5일, upcoming = 위로 4일 + 외박 2일
    expect(s.overnight).toEqual({ count: 2, days: 5 });
    expect(s.totalLeaveDays).toEqual({ total: 14, vacationDays: 9, overnightDays: 5, upcoming: 6 });
  });

  it("1박 2일 외박 6회는 12일이에요 (박이 아니라 일수로 세요)", () => {
    const months = ["2026-01-10", "2026-04-11", "2026-07-11", "2026-10-10", "2027-01-09", "2027-04-10"];
    const overnights = months.map((d, i) =>
      leave({ id: `on${i}`, type: "overnight", subType: "regular", days: 1, startDate: d, endDate: addDays(d, 1) }),
    );
    const s = summarizeLeaves(overnights, { annualLeaveDays: 24 });
    expect(s.overnight).toEqual({ count: 6, days: 12 });
    expect(s.totalLeaveDays).toMatchObject({ total: 12, vacationDays: 0, overnightDays: 12 });
  });

  it("기록이 없으면 0일이에요", () => {
    expect(summarizeLeaves([], { annualLeaveDays: 24 }).totalLeaveDays).toEqual({ total: 0, vacationDays: 0, overnightDays: 0, upcoming: 0 });
  });
});

describe("홈 2x2: 다음휴가·전역까지 총 휴가일·누적 상점", () => {
  const settings = createServiceSettings("2026-01-01"); // 전역 2027-06-30

  it("다음휴가는 가장 가까운 예정 휴가·외박이고 외출·취소·부여·지난 것은 빼요", () => {
    const leaves = [
      leave({
        type: "annual",
        days: 3,
        status: "approved",
        startDate: "2026-07-10",
        endDate: "2026-07-12",
      }),
      leave({
        type: "overnight",
        days: 1,
        status: "approved",
        startDate: "2026-06-20",
        endDate: "2026-06-21",
      }),
      leave({
        type: "outing",
        days: null,
        hours: 8,
        status: "approved",
        startDate: "2026-06-16",
        endDate: "2026-06-16",
      }),
      leave({
        type: "annual",
        days: 2,
        status: "cancelled",
        startDate: "2026-06-17",
        endDate: "2026-06-18",
      }),
      leave({
        type: "reward",
        direction: "granted",
        status: "approved",
        days: 2,
        startDate: "2026-06-16",
        endDate: null,
      }),
      leave({
        type: "annual",
        days: 2,
        startDate: "2026-05-01",
        endDate: "2026-05-02",
      }),
    ];
    const r = nextLeave(leaves, "2026-06-15");
    expect(r?.leave.startDate).toBe("2026-06-20");
    expect(r).toMatchObject({ daysUntil: 5, ongoing: false });
    expect(nextLeave([], "2026-06-15")).toBeNull();
  });

  it("출타 중이면 ongoing이고 D-0이에요", () => {
    const r = nextLeave(
      [
        leave({
          type: "annual",
          days: 5,
          status: "approved",
          startDate: "2026-06-13",
          endDate: "2026-06-17",
        }),
      ],
      "2026-06-15",
    );
    expect(r).toMatchObject({ daysUntil: 0, ongoing: true });
  });

  it("총 휴가일은 휴가(부여+예정·사용 중 큰 값) + 기록 외박 + 전역까지 남은 분기 정기외박이에요", () => {
    const leaves = [
      leave({
        type: "annual",
        days: 5,
        startDate: "2026-05-01",
        endDate: "2026-05-05",
      }),
      leave({
        type: "reward",
        direction: "granted",
        status: "approved",
        days: 2,
      }),
      leave({
        type: "reward",
        direction: "granted",
        status: "planned",
        days: 3,
      }),
      leave({
        type: "overnight",
        days: 1,
        startDate: "2026-04-11",
        endDate: "2026-04-12",
      }), // Q2 정기외박 사용
      leave({
        type: "overnight",
        subType: "reward",
        days: 2,
        startDate: "2026-05-16",
        endDate: "2026-05-18",
      }),
      leave({
        type: "overnight",
        days: 1,
        status: "cancelled",
        startDate: "2026-08-01",
        endDate: "2026-08-02",
      }),
    ];
    const opts = {
      annualLeaveDays: 24,
      recruitConsolationDays: 4,
      today: "2026-06-15",
      settings,
    };
    const t = totalLeaveToDischarge(
      leaves,
      summarizeLeaves(leaves, opts),
      "2026-06-15",
      settings,
    );
    // 휴가 24 + 4 + 2 + 예정 포상 3 = 33, 외박 기록 1박 2일 = 2일 + 2박 3일 = 3일 + 예상 Q3·Q4·2027Q1·Q2 4회 × 2일 = 8일
    expect(t).toEqual({
      total: 46,
      vacationDays: 33,
      plannedVacationDays: 3,
      overnightDays: 13,
      recordedOvernightDays: 5,
      projectedOvernightDays: 8,
      projectedOvernightCount: 4,
    });
  });

  it("예정(계획) 부여 휴가도 총 휴가일에 넣어요", () => {
    const leaves = [
      leave({ type: "reward", direction: "granted", days: 3, status: "planned", startDate: null, endDate: null }),
      leave({ type: "reward", direction: "granted", days: 2, startDate: null, endDate: null }),
    ];
    const opts = { annualLeaveDays: 24, today: "2027-08-01", settings };
    expect(totalLeaveToDischarge(leaves, summarizeLeaves(leaves, opts), "2027-08-01", settings)).toMatchObject({
      vacationDays: 29,
      plannedVacationDays: 3,
      total: 29,
    });
  });

  it("이번 분기 정기외출로 막혔으면 이번 분기 외박은 예상에서 빼고, 전역 뒤엔 예상이 없어요", () => {
    const leaves = [
      leave({
        type: "outing",
        subType: "regular",
        days: null,
        hours: 8,
        startDate: "2027-05-02",
        endDate: "2027-05-02",
      }),
    ];
    const opts = { annualLeaveDays: 24, today: "2027-05-10", settings };
    expect(
      totalLeaveToDischarge(
        leaves,
        summarizeLeaves(leaves, opts),
        "2027-05-10",
        settings,
      ).projectedOvernightDays,
    ).toBe(0);
    expect(
      totalLeaveToDischarge(
        [],
        summarizeLeaves([], { annualLeaveDays: 24 }),
        "2027-08-01",
        settings,
      ),
    ).toMatchObject({
      total: 24,
      projectedOvernightDays: 0,
    });
  });

  it("상점은 지금까지 받은 상점 누적이에요 (벌점·전환·만료와 무관, 계획 제외)", () => {
    const base = {
      userId: "local",
      createdAt: meta.now,
      updatedAt: meta.now,
      boardMonth: null,
      boardRound: null,
      expiresOn: null,
      reason: null,
      memo: null,
    };
    const s = summarizeMerits(
      [
        {
          ...base,
          id: "m1",
          kind: "earn",
          points: 10,
          occurredOn: "2025-10-01",
        }, // 만료
        {
          ...base,
          id: "m2",
          kind: "earn",
          points: 5,
          occurredOn: "2026-06-01",
        },
        {
          ...base,
          id: "m3",
          kind: "deduct",
          points: -3,
          occurredOn: "2026-06-02",
        },
        {
          ...base,
          id: "m4",
          kind: "convert",
          points: -10,
          occurredOn: "2026-06-03",
        },
        {
          ...base,
          id: "m5",
          kind: "earn",
          points: 7,
          occurredOn: "2026-07-01",
          planned: true,
        },
      ] as Parameters<typeof summarizeMerits>[0],
      "2026-06-15",
    );
    expect(s.totalEarned).toBe(15);
  });
});
