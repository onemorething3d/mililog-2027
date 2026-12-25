/**
 * 가져온 일정 제목·설명으로 밀리로그 분류를 추천해요.
 * 추천일 뿐이고, 사용자가 미리보기에서 확인·수정한 뒤 저장해요.
 */
import {
  EXAM_SUBJECT_LABELS,
  LEAVE_CATEGORY_LABELS,
  LEAVE_KIND_LABELS,
  LEGACY_VACATION_KINDS,
  OUTING_KINDS,
  VACATION_KINDS,
  isLeaveKind,
  leaveKindCategory,
  leaveKindOf,
  leaveKindParts,
  type CalendarCategory,
  type CalendarEvent,
  type DutyKind,
  type ExamSubject,
  type LeaveKind,
  type LeaveSubType,
  type LeaveType,
} from "@/lib/domain/types";

export type ImportClass =
  | { kind: "leave"; leaveType: LeaveType; subType?: LeaveSubType | null }
  | { kind: "duty"; dutyKind: DutyKind }
  | { kind: "exam"; subject: ExamSubject }
  | { kind: "general" };

/** select 값으로 쓰는 문자열 키: `leave:annual`, `leave:outing:weekday`, `duty:overtime`, `exam:physical`, `general` */
export type ImportClassKey = "general" | `leave:${LeaveKind}` | `duty:${DutyKind}` | `exam:${ExamSubject}`;

export interface Classification {
  value: ImportClass;
  /** 근거가 된 키워드 (없으면 null) */
  keyword: string | null;
}

export const DUTY_KIND_LABELS: Record<DutyKind, string> = {
  duty: "당직",
  mess_duty: "식기",
  business_trip: "출장",
  overtime: "초과근무",
};

interface Rule {
  re: RegExp;
  value: ImportClass;
}

const GENERAL: ImportClass = { kind: "general" };

// 순서가 중요해요: 먼저 맞는 규칙이 이겨요.
const RULES: Rule[] = [
  // 준비·서류 일정은 출타·근무 자체가 아니에요 (외출증 신청, 출장 준비, 근무복 채촌)
  { re: /외출증|외박증|휴가증|출장\s*준비|근무복/, value: GENERAL },
  // 근무 중 "초과근무"·"출장"은 "근무"보다 먼저
  { re: /초과\s*근무|연장\s*근무|야간\s*근무수당|야근/, value: { kind: "duty", dutyKind: "overtime" } },
  { re: /출장/, value: { kind: "duty", dutyKind: "business_trip" } },
  { re: /식기\s*(근무|당번)?|식당\s*근무|배식\s*(근무|당번)/, value: { kind: "duty", dutyKind: "mess_duty" } },
  // 출타: 외출·외박은 포상·위로보다 먼저 (포상외출·신병위로외박이 휴가 일수를 깎지 않게)
  { re: /외박/, value: { kind: "leave", leaveType: "overnight", subType: "regular" } },
  { re: /포상\s*외출/, value: { kind: "leave", leaveType: "outing", subType: "reward" } },
  { re: /평일\s*외출/, value: { kind: "leave", leaveType: "outing", subType: "weekday" } },
  { re: /외출/, value: { kind: "leave", leaveType: "outing", subType: "regular" } },
  { re: /포상\s*(휴가)?/, value: { kind: "leave", leaveType: "reward" } },
  { re: /위로\s*(휴가)?/, value: { kind: "leave", leaveType: "consolation" } },
  { re: /청원\s*(휴가)?/, value: { kind: "leave", leaveType: "petition" } },
  { re: /연가|정기\s*휴가/, value: { kind: "leave", leaveType: "annual" } },
  { re: /휴가/, value: { kind: "leave", leaveType: "annual" } },
  // 진급시험 과목
  { re: /화생방/, value: { kind: "exam", subject: "cbrn" } },
  { re: /구급법|응급\s*처치|심폐\s*소생/, value: { kind: "exam", subject: "first_aid" } },
  { re: /정신\s*전력/, value: { kind: "exam", subject: "mental_readiness" } },
  { re: /사격|영점/, value: { kind: "exam", subject: "marksmanship" } },
  { re: /체력\s*(측정|검정|평가|시험)?|뜀걸음|팔굽혀|윗몸/, value: { kind: "exam", subject: "physical" } },
  // 쉬는 날이지만 휴가 일수를 쓰지 않아요 (전투휴무, 휴무, 워라밸 데이, 근무취침, 미출근)
  { re: /휴무|워라[벨밸]|근취|근무\s*취침|미출근/, value: GENERAL },
  // 근무
  {
    re: /당직|불침번|경계\s*근무|위병|초병|상황\s*근무|CCTV|무기고|탄약고|근무/i,
    value: { kind: "duty", dutyKind: "duty" },
  },
];

export function classifyText(title: string, description?: string | null): Classification {
  // 제목을 먼저 보고, 제목으로 못 정하면 설명까지 봐요.
  for (const text of [title, `${title} ${description ?? ""}`]) {
    for (const rule of RULES) {
      const m = rule.re.exec(text);
      if (m) return { value: rule.value, keyword: m[0].trim() };
    }
  }
  return { value: { kind: "general" }, keyword: null };
}

/** 제목·메모로 근무 종류를 추정해요 (근무로 분류되지 않으면 null) */
export function guessDutyKind(title: string, description?: string | null): DutyKind | null {
  const c = classifyText(title, description).value;
  return c.kind === "duty" ? c.dutyKind : null;
}

export function classKey(c: ImportClass): ImportClassKey {
  switch (c.kind) {
    case "leave":
      return `leave:${leaveKindOf({ type: c.leaveType, subType: c.subType })}`;
    case "duty":
      return `duty:${c.dutyKind}`;
    case "exam":
      return `exam:${c.subject}`;
    default:
      return "general";
  }
}

export function classFromKey(key: string): ImportClass {
  const [kind, ...rest] = key.split(":");
  const sub = rest.join(":");
  if (kind === "leave" && isLeaveKind(sub)) {
    const { type, subType } = leaveKindParts(sub);
    return { kind, leaveType: type, subType };
  }
  if (kind === "duty" && sub && sub in DUTY_KIND_LABELS) return { kind, dutyKind: sub as DutyKind };
  if (kind === "exam" && sub && sub in EXAM_SUBJECT_LABELS) return { kind, subject: sub as ExamSubject };
  return { kind: "general" };
}

export function classLabel(c: ImportClass): string {
  switch (c.kind) {
    case "leave":
      return leaveKindLabel(leaveKindOf({ type: c.leaveType, subType: c.subType }));
    case "duty":
      return DUTY_KIND_LABELS[c.dutyKind];
    case "exam":
      return `진급시험 · ${EXAM_SUBJECT_LABELS[c.subject]}`;
    default:
      return "일반 일정";
  }
}

/** "휴가 · 연가", "외출 · 포상"처럼 대분류를 붙인 이름 */
export function leaveKindLabel(kind: LeaveKind): string {
  return `${LEAVE_CATEGORY_LABELS[leaveKindCategory(kind)]} · ${LEAVE_KIND_LABELS[kind]}`;
}

/** 전투휴무(출근 안 하는 날) 제목 */
export const COMBAT_REST_RE = /전투\s*휴무/;

/** 군대 쉬는 날 일정 제목 (휴무·전투휴무·미출근) */
export const MILITARY_REST_RE = /휴무|미출근/;

/**
 * 화면(캘린더·홈 타임라인)에 남기는 군대 일정인지.
 * 출타·근무·시험 기록에서 생긴 일정, 출타·근무·시험·복무·전투휴무 분류, 제목이 휴무·미출근인 일정만 남기고
 * 개인·기타 일정은 보여 주지 않아요(저장된 기록은 지우지 않아요).
 */
export function isMilitaryCalendarEvent(e: Pick<CalendarEvent, "category" | "linkedTable" | "title">): boolean {
  if (e.linkedTable) return true;
  if (e.category !== "personal" && e.category !== "other") return true;
  return MILITARY_REST_RE.test(e.title);
}

/** 분류 → 캘린더 분류. 일반 일정 중 제목이 전투휴무면 `rest` */
export function classCategory(c: ImportClass, title?: string): CalendarCategory {
  if (c.kind !== "general") return c.kind;
  return title && COMBAT_REST_RE.test(title) ? "rest" : "personal";
}

/** 미리보기 select용 선택지 (그룹별) */
export const IMPORT_CLASS_OPTIONS: { group: string; options: { key: ImportClassKey; label: string }[] }[] = [
  { group: "일반", options: [{ key: "general", label: "일반 일정" }] },
  {
    group: "휴가",
    options: [...VACATION_KINDS, ...LEGACY_VACATION_KINDS].map((k) => ({ key: `leave:${k}` as const, label: leaveKindLabel(k) })),
  },
  {
    group: "외출",
    options: OUTING_KINDS.map((k) => ({ key: `leave:outing:${k}` as const, label: leaveKindLabel(`outing:${k}`) })),
  },
  {
    group: "근무",
    options: (["duty", "mess_duty", "business_trip", "overtime"] as const).map((k) => ({
      key: `duty:${k}` as const,
      label: DUTY_KIND_LABELS[k],
    })),
  },
  {
    group: "진급시험",
    options: (["marksmanship", "physical", "cbrn", "first_aid", "mental_readiness"] as const).map((s) => ({
      key: `exam:${s}` as const,
      label: `진급시험 · ${EXAM_SUBJECT_LABELS[s]}`,
    })),
  },
];
