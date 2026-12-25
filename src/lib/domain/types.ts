/**
 * 밀리로그 전체 도메인 타입.
 * `supabase/migrations/0001_init.sql` 테이블과 1:1로 맞춰요 (snake_case 컬럼 → camelCase 필드).
 */
import type { ISODate, PromotionRank, RankMonths } from "@/lib/military";

/** ISO 8601 날짜+시간 (timestamptz) */
export type ISODateTime = string;
export type UUID = string;

/** 상벌심의 회차 (매달 1차 · 2차) */
export type BoardRound = 1 | 2;

interface Row {
  id: UUID;
  userId: UUID;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

// 1. 복무 프로필 ---------------------------------------------------------------

export interface ServiceProfile {
  userId: UUID;
  nickname: string | null;
  /** 군종. 1차는 육군만 */
  branch: "army";
  enlistmentDate: ISODate;
  /** 복무기간(개월), 기본 18 */
  serviceMonths: number;
  rankMonths: RankMonths;
  /** 계급별 진급 단축 개월 (0~2) */
  earlyPromotion: Partial<Record<PromotionRank, number>>;
  /** 직접 지정한 진급일 */
  customPromotionDates: Partial<Record<PromotionRank, ISODate>>;
  /** 소속 부대 (선택) */
  unitName: string | null;
  /** .ics 구독 URL 비밀 토큰 (`/api/calendar/feed.ics?token=…`). 재발급하면 예전 URL은 끊겨요 */
  icsFeedToken: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
}

// 2. 출타 ---------------------------------------------------------------------

export type LeaveType =
  | "annual" // 연가
  | "consolation" // 위로
  | "reward" // 포상
  | "petition" // 청원
  | "outing" // 외출
  | "overnight" // 외박
  | "other";

export const LEAVE_TYPE_LABELS: Record<LeaveType, string> = {
  annual: "연가",
  consolation: "위로",
  reward: "포상",
  petition: "청원",
  outing: "외출",
  overnight: "외박",
  other: "기타",
};

export type LeaveStatus = "planned" | "approved" | "used" | "cancelled";

/**
 * 출타 세부 구분
 * - 외출: regular(정기외출 · 토/일 · 월 1회 · 같은 달 정기외박과 병행 불가), weekday(평일외출 · 월 2회),
 *   reward(포상외출 · 한도·요일 제한 없음, 휴가 일수에서 빼지 않아요)
 * - 외박: regular(정기외박 · 분기 1회), other(기타 외박)
 * - 위로: recruit(신병위로), unit(근무지 위로 · 보통 6일), other(기타 위로)
 * DB `sub_type`은 check 없는 text라 새 값(reward)도 그대로 저장돼요.
 */
export type LeaveSubType = "regular" | "weekday" | "recruit" | "unit" | "reward" | "other";

export const LEAVE_SUB_TYPE_LABELS: Record<LeaveSubType, string> = {
  regular: "정기",
  weekday: "평일",
  recruit: "신병위로",
  unit: "근무지 위로",
  reward: "포상",
  other: "기타",
};

/**
 * 출타 대분류: 휴가(연가·위로·포상·외박 + 예전 청원·기타) / 외출(정기·평일·포상).
 * 저장 구조(type·subType)는 그대로고, 화면·집계에서 이 2단계로 묶어 보여줘요.
 */
export type LeaveCategory = "vacation" | "outing";

export const LEAVE_CATEGORY_LABELS: Record<LeaveCategory, string> = {
  vacation: "휴가",
  outing: "외출",
};

export type OutingKind = "regular" | "weekday" | "reward";
export type VacationKind = "annual" | "consolation" | "reward" | "overnight" | "petition" | "other";
/** 세부 종류 키: 휴가는 type 그대로, 외출은 `outing:정기|평일|포상` */
export type LeaveKind = VacationKind | `outing:${OutingKind}`;

/** 휴가 안 기본 세부 종류 */
export const VACATION_KINDS = ["annual", "consolation", "reward", "overnight"] as const satisfies readonly VacationKind[];
/** 예전 데이터 호환용 휴가 종류 (기록이 있을 때만 보여요) */
export const LEGACY_VACATION_KINDS = ["petition", "other"] as const satisfies readonly VacationKind[];
export const OUTING_KINDS = ["regular", "weekday", "reward"] as const satisfies readonly OutingKind[];

/** 대분류 안에서 쓰는 짧은 이름 (칩·선택지) */
export const LEAVE_KIND_LABELS: Record<LeaveKind, string> = {
  annual: "연가",
  consolation: "위로",
  reward: "포상",
  overnight: "외박",
  petition: "청원",
  other: "기타",
  "outing:regular": "정기",
  "outing:weekday": "평일",
  "outing:reward": "포상",
};

/** 대분류 없이 혼자 쓸 때 이름 (포상휴가·포상외출을 헷갈리지 않게) */
export const LEAVE_KIND_FULL_LABELS: Record<LeaveKind, string> = {
  annual: "연가",
  consolation: "위로휴가",
  reward: "포상휴가",
  overnight: "외박",
  petition: "청원휴가",
  other: "기타휴가",
  "outing:regular": "정기외출",
  "outing:weekday": "평일외출",
  "outing:reward": "포상외출",
};

export function leaveCategoryOf(type: LeaveType): LeaveCategory {
  return type === "outing" ? "outing" : "vacation";
}

/** 외출 세부: 예전 데이터(subType 없음·기타)는 정기외출로 봐요 */
export function outingKindOf(subType: LeaveSubType | null | undefined): OutingKind {
  return subType === "weekday" || subType === "reward" ? subType : "regular";
}

export function leaveKindOf(l: { type: LeaveType; subType?: LeaveSubType | null }): LeaveKind {
  return l.type === "outing" ? `outing:${outingKindOf(l.subType)}` : l.type;
}

export function leaveKindCategory(kind: LeaveKind): LeaveCategory {
  return kind.startsWith("outing:") ? "outing" : "vacation";
}

export function isLeaveKind(v: string): v is LeaveKind {
  return v in LEAVE_KIND_LABELS;
}

/** 세부 종류 → 저장할 type·subType (외박은 기본 정기외박) */
export function leaveKindParts(kind: LeaveKind): { type: LeaveType; subType: LeaveSubType | null } {
  if (kind.startsWith("outing:")) return { type: "outing", subType: kind.slice(7) as OutingKind };
  if (kind === "overnight") return { type: "overnight", subType: "regular" };
  return { type: kind as VacationKind, subType: null };
}

/** 출타 기록. 휴가는 일수, 외출은 시간 단위로 써요. */
export interface Leave extends Row {
  type: LeaveType;
  /** 세부 구분 (정기외박·정기외출·평일외출·근무지위로 등) */
  subType?: LeaveSubType | null;
  status: LeaveStatus;
  /** 받은 휴가(부여)인지, 쓴 휴가(사용)인지 */
  direction: "granted" | "used";
  days: number | null;
  hours: number | null;
  startDate: ISODate | null;
  endDate: ISODate | null;
  /** 포상휴가가 상점 전환으로 생긴 경우 연결 */
  meritConversionId: UUID | null;
  /** 상벌심의 월 (YYYY-MM) */
  boardMonth?: string | null;
  /** 상벌심의 차수 (매달 1차·2차) */
  boardRound?: BoardRound | null;
  /** 포상휴가 유효기간(6개월) 만료일 */
  expiresOn?: ISODate | null;
  /** 위로휴가 부여 당시 계급 (해당 계급 내 사용 원칙) */
  grantedRank?: import("@/lib/military").Rank | null;
  /** 사용한 부여 항목(포상·위로·청원 등) ID */
  grantId?: UUID | null;
  reason: string | null;
  memo: string | null;
}

// 3. 상점 ---------------------------------------------------------------------

export type MeritKind = "earn" | "deduct" | "convert";

/** 상점 내역. 전환(convert)은 상점 10점 → 포상휴가 1일 */
export interface MeritPoint extends Row {
  kind: MeritKind;
  /** 적립 +, 차감·전환 - */
  points: number;
  occurredOn: ISODate;
  /** 상벌심의 월 (YYYY-MM) */
  boardMonth?: string | null;
  /** 상벌심의 차수 (매달 1차·2차) */
  boardRound?: BoardRound | null;
  /** 상점 유효기간(6개월) 만료일 */
  expiresOn?: ISODate | null;
  reason: string | null;
  /** convert일 때 생긴 포상휴가 일수 */
  convertedLeaveDays: number | null;
  memo: string | null;
  /**
   * 계획(예정) 상·벌점: 아직 받지 않았지만 계획에 넣어 둔 것. 잔액에는 안 들어가고 예상 잔액에만 들어가요.
   * DB `planned` (마이그레이션 0008). 없으면 확정.
   */
  planned?: boolean;
}

export const MERIT_POINTS_PER_REWARD_LEAVE_DAY = 10;

// 4. 근무 · 출장 · 초과근무 -----------------------------------------------------

export type DutyKind =
  | "duty" // 당직·불침번·경계근무 등
  | "mess_duty" // 식기근무
  | "business_trip" // 출장
  | "overtime"; // 초과근무

export interface Duty extends Row {
  kind: DutyKind;
  /** 예: 당직병, 불침번, CCTV, 위병소 */
  title: string;
  startAt: ISODateTime;
  endAt: ISODateTime | null;
  /** 초과근무 등 집계용 시간(분) */
  minutes: number | null;
  location: string | null;
  memo: string | null;
}

// 5. 진급시험 -----------------------------------------------------------------

export type ExamSubject =
  | "marksmanship" // 사격
  | "physical" // 체력
  | "cbrn" // 화생방
  | "first_aid" // 구급법
  | "mental_readiness" // 정신전력
  | "conduct"; // 소대장 평가(평소행실) — 시험이 아닌 평가 항목 (마이그레이션 0009)

export const EXAM_SUBJECT_LABELS: Record<ExamSubject, string> = {
  marksmanship: "사격",
  physical: "체력",
  cbrn: "화생방",
  first_aid: "구급법",
  mental_readiness: "정신전력",
  conduct: "소대장 평가(평소행실)",
};

/** 체력 세부 점수 (달리기 7 · 윗몸일으키기 4 · 팔굽혀펴기 4) */
export interface PhysicalScoreDetails {
  run?: number | null;
  situp?: number | null;
  pushup?: number | null;
}

export type ExamGrade = "special" | "first" | "second" | "third" | "fail";

export const EXAM_GRADE_LABELS: Record<ExamGrade, string> = {
  special: "특급",
  first: "1급",
  second: "2급",
  third: "3급",
  fail: "불합격",
};

export interface PromotionExam extends Row {
  subject: ExamSubject;
  /** 어느 진급을 위한 시험인지 */
  targetRank: PromotionRank;
  takenOn: ISODate | null;
  grade: ExamGrade | null;
  passed: boolean | null;
  /** 진급 평가 점수 (과목 배점 안의 점수. 체력은 세부 점수 합) */
  score: number | null;
  memo: string | null;
  /** 체력 세부 점수. DB `details` jsonb (마이그레이션 0009) */
  details?: PhysicalScoreDetails | null;
  /** 항목 이름을 바꿔 쓸 때 (소대장 평가 등). DB `title` (마이그레이션 0009) */
  title?: string | null;
}

// 6. 캘린더 -------------------------------------------------------------------

export type CalendarSource = "mililog" | "timetree" | "ics_import";
/** `rest` = 전투휴무 (출근하지 않는 날. 휴가 일수를 쓰지 않고 근무 통계에도 안 들어가요) */
export type CalendarCategory = "personal" | "leave" | "duty" | "exam" | "promotion" | "rest" | "other";

export interface CalendarEvent extends Row {
  title: string;
  description: string | null;
  location: string | null;
  allDay: boolean;
  startAt: ISODateTime;
  endAt: ISODateTime | null;
  /** RFC 5545 RRULE */
  recurrenceRule: string | null;
  /** 반복에서 뺀 회차 시작 시각 (.ics EXDATE). DB `recurrence_exdates` */
  exdates?: ISODateTime[];
  category: CalendarCategory;
  /** 출타·근무·시험 등 다른 레코드에서 생긴 일정이면 연결 */
  linkedTable: "leaves" | "duties" | "promotion_exams" | null;
  linkedId: UUID | null;
  source: CalendarSource;
  /** 외부 일정의 UID (.ics UID). 임포트 중복 방지 */
  externalUid: string | null;
  /** 외부 원본 수정 시각 (.ics LAST-MODIFIED) */
  externalUpdatedAt: ISODateTime | null;
  /** .ics 내보내기에 포함할지 */
  exportToIcs: boolean;
}

/** .ics 구독 URL 토큰 (TimeTree·구글 캘린더 구독용) */
export interface CalendarFeed extends Row {
  token: string;
  name: string;
  includeCategories: CalendarCategory[];
  revokedAt: ISODateTime | null;
}
