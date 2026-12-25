"use client";

import { Check, Plus, Repeat2, Star } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { confirmDialog } from "@/components/common/confirm";
import { Card, CardTitle, Column, PageColumns, PageHeader } from "@/components/common/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import type { MililogRecords } from "@/lib/calendar/records";
import { MERIT_POINTS_PER_REWARD_LEAVE_DAY, type BoardRound, type MeritPoint } from "@/lib/domain/types";
import { usePrefs, useRecords, useServiceSettings, useToday } from "@/lib/hooks/use-service";
import type { ISODate } from "@/lib/military";
import {
  REWARD_LEAVE_CAP_DAYS,
  addMeritChanges,
  confirmMeritChanges,
  deleteMeritChanges,
  formatBoardLabel,
  meritExpiresOn,
  planMeritConversion,
  summarizeLeaves,
  summarizeMerits,
  updateMeritChanges,
  expiringSoonMerits,
  type ExpiringMerit,
  type MeritSummary,
} from "@/lib/tracker";
import { Chevron, CollapsePanel } from "@/components/common/Collapsible";
import {
  Badge,
  EmptyRow,
  Field,
  FilterChips,
  FormShell,
  IconButton,
  PageSkeleton,
  Stat,
  btnPill,
  btnPrimary,
  num,
  rowMeta,
  save,
  shortDate,
} from "./shared";

/** 상벌점 탭: 상점·벌점(확정 + 계획)과 포상휴가 전환 */
export function MeritPage() {
  const records = useRecords();
  const prefs = usePrefs();
  const today = useToday();
  const settings = useServiceSettings();
  if (!records || !prefs || !today || settings === undefined) return <PageSkeleton />;
  return <MeritView records={records} today={today} annualLeaveDays={prefs.annualLeaveDays} />;
}

function MeritView({ records, today, annualLeaveDays }: { records: MililogRecords; today: ISODate; annualLeaveDays: number }) {
  const summary = useMemo(() => summarizeMerits(records.meritPoints, today), [records.meritPoints, today]);
  const rewardRemainingToCap = useMemo(
    () => summarizeLeaves(records.leaves, { annualLeaveDays, today }).rewardRemainingToCap,
    [records.leaves, annualLeaveDays, today],
  );
  return (
    <div className="space-y-3 lg:space-y-5">
      <PageHeader title="상벌점" />
      <PageColumns wide>
        <Column sticky>
          <MeritSummaryCard summary={summary} records={records} today={today} />
          <ConvertCard records={records} today={today} summary={summary} rewardRemainingToCap={rewardRemainingToCap} />
        </Column>
        <Column>
          <MeritListCard records={records} today={today} />
        </Column>
      </PageColumns>
    </div>
  );
}

function MeritSummaryCard({ summary, records, today }: { summary: MeritSummary; records: MililogRecords; today: ISODate }) {
  const expiring = useMemo(() => expiringSoonMerits(records.meritPoints, today), [records.meritPoints, today]);
  const hasPlan = summary.plannedEarned > 0 || summary.plannedDeducted > 0;
  return (
    <Card>
      <CardTitle
        icon={<Star />}
      >
        현황
      </CardTitle>
      <div className="ledger-grid grid-cols-3 border-y border-border" data-testid="merit-summary">
        <Stat
          label="가용"
          value={summary.balance}
          unit="점"
          tone={summary.balance < 0 ? "destructive" : "default"}
        />
        {/* 상점은 받은 점수 그대로(전환·만료 전) 보여 줘요. 전환에 쓴 점수는 '전환' 칸, 남은 점수는 '가용' 칸에서 봐요. */}
        <Stat
          label="상점 / 벌점"
          value={summary.totalEarned}
          total={summary.deducted}
          sub={summary.expiredEarned > 0 ? `만료 ${summary.expiredEarned}점` : undefined}
        />
        <Stat
          label="전환"
          value={summary.convertedDays}
          unit="일"
          sub={summary.converted > 0 ? `${summary.converted}점` : undefined}
        />
      </div>
      {hasPlan && (
        <p className="tabular mt-4 text-[12.5px] text-faint">
          {[
            summary.plannedEarned > 0 && `계획 +${summary.plannedEarned}`,
            summary.plannedDeducted > 0 && `−${summary.plannedDeducted}`,
          ]
            .filter(Boolean)
            .join(" · ")}{" "}
          → <b className="font-semibold text-primary">{summary.expectedBalance}점</b>
          {summary.expectedConvertibleDays > 0 && ` · 전환 ${summary.expectedConvertibleDays}일`}
        </p>
      )}
      {summary.expiringSoon > 0 && <ExpiringMerits items={expiring} total={summary.expiringSoon} />}
    </Card>
  );
}

/** 30일 안에 만료되는 상점: 요약 한 줄을 누르면 어떤 상점인지 펼쳐 보여요. */
function ExpiringMerits({ items, total }: { items: ExpiringMerit[]; total: number }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="mt-3 border-l-2 border-highlight pl-3" data-testid="expiring-merits">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="press group flex w-full items-center gap-1.5 rounded-sm py-0.5 text-left text-xs font-semibold text-highlight outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="min-w-0 flex-1">
          30일 내 만료 {total}점 · {items.length}건
        </span>
        <Chevron open={open} className="size-3.5 text-highlight" />
      </button>
      <CollapsePanel open={open} id={id}>
        <ul className="mt-1.5 divide-y divide-border">
          {items.map(({ point: p, points, expiresOn, daysLeft }) => (
            <li key={p.id} className="flex items-center gap-2 py-2 text-[13px]">
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{p.reason?.trim() || "상점"}</p>
                <p className="tabular truncate text-[12px] text-muted-foreground">
                  ~{shortDate(expiresOn)} · {daysLeft === 0 ? "오늘" : `D-${daysLeft}`}
                </p>
              </div>
              <span className="tabular w-10 shrink-0 text-right font-bold text-highlight">{points}점</span>
            </li>
          ))}
        </ul>
      </CollapsePanel>
    </div>
  );
}

function ConvertCard({
  records,
  today,
  summary,
  rewardRemainingToCap,
}: {
  records: MililogRecords;
  today: ISODate;
  summary: MeritSummary;
  rewardRemainingToCap: number;
}) {
  const [convertDays, setConvertDays] = useState(1);
  const [boardMonth, setBoardMonth] = useState(today.slice(0, 7));
  const [boardRound, setBoardRound] = useState<BoardRound>(1);
  const [converting, setConverting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const maxDays = Math.min(summary.convertibleDays, Math.floor(rewardRemainingToCap));
  const days = Math.min(Math.max(1, convertDays), Math.max(1, maxDays));

  const convert = async () => {
    const need = days * MERIT_POINTS_PER_REWARD_LEAVE_DAY;
    if (!(await confirmDialog(`상점 ${need}점을 포상휴가 ${days}일로 바꿀까요?`))) return;
    setConverting(true);
    const res = planMeritConversion(records, { days, date: today, boardMonth, boardRound }, await rowMeta());
    if (res.ok) {
      await save(res.changes);
      setMessage(`포상휴가 ${days}일을 받았어요.`);
      setConvertDays(1);
    } else setMessage(res.error);
    setConverting(false);
  };

  return (
    <Card>
      <CardTitle icon={<Repeat2 />}>포상휴가 전환</CardTitle>
      {maxDays < 1 ? (
        <p className="text-[13px] text-faint">
          {rewardRemainingToCap < 1
            ? `한도 ${REWARD_LEAVE_CAP_DAYS}일 다 채움`
            : `다음 1일까지 ${summary.pointsToNextDay}점`}
        </p>
      ) : (
        <div>
          <p className="tabular text-[12.5px] text-faint">
            최대 {maxDays}일 · 한도 {rewardRemainingToCap}일 남음
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Input type="month" aria-label="전환 심의 월" value={boardMonth} onChange={(e) => setBoardMonth(e.target.value)} />
            <NativeSelect
              aria-label="전환 심의 차수"
              value={String(boardRound)}
              onChange={(e) => setBoardRound(Number(e.target.value) as BoardRound)}
            >
              <NativeSelectOption value="1">1차 상벌심의</NativeSelectOption>
              <NativeSelectOption value="2">2차 상벌심의</NativeSelectOption>
            </NativeSelect>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <NativeSelect
              aria-label="전환할 일수"
              value={days}
              onChange={(e) => setConvertDays(Number(e.target.value))}
              className="mt-0 flex-1"
            >
              {Array.from({ length: Math.max(1, maxDays) }, (_, i) => i + 1).map((d) => (
                <NativeSelectOption key={d} value={d}>
                  {d}일
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <button type="button" onClick={convert} disabled={converting} className={btnPrimary}>
              전환
            </button>
          </div>
        </div>
      )}
      {message && (
        <p role="status" className="mt-2 text-xs font-medium text-primary">
          {message}
        </p>
      )}
    </Card>
  );
}

type MeritFilter = "all" | "earn" | "deduct" | "planned" | "convert";

function MeritListCard({ records, today }: { records: MililogRecords; today: ISODate }) {
  const [editing, setEditing] = useState<MeritPoint | "new" | "plan" | null>(null);
  const [filter, setFilter] = useState<MeritFilter>("all");
  const all = records.meritPoints;
  const counts = {
    all: all.length,
    earn: all.filter((p) => !p.planned && p.kind === "earn").length,
    deduct: all.filter((p) => !p.planned && p.kind === "deduct").length,
    planned: all.filter((p) => p.planned).length,
    convert: all.filter((p) => p.kind === "convert").length,
  };
  const list = useMemo(() => {
    const keep = (p: MeritPoint) => (filter === "all" ? true : filter === "planned" ? Boolean(p.planned) : !p.planned && p.kind === filter);
    // 계획은 가까운 날짜부터, 확정은 최근부터
    const planned = all.filter((p) => p.planned && keep(p)).sort((a, b) => a.occurredOn.localeCompare(b.occurredOn));
    const done = all
      .filter((p) => !p.planned && keep(p))
      .sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.createdAt.localeCompare(a.createdAt));
    return [...planned, ...done];
  }, [all, filter]);

  return (
    <Card>
      <CardTitle
        icon={<Star />}
        action={
          <>
            <button type="button" onClick={() => setEditing("plan")} className={btnPill}>
              계획
            </button>
            <button type="button" onClick={() => setEditing("new")} className={btnPill}>
              <Plus size={15} strokeWidth={2.4} aria-hidden="true" />
              기록
            </button>
          </>
        }
      >
        내역
      </CardTitle>
      {editing !== null && (
        <MeritForm
          key={typeof editing === "string" ? editing : editing.id}
          records={records}
          today={today}
          point={typeof editing === "string" ? null : editing}
          planned={editing === "plan"}
          onDone={() => setEditing(null)}
        />
      )}
      {all.length > 0 && (
        <div className="mb-2">
          <FilterChips
            label="상벌점 종류별 보기"
            value={filter}
            onChange={setFilter}
            items={(
              [
                { value: "all", label: "전체", count: counts.all },
                { value: "earn", label: "상점", count: counts.earn },
                { value: "deduct", label: "벌점", count: counts.deduct },
                { value: "planned", label: "계획", count: counts.planned },
                { value: "convert", label: "전환", count: counts.convert },
              ] as const
            ).filter((i) => i.value === "all" || i.count > 0 || i.value === filter)}
          />
        </div>
      )}
      {list.length === 0 ? (
        <EmptyRow>{all.length === 0 ? "아직 내역이 없어요." : "없어요"}</EmptyRow>
      ) : (
        <ul key={filter} className="tab-swap divide-y divide-border" aria-label="상벌점 내역">
          {list.map((p) => (
            <MeritRow key={p.id} point={p} today={today} records={records} onEdit={() => setEditing(p)} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function MeritRow({
  point: p,
  today,
  records,
  onEdit,
}: {
  point: MeritPoint;
  today: ISODate;
  records: MililogRecords;
  onEdit: () => void;
}) {
  const title = p.reason?.trim() || (p.kind === "earn" ? "상점" : p.kind === "deduct" ? "벌점" : "포상휴가 전환");
  const exp = p.kind === "earn" && !p.planned ? meritExpiresOn(p) : null;
  const expired = exp ? exp < today : false;
  const board = formatBoardLabel(p.boardMonth, p.boardRound);
  // 휴가 추가 목록처럼 첫 줄은 날짜·계획, 둘째 줄은 상벌심의·유효기간 (둘 다 한 줄로 잘라요)
  // 날짜·상벌심의·유효기간을 조용한 한 줄로 (넘치면 잘라요)
  const sub = [`${shortDate(p.occurredOn)}${p.planned ? " 예정" : ""}`, board ?? "", exp && !expired ? `~${shortDate(exp)}` : ""]
    .filter(Boolean)
    .join(" · ");

  const onDelete = async () => {
    const extra = p.kind === "convert" ? `\n전환으로 받은 포상휴가 ${p.convertedLeaveDays ?? 0}일도 같이 지워요.` : "";
    if (!(await confirmDialog(`"${title}" 내역을 지울까요?${extra}`))) return;
    await save(deleteMeritChanges(records, p.id));
  };
  const onConfirm = async () => {
    const date = p.occurredOn > today ? today : p.occurredOn;
    if (!(await confirmDialog(`"${title}" ${Math.abs(p.points)}점을 실제로 받은 것으로 확정할까요?\n날짜: ${date}`))) return;
    await save(confirmMeritChanges(records, p.id, new Date().toISOString(), date));
  };
  return (
    <li className="py-3">
      {/* 첫 줄: 제목·배지·점수·단추, 그 아래 회색 줄은 카드 폭을 다 써요 */}
      <div className="flex items-center gap-1.5">
        <p className="flex min-w-0 flex-1 items-center gap-1.5 text-[15px] font-semibold">
          <span className={expired ? "min-w-0 truncate text-muted-foreground line-through" : "min-w-0 truncate"}>{title}</span>
          {p.planned && <Badge tone="primary">계획</Badge>}
          {p.kind === "convert" && <Badge tone="muted">휴가 +{p.convertedLeaveDays}일</Badge>}
          {expired && <Badge tone="destructive">만료</Badge>}
        </p>
        <span
          className={`tabular shrink-0 text-sm font-bold ${p.planned ? "text-muted-foreground" : p.points > 0 ? "text-primary" : "text-destructive"}`}
        >
          {p.points > 0 ? "+" : ""}
          {p.points}
        </span>
        {p.planned && (
          <Button variant="soft" size="sm" onClick={onConfirm} aria-label={`${title} 확정`} className="shrink-0 px-2.5">
            <Check className="size-3.5" aria-hidden="true" />
            확정
          </Button>
        )}
        {p.kind !== "convert" && <IconButton kind="edit" label={`${title} 수정`} onClick={onEdit} />}
        <IconButton kind="delete" label={`${title} 삭제`} onClick={onDelete} />
      </div>
      <p className="tabular truncate text-[12.5px] text-faint">{sub}</p>
    </li>
  );
}

function MeritForm({
  records,
  today,
  point,
  planned: plannedDefault,
  onDone,
}: {
  records: MililogRecords;
  today: ISODate;
  point: MeritPoint | null;
  planned: boolean;
  onDone: () => void;
}) {
  const [kind, setKind] = useState<"earn" | "deduct">(point?.kind === "deduct" ? "deduct" : "earn");
  const [planned, setPlanned] = useState(point ? Boolean(point.planned) : plannedDefault);
  const [points, setPoints] = useState(point ? String(Math.abs(point.points)) : "");
  const [date, setDate] = useState(point?.occurredOn ?? today);
  const [boardMonth, setBoardMonth] = useState(point ? (point.boardMonth ?? "") : today.slice(0, 7));
  const [boardRound, setBoardRound] = useState<BoardRound | "">(point ? (point.boardRound ?? "") : 1);
  const [reason, setReason] = useState(point?.reason ?? "");
  const [saving, setSaving] = useState(false);
  const p = num(points);
  const valid = p !== null && Number.isInteger(p) && p > 0;
  return (
    <FormShell
      label={point ? "상·벌점 수정" : planned ? "상·벌점 계획" : "상·벌점 기록"}
      valid={valid}
      saving={saving}
      onCancel={onDone}
      onSubmit={async () => {
        setSaving(true);
        const input = {
          kind,
          points: p!,
          occurredOn: date,
          boardMonth: boardMonth || null,
          boardRound: boardRound ? (boardRound as BoardRound) : null,
          reason: reason.trim() || null,
          planned,
        };
        await save(
          point ? updateMeritChanges(records, point.id, input, new Date().toISOString()) : addMeritChanges(input, await rowMeta()),
        );
        setSaving(false);
        onDone();
      }}
    >
      <div role="radiogroup" aria-label="받음 또는 계획" className="grid grid-cols-2 border border-input rounded-md p-0.5">
        {[
          { v: false, label: "받았어요" },
          { v: true, label: "계획 (받을 예정)" },
        ].map((o) => (
          <button
            key={String(o.v)}
            type="button"
            role="radio"
            aria-checked={planned === o.v}
            onClick={() => setPlanned(o.v)}
            className={
              planned === o.v
                ? "h-9 rounded-[5px] bg-foreground text-sm font-semibold text-background"
                : "h-9 rounded-[5px] text-sm font-semibold text-muted-foreground hover:text-foreground"
            }
          >
            {o.label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="구분">
          <NativeSelect value={kind} onChange={(e) => setKind(e.target.value as "earn" | "deduct")} className="mt-1.5">
            <NativeSelectOption value="earn">상점</NativeSelectOption>
            <NativeSelectOption value="deduct">벌점</NativeSelectOption>
          </NativeSelect>
        </Field>
        <Field label="점수">
          <Input
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            value={points}
            onChange={(e) => setPoints(e.target.value)}
            placeholder="예: 5"
            className="mt-1.5"
          />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="상벌심의 월">
          <Input type="month" value={boardMonth} onChange={(e) => setBoardMonth(e.target.value)} className="mt-1.5" />
        </Field>
        <Field label="심의 차수">
          <NativeSelect
            value={boardRound === "" ? "" : String(boardRound)}
            onChange={(e) => setBoardRound(e.target.value ? (Number(e.target.value) as BoardRound) : "")}
            className="mt-1.5"
          >
            <NativeSelectOption value="1">1차</NativeSelectOption>
            <NativeSelectOption value="2">2차</NativeSelectOption>
            <NativeSelectOption value="">해당 없음</NativeSelectOption>
          </NativeSelect>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label={planned ? "받을 날 (예상)" : "날짜"}>
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value || today)} className="mt-1.5" />
        </Field>
        <Field label="사유 (선택)">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="예: 분대 우수" className="mt-1.5" />
        </Field>
      </div>
      {planned && (
        <p className="text-xs text-muted-foreground">
          확정 전까지 예상 점수에만 더해요.
        </p>
      )}
    </FormShell>
  );
}
