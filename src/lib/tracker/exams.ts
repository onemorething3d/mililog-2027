/**
 * 진급 평가 점수제 (100점 만점).
 *
 * - 정신전력 5 · 사격 20 · 체력 15(달리기 7 · 윗몸일으키기 4 · 팔굽혀펴기 4) · 화생방 15 · 구급법 15 · 소대장 평가(평소행실) 30
 * - 이병 → 일병: 자동진급 / 일병 → 상병: 60점 이상 / 상병 → 병장: 70점 이상
 * - 조기진급: 상병·병장 모두 80점 이상이면 신청할 수 있어요(선발은 소수라 "가능"일 뿐 확정이 아니에요).
 *   실제로 조기진급했는지는 설정의 `earlyPromotion`(단축 개월)으로 기록해요.
 * - 항목마다 대상 계급별로 가장 최근 기록 하나의 점수를 더해요.
 * - 예전 기록(등급·원점수만 있는 것)은 점수가 배점 밖이면 "점수 입력 필요"로 보고 합계에 넣지 않아요.
 */
import { addDays, type ISODate, type PromotionRank, type ServiceSettings } from "@/lib/military";
import { EXAM_SUBJECT_LABELS, type ExamGrade, type ExamSubject, type PhysicalScoreDetails, type PromotionExam } from "@/lib/domain/types";
import { emptyChanges, type MililogRecords, type RecordChanges } from "@/lib/calendar/records";
import { kstMidnightISO } from "@/lib/calendar/time";
import {
  linkedEvents,
  removeWithLinked,
  round1,
  syncLinkedEvent,
  type LinkEventOptions,
  type LinkedEventPatch,
  type RowMeta,
} from "./common";

/** 평가 항목 (화면 순서) */
export const EXAM_SUBJECTS: readonly ExamSubject[] = ["marksmanship", "physical", "cbrn", "first_aid", "mental_readiness", "conduct"];

/** 날짜를 정해 치르는 시험 과목 (캘린더 연동·가져오기 대상). 소대장 평가는 빠져요 */
export const TEST_SUBJECTS: readonly ExamSubject[] = ["marksmanship", "physical", "cbrn", "first_aid", "mental_readiness"];

export const EXAM_MAX_POINTS: Record<ExamSubject, number> = {
  marksmanship: 20,
  physical: 15,
  cbrn: 15,
  first_aid: 15,
  mental_readiness: 5,
  conduct: 30,
};

export const EXAM_TOTAL_POINTS = 100;

export const PHYSICAL_PARTS: readonly { key: keyof PhysicalScoreDetails; label: string; max: number }[] = [
  { key: "run", label: "달리기", max: 7 },
  { key: "situp", label: "윗몸일으키기", max: 4 },
  { key: "pushup", label: "팔굽혀펴기", max: 4 },
];

/** 진급 평가 대상 계급 (이병 → 일병은 자동진급) */
export const EXAM_RANKS: readonly PromotionRank[] = ["corporal", "sergeant"];

/** 진급 기준 점수. null = 자동진급(평가 없음) */
export const PROMOTION_PASS_SCORE: Record<PromotionRank, number | null> = {
  private_first_class: null,
  corporal: 60,
  sergeant: 70,
};

/** 조기진급 신청 최소 점수 (상병·병장 진급). 넘으면 신청 자격만 생겨요 */
export const EARLY_PROMOTION_SCORE: Partial<Record<PromotionRank, number>> = { corporal: 80, sergeant: 80 };

/** "조기진급 완료"를 체크할 때 기본으로 넣는 단축 개월 수 */
export const DEFAULT_EARLY_PROMOTION_MONTHS = 1;

/** 그 계급 진급을 조기진급으로 마쳤는지 (= 설정에 단축 개월이 들어 있는지) */
export function isEarlyPromotionDone(settings: Pick<ServiceSettings, "earlyPromotion"> | null | undefined, rank: PromotionRank): boolean {
  return (settings?.earlyPromotion[rank] ?? 0) > 0;
}

/**
 * "조기진급 완료" 체크를 설정에 반영해요.
 * 체크하면 단축 개월(이미 있으면 그대로, 없으면 1개월)을 넣고, 끄면 그 계급 단축을 지워요.
 * 진급일 계산(`buildPromotionSchedule`)과 동기화는 기존 `earlyPromotion` 그대로 따라가요.
 */
export function withEarlyPromotionDone(
  settings: ServiceSettings,
  rank: PromotionRank,
  done: boolean,
  months: number = DEFAULT_EARLY_PROMOTION_MONTHS,
): ServiceSettings {
  const earlyPromotion = { ...settings.earlyPromotion };
  if (done) earlyPromotion[rank] = earlyPromotion[rank] && earlyPromotion[rank] > 0 ? earlyPromotion[rank] : months;
  else delete earlyPromotion[rank];
  return { ...settings, earlyPromotion };
}

/** @deprecated 예전 등급 기준. 등급은 참고용으로만 보여줘요 */
export const EARLY_PROMOTION_GRADES: readonly ExamGrade[] = ["special", "first"];

export type ExamStatus = "scored" | "needs_score" | "pending";

export const EXAM_STATUS_LABELS: Record<ExamStatus, string> = {
  scored: "점수 입력",
  needs_score: "점수 필요",
  pending: "미입력",
};

/** 항목 이름: 직접 바꾼 이름(title)이 있으면 그것 */
export function subjectLabel(subject: ExamSubject, exam?: Pick<PromotionExam, "title"> | null): string {
  return exam?.title?.trim() || EXAM_SUBJECT_LABELS[subject];
}

const clamp = (n: number, max: number) => Math.min(max, Math.max(0, n));

/** 체력 세부 점수 합 (하나도 없으면 null) */
export function physicalTotal(details: PhysicalScoreDetails | null | undefined): number | null {
  if (!details) return null;
  let any = false;
  let sum = 0;
  for (const part of PHYSICAL_PARTS) {
    const v = details[part.key];
    if (typeof v === "number" && Number.isFinite(v)) {
      any = true;
      sum += clamp(v, part.max);
    }
  }
  return any ? round1(sum) : null;
}

/** 기록의 평가 점수 (배점 안). 없거나 배점 밖(예전 원점수)이면 null */
export function examPoints(exam: Pick<PromotionExam, "subject" | "score" | "details"> | undefined): number | null {
  if (!exam) return null;
  if (exam.subject === "physical") {
    const fromParts = physicalTotal(exam.details);
    if (fromParts !== null) return fromParts;
  }
  const max = EXAM_MAX_POINTS[exam.subject];
  if (exam.score === null || exam.score === undefined || !Number.isFinite(exam.score)) return null;
  return exam.score >= 0 && exam.score <= max ? exam.score : null;
}

export function examStatus(exam: PromotionExam | undefined): ExamStatus {
  if (!exam) return "pending";
  return examPoints(exam) === null ? "needs_score" : "scored";
}

/** 과목·대상 계급의 가장 최근 기록 (응시일 → 수정 시각 순) */
export function latestExam(exams: PromotionExam[], subject: ExamSubject, targetRank: PromotionRank): PromotionExam | undefined {
  let best: PromotionExam | undefined;
  for (const x of exams) {
    if (x.subject !== subject || x.targetRank !== targetRank) continue;
    if (!best) {
      best = x;
      continue;
    }
    const a = x.takenOn ?? "";
    const b = best.takenOn ?? "";
    if (a > b || (a === b && x.updatedAt > best.updatedAt)) best = x;
  }
  return best;
}

export interface SubjectProgress {
  subject: ExamSubject;
  label: string;
  exam: PromotionExam | undefined;
  status: ExamStatus;
  /** 받은 점수 (없으면 null) */
  points: number | null;
  /** 배점 */
  max: number;
}

export interface ExamProgress {
  targetRank: PromotionRank;
  subjects: SubjectProgress[];
  /** 점수를 넣은 항목 수 */
  scoredCount: number;
  total: number;
  /** 합계 점수 (100점 만점) */
  score: number;
  maxScore: number;
  /** 0~100 (= 점수) */
  percent: number;
  /** 이병 → 일병처럼 평가 없이 자동진급 */
  automatic: boolean;
  /** 진급 기준 점수 (자동진급이면 null) */
  passScore: number | null;
  /** 조기진급 기준 점수 (없으면 null) */
  earlyScore: number | null;
  /** 진급 기준 충족 (자동진급이면 true) */
  allPassed: boolean;
  /** 조기진급 신청 가능 (기준 점수 충족). 선발이 확정된 건 아니에요 */
  earlyEligible: boolean;
  /** 진급 기준까지 모자란 점수 */
  pointsToPass: number;
  /** 조기진급 기준까지 모자란 점수 (기준이 없으면 null) */
  pointsToEarly: number | null;
  /** 아직 입력 안 한 항목의 배점 합 (남은 점수로 기준을 넘길 수 있는지 보기용) */
  remainingMax: number;
}

export function summarizeExams(exams: PromotionExam[], targetRank: PromotionRank): ExamProgress {
  const subjects = EXAM_SUBJECTS.map((subject): SubjectProgress => {
    const exam = latestExam(exams, subject, targetRank);
    return {
      subject,
      label: subjectLabel(subject, exam),
      exam,
      status: examStatus(exam),
      points: examPoints(exam),
      max: EXAM_MAX_POINTS[subject],
    };
  });
  const score = round1(subjects.reduce((s, x) => s + (x.points ?? 0), 0));
  const passScore = PROMOTION_PASS_SCORE[targetRank];
  const earlyScore = EARLY_PROMOTION_SCORE[targetRank] ?? null;
  const automatic = passScore === null;
  return {
    targetRank,
    subjects,
    scoredCount: subjects.filter((s) => s.points !== null).length,
    total: subjects.length,
    score,
    maxScore: EXAM_TOTAL_POINTS,
    percent: Math.round(Math.min(100, Math.max(0, (score / EXAM_TOTAL_POINTS) * 100))),
    automatic,
    passScore,
    earlyScore,
    allPassed: automatic || score >= (passScore ?? 0),
    earlyEligible: earlyScore !== null && score >= earlyScore,
    pointsToPass: automatic ? 0 : round1(Math.max(0, (passScore ?? 0) - score)),
    pointsToEarly: earlyScore === null ? null : round1(Math.max(0, earlyScore - score)),
    remainingMax: subjects.filter((s) => s.points === null).reduce((s, x) => s + x.max, 0),
  };
}

export interface ExamInput {
  subject: ExamSubject;
  targetRank: PromotionRank;
  takenOn: ISODate | null;
  grade: ExamGrade | null;
  /** 합격 true, 미달 false, 미응시 null */
  passed: boolean | null;
  score: number | null;
  memo: string | null;
  /** 체력 세부 점수 */
  details?: PhysicalScoreDetails | null;
  /** 바꾼 항목 이름 (소대장 평가 등) */
  title?: string | null;
}

/** 진급시험 캘린더 일정 제목 */
export function examEventTitle(x: Pick<PromotionExam, "subject"> & Partial<Pick<PromotionExam, "title">>): string {
  return x.subject === "conduct" ? subjectLabel(x.subject, x) : `${subjectLabel(x.subject, x)} 진급시험`;
}

/** 응시일이 있으면 연결 일정 내용, 없으면 null */
export function examEventPatch(exam: PromotionExam): LinkedEventPatch | null {
  // 소대장 평가(평소행실)는 날짜를 정해 치르는 시험이 아니라 캘린더에 넣지 않아요.
  if (!exam.takenOn || exam.subject === "conduct") return null;
  return {
    title: examEventTitle(exam),
    allDay: true,
    startAt: kstMidnightISO(exam.takenOn),
    endAt: kstMidnightISO(addDays(exam.takenOn, 1)),
    description: exam.memo,
  };
}

export function saveExamChanges(
  records: MililogRecords,
  input: ExamInput,
  meta: RowMeta,
  id?: string,
  opts: LinkEventOptions = {},
): RecordChanges {
  const changes = emptyChanges();
  const prev = id ? records.promotionExams.find((x) => x.id === id) : undefined;
  const exam: PromotionExam = {
    id: prev?.id ?? meta.newId(),
    userId: prev?.userId ?? meta.userId,
    createdAt: prev?.createdAt ?? meta.now,
    updatedAt: meta.now,
    ...input,
  };
  changes.upsert.promotionExams.push(exam);
  const patch = examEventPatch(exam);
  if (patch) {
    syncLinkedEvent(records, changes, { table: "promotion_exams", id: exam.id, userId: exam.userId, category: "exam" }, patch, meta, opts);
  } else {
    for (const ev of linkedEvents(records, "promotion_exams", exam.id)) changes.remove.calendarEvents.push(ev.id);
  }
  return changes;
}

export function deleteExamChanges(records: MililogRecords, id: string): RecordChanges {
  return removeWithLinked(records, "promotion_exams", "promotionExams", id);
}

/** 등급을 고르면 합격 여부를 맞춰줘요 */
export function passedFromGrade(grade: ExamGrade | null): boolean | null {
  if (!grade) return null;
  return grade !== "fail";
}
