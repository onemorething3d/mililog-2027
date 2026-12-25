import { describe, expect, it } from "vitest";
import { createServiceSettings } from "@/lib/military";
import { classFromKey, classKey, classifyText, guessDutyKind } from "../classify";
import { parseIcs } from "../ics-parse";
import { detectGrade, examTargetRank, planImport } from "../import";
import { EMPTY_RECORDS, applyChanges, deleteEventChanges } from "../records";
import { TIMETREE_ICS } from "./fixtures";

const key = (title: string, desc?: string) => classKey(classifyText(title, desc).value);

describe("classifyText", () => {
  it("suggests leave types", () => {
    expect(key("1차 정기휴가(연가)")).toBe("leave:annual");
    expect(key("포상휴가 2일")).toBe("leave:reward");
    expect(key("위로휴가")).toBe("leave:consolation");
    expect(key("청원휴가")).toBe("leave:petition");
    expect(key("주말 외박")).toBe("leave:overnight");
    expect(key("외출")).toBe("leave:outing:regular");
    expect(key("휴가 복귀")).toBe("leave:annual");
  });

  it("suggests duties, trips and overtime (overtime before duty)", () => {
    expect(key("불침번 근무")).toBe("duty:duty");
    expect(key("당직병")).toBe("duty:duty");
    expect(key("CCTV 근무")).toBe("duty:duty");
    expect(key("초과근무 2시간")).toBe("duty:overtime");
    expect(key("대대 출장")).toBe("duty:business_trip");
  });

  it("suggests exam subjects", () => {
    expect(key("사격 측정")).toBe("exam:marksmanship");
    expect(key("체력측정")).toBe("exam:physical");
    expect(key("화생방 평가")).toBe("exam:cbrn");
    expect(key("구급법")).toBe("exam:first_aid");
    expect(key("정신전력 평가")).toBe("exam:mental_readiness");
  });

  it("classifies real TimeTree titles", () => {
    // 출타
    for (const t of ["평일외출", "평일외출(단체)", "평일외출(워라벨)"]) expect(key(t)).toBe("leave:outing:weekday");
    for (const t of ["정기외출", "단체외출", "정기외출 (짜장형)"]) expect(key(t)).toBe("leave:outing:regular");
    expect(key("정기외박")).toBe("leave:overnight");
    expect(key("휴가")).toBe("leave:annual");
    expect(key("휴가(태국)")).toBe("leave:annual");
    expect(key("휴가(포상)")).toBe("leave:reward");
    // 포상·위로가 붙어도 외출·외박이면 휴가 일수를 깎지 않아요
    expect(key("포상외출")).toBe("leave:outing:reward");
    expect(key("포상 외출")).toBe("leave:outing:reward");
    expect(key("신병위로외박")).toBe("leave:overnight");
    // 근무·출장
    for (const t of ["오전 당직", "당직"]) expect(key(t)).toBe("duty:duty");
    for (const t of ["식기", "식기근무", "식기 당번", "배식 근무"]) expect(key(t)).toBe("duty:mess_duty");
    for (const t of ["DCC 출장", "K17 출장", "출장", "UFS 출장"]) expect(key(t)).toBe("duty:business_trip");
    // 휴가 일수를 쓰지 않는 쉬는 날·준비 일정은 일반
    for (const t of [
      "전투휴무",
      "전투휴무(육)",
      "오후 휴무",
      "정훈실 휴무",
      "워라벨",
      "워라벨데이",
      "근취",
      "미출근",
      "외출증 신청",
      "외출증 뽑기",
      "출장 준비",
      "근무복 채촌",
    ]) {
      expect(key(t)).toBe("general");
    }
  });

  it("falls back to description, then general", () => {
    expect(key("부대 일정", "체력 측정 있음")).toBe("exam:physical");
    expect(classifyText("친구 생일").value).toEqual({ kind: "general" });
    expect(classifyText("친구 생일").keyword).toBeNull();
  });

  it("round-trips keys and rejects unknown ones", () => {
    expect(classFromKey("duty:overtime")).toEqual({ kind: "duty", dutyKind: "overtime" });
    expect(classFromKey("leave:nope")).toEqual({ kind: "general" });
    expect(classFromKey("leave:outing:nope")).toEqual({ kind: "general" });
    for (const k of ["leave:annual", "leave:overnight", "leave:outing:regular", "leave:outing:weekday", "leave:outing:reward"]) {
      expect(classKey(classFromKey(k))).toBe(k);
    }
    expect(classFromKey("leave:outing:reward")).toEqual({ kind: "leave", leaveType: "outing", subType: "reward" });
    expect(classFromKey("leave:reward")).toEqual({ kind: "leave", leaveType: "reward", subType: null });
  });
});

describe("planImport", () => {
  const cal = parseIcs(TIMETREE_ICS);
  const settings = createServiceSettings("2026-01-15");
  let n = 0;
  const opts = {
    source: "timetree" as const,
    userId: "local",
    settings,
    today: "2026-06-01",
    now: "2026-06-01T00:00:00.000Z",
    newId: () => `id-${++n}`,
  };
  const items = cal.events.map((event) => ({ event, cls: classifyText(event.summary, event.description).value }));

  it("creates calendar events and linked domain records", () => {
    n = 0;
    const { changes, summary } = planImport(EMPTY_RECORDS, items, opts);
    expect(summary).toEqual({ added: 5, updated: 0, leaves: 2, duties: 1, exams: 1, general: 1 });
    expect(changes.upsert.calendarEvents).toHaveLength(5);

    const annual = changes.upsert.leaves.find((l) => l.type === "annual")!;
    expect(annual).toMatchObject({ startDate: "2026-05-12", endDate: "2026-05-14", days: 3, status: "used", direction: "used" });
    const outing = changes.upsert.leaves.find((l) => l.type === "outing")!;
    expect(outing).toMatchObject({ days: null, hours: 4, status: "approved", subType: "regular" });

    expect(changes.upsert.duties[0]).toMatchObject({ kind: "duty", minutes: 480, location: "생활관" });
    // 2026-06-15: 일병(2026-04-01, 15일 입대라 1월은 빼고 세요) → 다음은 상병
    expect(changes.upsert.promotionExams[0]).toMatchObject({
      subject: "marksmanship",
      targetRank: "corporal",
      takenOn: "2026-06-15",
      grade: "special",
      passed: true,
    });

    const ev = changes.upsert.calendarEvents.find((e) => e.externalUid === "tt-annual-1")!;
    expect(ev).toMatchObject({ source: "timetree", category: "leave", linkedTable: "leaves", linkedId: annual.id });
    const weekly = changes.upsert.calendarEvents.find((e) => e.externalUid === "tt-weekly-1")!;
    expect(weekly).toMatchObject({ category: "personal", linkedTable: null, recurrenceRule: "FREQ=WEEKLY;BYDAY=MO,WE;COUNT=4" });
  });

  it("keeps outing sub kinds (포상외출·평일외출) from the class key", () => {
    n = 0;
    const outingEvent = items.find((it) => it.event.summary === "외출")!.event;
    const { changes } = planImport(
      EMPTY_RECORDS,
      [
        { event: { ...outingEvent, uid: "o-reward", summary: "포상외출" }, cls: classFromKey("leave:outing:reward") },
        { event: { ...outingEvent, uid: "o-weekday", summary: "평일외출" }, cls: classifyText("평일외출").value },
      ],
      opts,
    );
    expect(changes.upsert.leaves.map((l) => [l.type, l.subType])).toEqual([
      ["outing", "reward"],
      ["outing", "weekday"],
    ]);
  });

  it("updates instead of duplicating on re-import and drops records when class changes", () => {
    n = 0;
    const first = planImport(EMPTY_RECORDS, items, opts);
    const records = applyChanges(EMPTY_RECORDS, first.changes);
    const annualEvent = records.calendarEvents.find((e) => e.externalUid === "tt-annual-1")!;

    const changed = items.map((it) =>
      it.event.uid === "tt-annual-1" ? { ...it, cls: { kind: "general" as const } } : it,
    );
    const second = planImport(records, changed, { ...opts, now: "2026-06-02T00:00:00.000Z" });
    expect(second.summary.added).toBe(0);
    expect(second.summary.updated).toBe(5);
    expect(second.changes.remove.leaves).toEqual([annualEvent.linkedId]);

    const after = applyChanges(records, second.changes);
    expect(after.calendarEvents).toHaveLength(5);
    expect(after.leaves).toHaveLength(1);
    const updated = after.calendarEvents.find((e) => e.id === annualEvent.id)!;
    expect(updated).toMatchObject({ linkedTable: null, category: "personal", createdAt: annualEvent.createdAt });
    // 같은 분류로 다시 가져오면 연결 기록 id를 재사용해요
    const duty = after.calendarEvents.find((e) => e.externalUid === "tt-duty-1")!;
    expect(after.duties.map((d) => d.id)).toEqual([duty.linkedId]);
  });

  it("deletes linked records with the event", () => {
    n = 0;
    const records = applyChanges(EMPTY_RECORDS, planImport(EMPTY_RECORDS, items, opts).changes);
    const ev = records.calendarEvents.find((e) => e.externalUid === "tt-duty-1")!;
    const after = applyChanges(records, deleteEventChanges(records, ev.id));
    expect(after.calendarEvents).toHaveLength(4);
    expect(after.duties).toHaveLength(0);
  });
});

describe("helpers", () => {
  it("detects grades", () => {
    expect(detectGrade("체력 1급")).toBe("first");
    expect(detectGrade("사격 불합격")).toBe("fail");
    expect(detectGrade("화생방")).toBeNull();
  });

  it("finds exam target rank from the schedule", () => {
    const s = createServiceSettings("2026-01-15");
    expect(examTargetRank("2026-02-10", s)).toBe("private_first_class");
    expect(examTargetRank("2027-05-01", s)).toBe("sergeant");
    expect(examTargetRank("2026-02-10", null)).toBe("private_first_class");
  });
});

describe("guessDutyKind", () => {
  it("식기는 당직이 아니라 식기로 추정해요", () => {
    expect(guessDutyKind("아침 식기")).toBe("mess_duty");
    expect(guessDutyKind("식기근무")).toBe("mess_duty");
    expect(guessDutyKind("불침번")).toBe("duty");
    expect(guessDutyKind("면회")).toBeNull();
  });
});
