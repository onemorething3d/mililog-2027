"use client";

import { useMemo, useState } from "react";
import { Check, CircleDashed, ListChecks, Target } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { saveSettings } from "@/lib/storage/remote-sync";
import { Card, CardTitle, Column, PageColumns, PageHeader, ProgressBar, formatKoreanDate, SegmentedTabs } from "@/components/common/ui";
import { cn } from "@/lib/utils";
import { examTargetRank } from "@/lib/calendar/import";
import type { MililogRecords } from "@/lib/calendar/records";
import { EXAM_GRADE_LABELS, EXAM_SUBJECT_LABELS, type PhysicalScoreDetails, type PromotionExam } from "@/lib/domain/types";
import { useRecords, useServiceSettings, useToday } from "@/lib/hooks/use-service";
import { rankLabel, type ISODate, type PromotionRank, type ServiceSettings } from "@/lib/military";
import {
  EXAM_MAX_POINTS,
  EXAM_RANKS,
  EXAM_STATUS_LABELS,
  PHYSICAL_PARTS,
  deleteExamChanges,
  isEarlyPromotionDone,
  physicalTotal,
  saveExamChanges,
  withEarlyPromotionDone,
  summarizeExams,
  type ExamProgress,
  type ExamStatus,
  type SubjectProgress,
} from "@/lib/tracker";
import { Badge, Field, FormShell, IconButton, PageSkeleton, num, rowMeta, save } from "./shared";
import { Input } from "@/components/ui/input";
import { confirmDialog } from "@/components/common/confirm";

export function ExamsPage() {
  const records = useRecords();
  const settings = useServiceSettings();
  const today = useToday();
  if (!records || settings === undefined || !today) return <PageSkeleton />;
  return <ExamsView records={records} settings={settings} today={today} />;
}

const STATUS_TONE: Record<ExamStatus, "primary" | "destructive" | "muted"> = {
  scored: "primary",
  needs_score: "destructive",
  pending: "muted",
};

export function ExamsView({ records, settings, today }: { records: MililogRecords; settings: ServiceSettings | null; today: ISODate }) {
  const rawDefault = useMemo(() => examTargetRank(today, settings), [today, settings]);
  const defaultRank: PromotionRank = EXAM_RANKS.includes(rawDefault) ? rawDefault : "corporal";
  const [rank, setRank] = useState<PromotionRank>(defaultRank);
  const progress = useMemo(() => summarizeExams(records.promotionExams, rank), [records.promotionExams, rank]);

  return (
    <div className="space-y-3 lg:space-y-5">
      <PageHeader title="진급 평가" />
      <PageColumns wide>
        <Column sticky>
          <SegmentedTabs
            label="진급 대상 계급"
            value={rank}
            onChange={setRank}
            items={EXAM_RANKS.map((r) => ({
              value: r,
              label: (
                <>
                  {rankLabel(r)} 진급
                  {r === defaultRank && (
                    <>
                      <span aria-hidden="true" className="size-1.5 rounded-full bg-highlight" />
                      <span className="sr-only"> (다음 진급)</span>
                    </>
                  )}
                </>
              ),
            }))}
          />
          <ScoreCard progress={progress} settings={settings} />
        </Column>
        <Column>
          <Card>
            <CardTitle icon={<ListChecks />} help="항목마다 가장 최근 점수를 더해요">
              평가 항목
            </CardTitle>
            <ul className="divide-y divide-border" aria-label="진급 평가 항목">
              {progress.subjects.map((s) => (
                <SubjectRow key={`${rank}-${s.subject}`} item={s} rank={rank} records={records} today={today} />
              ))}
            </ul>
          </Card>
        </Column>
      </PageColumns>
    </div>
  );
}

/** 점수 기준: 문장 대신 짧은 칩으로 (100점 만점 · 일병→상병 60점 · 상병→병장 70점 · 조기진급 신청 80점) */
const EXAM_CRITERIA = [
  { label: "만점", value: 100 },
  { label: "일병→상병", value: 60 },
  { label: "상병→병장", value: 70 },
  { label: "조기진급 신청", value: 80 },
] as const;

function ExamCriteria() {
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1">
      {EXAM_CRITERIA.map((c) => (
        <span key={c.label} className="inline-flex items-baseline gap-1 text-[12px]">
          <span className="text-muted-foreground">{c.label}</span>
          <span className="font-bold text-foreground">{c.value}점</span>
        </span>
      ))}
    </span>
  );
}

function ScoreCard({ progress: p, settings }: { progress: ExamProgress; settings: ServiceSettings | null }) {
  if (p.automatic) {
    return (
      <Card>
        <CardTitle icon={<Target />}>진급 점수</CardTitle>
        <p className="text-[15px] font-bold text-primary">이병 → 일병은 자동진급이에요.</p>
      </Card>
    );
  }
  return (
    <Card>
      <CardTitle
        icon={<Target />}
        help={<ExamCriteria />}
        action={
          <span className="tabular text-[34px] leading-none font-bold tracking-[-0.05em] text-foreground" data-testid="exam-score">
            {p.score}
            <span className="ml-0.5 text-sm font-semibold text-muted-foreground">/ {p.maxScore}점</span>
          </span>
        }
      >
        진급 점수
      </CardTitle>
      <div className="relative">
        <ProgressBar value={p.percent} label="진급 점수" className="h-2" />
        {[p.passScore, p.earlyScore].map(
          (mark) =>
            mark !== null && (
              <span
                key={mark}
                aria-hidden="true"
                className="absolute -top-1.5 h-[18px] w-px bg-foreground"
                style={{ left: `${(mark / p.maxScore) * 100}%` }}
              />
            ),
        )}
      </div>
      <p className="tabular mt-2.5 text-[12.5px] text-faint">
        {p.scoredCount}/{p.total} 입력{p.remainingMax > 0 ? ` · 남은 배점 ${p.remainingMax}점` : ""}
      </p>
      <div className="ledger-grid mt-5 grid-cols-2 border-y border-border text-sm">
        <Requirement
          ok={p.allPassed}
          title={`진급 기준 ${p.passScore}점`}
          status={p.allPassed ? "충족" : "미충족"}
          detail={p.allPassed ? undefined : `${p.pointsToPass}점 더`}
        />
        {p.earlyScore !== null ? (
          <EarlyRequirement progress={p} settings={settings} />
        ) : (
          <div className="min-w-0">
            <p className="text-[12px] font-medium text-faint">조기진급</p>
            <p className="mt-1.5 text-[18px] font-bold tracking-[-0.03em] text-faint">해당 없음</p>
          </div>
        )}
      </div>
      {p.earlyScore !== null && <EarlyDoneToggle rank={p.targetRank} settings={settings} />}
      {!p.allPassed && p.remainingMax > 0 && p.score + p.remainingMax < (p.passScore ?? 0) && (
        <p className="mt-4 border-l-2 border-destructive py-0.5 pl-3 text-xs font-medium text-destructive">
          남은 항목을 다 받아도 {p.score + p.remainingMax}점이라 기준에 못 미쳐요.
        </p>
      )}
    </Card>
  );
}

function Requirement({ ok, title, status, detail }: { ok: boolean; title: string; status: string; detail?: string }) {
  return (
    <div className="min-w-0">
      <p className="flex items-center gap-1.5 text-[12px] font-medium text-faint">
        {ok ? (
          <Check size={14} strokeWidth={2.6} className="text-primary" aria-hidden="true" />
        ) : (
          <CircleDashed size={14} aria-hidden="true" />
        )}
        {title}
      </p>
      <p className={cn("mt-1.5 text-[18px] font-bold tracking-[-0.03em]", ok ? "text-primary" : "text-muted-foreground")}>{status}</p>
      {detail && <p className="tabular truncate text-[12px] text-faint">{detail}</p>}
    </div>
  );
}

/**
 * 조기진급 칸. 80점을 넘겨도 신청 자격일 뿐(선발은 소수)이라 "가능"으로만 보여주고,
 * 실제로 조기진급했다고 체크했을 때만 "완료"로 보여줘요.
 */
function EarlyRequirement({ progress: p, settings }: { progress: ExamProgress; settings: ServiceSettings | null }) {
  const done = isEarlyPromotionDone(settings, p.targetRank);
  const title = `조기진급 ${p.earlyScore}점`;
  if (done) {
    const months = settings?.earlyPromotion[p.targetRank] ?? 0;
    const custom = settings?.customPromotionDates[p.targetRank];
    return <Requirement ok title={title} status="완료" detail={custom ? "지정 진급일" : `${months}개월 단축`} />;
  }
  return (
    <Requirement
      ok={p.earlyEligible}
      title={title}
      status={p.earlyEligible ? "가능" : "미충족"}
      detail={p.earlyEligible ? undefined : `${p.pointsToEarly}점 더`}
    />
  );
}

/** 실제로 조기진급했을 때 직접 체크해요. 설정의 단축 개월로 저장돼 진급일·동기화에 그대로 반영돼요 */
function EarlyDoneToggle({ rank, settings }: { rank: PromotionRank; settings: ServiceSettings | null }) {
  const [saving, setSaving] = useState(false);
  const done = isEarlyPromotionDone(settings, rank);
  const id = `early-done-${rank}`;
  return (
    <div className="mt-4 flex items-start gap-2.5">
      <Checkbox
        id={id}
        checked={done}
        disabled={!settings || saving}
        onCheckedChange={async (v) => {
          if (!settings) return;
          setSaving(true);
          await saveSettings(withEarlyPromotionDone(settings, rank, v === true));
          setSaving(false);
        }}
        className="mt-0.5"
        data-testid="early-done"
      />
      <label htmlFor={id} className="min-w-0 text-[13px]">
        <span className="font-semibold">{rankLabel(rank)} 조기진급 완료</span>
        <span className="block text-[12px] text-faint">
          {settings ? (done ? "단축 개월은 설정에서" : "실제로 조기진급했을 때") : "입대일 설정 필요"}
        </span>
      </label>
    </div>
  );
}

function physicalDetailText(d: PhysicalScoreDetails | null | undefined): string | null {
  if (!d) return null;
  const parts = PHYSICAL_PARTS.filter((p) => typeof d[p.key] === "number").map((p) => `${p.label} ${d[p.key]}`);
  return parts.length ? parts.join(" · ") : null;
}

function SubjectRow({
  item,
  rank,
  records,
  today,
}: {
  item: SubjectProgress;
  rank: PromotionRank;
  records: MililogRecords;
  today: ISODate;
}) {
  const [editing, setEditing] = useState(false);
  const x = item.exam;
  const detail = x
    ? [
        x.takenOn ? formatKoreanDate(x.takenOn) : item.subject === "conduct" ? null : "응시일 없음",
        item.subject === "physical" ? physicalDetailText(x.details) : null,
        item.status === "needs_score" && x.grade ? `예전 등급 ${EXAM_GRADE_LABELS[x.grade]}` : null,
        item.status === "needs_score" && x.score !== null ? `예전 원점수 ${x.score}` : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : "미입력";
  const onDelete = async () => {
    if (!x || !(await confirmDialog(`${item.label} 기록을 지울까요?`))) return;
    await save(deleteExamChanges(records, x.id));
  };
  return (
    <li className="py-3" data-testid={`exam-${item.subject}`}>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[15px] font-semibold">
            <span className="truncate">{item.label}</span>
            {item.status !== "scored" && x && <Badge tone={STATUS_TONE[item.status]}>{EXAM_STATUS_LABELS[item.status]}</Badge>}
          </p>
          {detail && <p className="tabular mt-0.5 truncate text-[12.5px] text-faint">{detail}</p>}
        </div>
        <p className="tabular shrink-0 text-right text-[15px] font-bold">
          <span className={item.points === null ? "text-faint" : "text-foreground"}>{item.points ?? "–"}</span>
          <span className="text-[12px] font-semibold text-muted-foreground"> / {item.max}</span>
        </p>
        <IconButton kind="edit" label={`${item.label} ${x ? "수정" : "기록"}`} onClick={() => setEditing(true)} />
        {x && <IconButton kind="delete" label={`${item.label} 삭제`} onClick={onDelete} />}
      </div>
      <ProgressBar value={item.points === null ? 0 : (item.points / item.max) * 100} className="mt-2.5 h-0.5" />
      {editing && <ExamForm item={item} rank={rank} exam={x} records={records} today={today} onDone={() => setEditing(false)} />}
    </li>
  );
}

const inRange = (n: number | null, max: number) => n !== null && n >= 0 && n <= max;

function ExamForm({
  item,
  rank,
  exam,
  records,
  today,
  onDone,
}: {
  item: SubjectProgress;
  rank: PromotionRank;
  exam: PromotionExam | undefined;
  records: MililogRecords;
  today: ISODate;
  onDone: () => void;
}) {
  const isPhysical = item.subject === "physical";
  const isConduct = item.subject === "conduct";
  const [takenOn, setTakenOn] = useState<string>(exam?.takenOn ?? (isConduct ? "" : today));
  // 예전 원점수(배점 밖)는 새 점수 칸에 넣지 않아요.
  const [score, setScore] = useState(item.points !== null && !isPhysical ? String(item.points) : "");
  const [parts, setParts] = useState<Record<string, string>>(() =>
    Object.fromEntries(PHYSICAL_PARTS.map((p) => [p.key, exam?.details?.[p.key] != null ? String(exam.details[p.key]) : ""])),
  );
  const [title, setTitle] = useState(exam?.title ?? (isConduct ? EXAM_SUBJECT_LABELS.conduct : ""));
  const [memo, setMemo] = useState(exam?.memo ?? "");
  const [saving, setSaving] = useState(false);

  const partNums = PHYSICAL_PARTS.map((p) => ({ ...p, value: num(parts[p.key] ?? "") }));
  const details: PhysicalScoreDetails | null = isPhysical
    ? Object.fromEntries(partNums.filter((p) => p.value !== null).map((p) => [p.key, p.value]))
    : null;
  const partsTotal = physicalTotal(details);
  const scoreNum = isPhysical ? partsTotal : num(score);
  const valid = isPhysical
    ? partNums.every((p) => p.value === null || inRange(p.value, p.max))
    : score.trim() === "" || inRange(scoreNum, item.max);
  const trimmedTitle = title.trim();

  return (
    <FormShell
      label={`${item.label} 점수`}
      valid={valid}
      saving={saving}
      onCancel={onDone}
      onSubmit={async () => {
        setSaving(true);
        await save(
          saveExamChanges(
            records,
            {
              subject: item.subject,
              targetRank: rank,
              takenOn: takenOn || null,
              grade: exam?.grade ?? null,
              passed: exam?.passed ?? null,
              score: scoreNum,
              memo: memo.trim() || null,
              details: isPhysical && details && Object.keys(details).length > 0 ? details : null,
              // 기본 이름과 같으면 따로 저장하지 않아요.
              title: trimmedTitle && trimmedTitle !== EXAM_SUBJECT_LABELS[item.subject] ? trimmedTitle : null,
            },
            await rowMeta(),
            exam?.id,
          ),
        );
        setSaving(false);
        onDone();
      }}
    >
      {isConduct && (
        <Field label="항목 이름">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={EXAM_SUBJECT_LABELS.conduct} className="mt-1.5" />
        </Field>
      )}
      {isPhysical ? (
        <div className="space-y-2">
          <div className="grid grid-cols-3 gap-2">
            {partNums.map((p) => (
              <Field key={p.key} label={`${p.label} (${p.max})`}>
                <Input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={p.max}
                  step={0.5}
                  value={parts[p.key] ?? ""}
                  onChange={(e) => setParts((prev) => ({ ...prev, [p.key]: e.target.value }))}
                  aria-invalid={p.value !== null && !inRange(p.value, p.max)}
                  className="mt-1.5"
                />
              </Field>
            ))}
          </div>
          <p className="tabular text-[13px] font-semibold text-primary" data-testid="physical-total">
            체력 합계 {partsTotal ?? 0} / {EXAM_MAX_POINTS.physical}점
          </p>
        </div>
      ) : (
        <Field label={`점수 (0~${item.max}점)`}>
          <Input
            type="number"
            inputMode="decimal"
            min={0}
            max={item.max}
            step={0.5}
            value={score}
            onChange={(e) => setScore(e.target.value)}
            aria-invalid={score.trim() !== "" && !inRange(scoreNum, item.max)}
            placeholder={`예: ${Math.round(item.max * 0.8)}`}
            className="mt-1.5"
          />
        </Field>
      )}
      {!valid && <p className="text-xs font-medium text-destructive">배점 안의 점수를 넣어 주세요.</p>}
      <div className="grid grid-cols-2 gap-2">
        <Field label={isConduct ? "평가일 (선택)" : "응시일"}>
          <Input type="date" value={takenOn} onChange={(e) => setTakenOn(e.target.value)} className="mt-1.5" />
        </Field>
        <Field label="메모 (선택)">
          <Input value={memo} onChange={(e) => setMemo(e.target.value)} className="mt-1.5" />
        </Field>
      </div>
      {takenOn && !isConduct && <p className="text-xs text-muted-foreground">응시일이 있으면 캘린더에도 자동으로 들어가요.</p>}
    </FormShell>
  );
}
