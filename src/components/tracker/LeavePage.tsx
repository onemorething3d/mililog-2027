"use client";

import { AlertTriangle, CalendarPlus, Check, ClipboardList, Link2, Luggage, Plus } from "lucide-react";
import { useId, useMemo, useState, type ReactNode } from "react";
import { confirmDialog } from "@/components/common/confirm";
import { Card, CardTitle, Column, PageColumns, PageHeader } from "@/components/common/ui";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { Chevron, CollapsePanel, CollapsibleCard } from "@/components/common/Collapsible";
import { Fraction } from "@/components/common/Fraction";
import type { MililogRecords } from "@/lib/calendar/records";
import {
  LEAVE_CATEGORY_LABELS,
  LEAVE_KIND_FULL_LABELS,
  LEAVE_KIND_LABELS,
  LEAVE_TYPE_LABELS,
  leaveKindCategory,
  leaveKindOf,
  leaveKindParts,
  type BoardRound,
  type Leave,
  type LeaveCategory,
  type LeaveKind,
  type LeaveSubType,
  type LeaveType,
} from "@/lib/domain/types";
import { usePrefs, useRecords, useServiceSettings, useToday, useNowTime } from "@/lib/hooks/use-service";
import { rankLabel, rankOn, type ISODate, type ServiceSettings } from "@/lib/military";
import type { MililogPrefs } from "@/lib/storage/prefs-store";
import {
  LEAVE_STAGE_LABELS,
  REWARD_LEAVE_CAP_DAYS,
  TYPICAL_UNIT_CONSOLATION_DAYS,
  confirmLeaveGrantChanges,
  countLeavesByKind,
  grantDisplayTitle,
  leaveDaysOf,
  deleteLeaveChanges,
  formatBoardLabel,
  isGrantTrackedLeaveType,
  leaveStage,
  leaveTitle,
  saveLeaveChanges,
  summarizeGrantUsage,
  summarizeLeaves,
  buildLeaveChains,
  MONTH_PLAN_KINDS,
  computePlanOverflow,
  deleteMonthPlanChanges,
  formatGrantOptionLabel,
  formatPlanMonth,
  groupMonthPlans,
  isActualUsedLeave,
  isMonthPlanKind,
  saveMonthPlanChanges,
  upcomingPlanMonths,
  type MonthPlanGroup,
  type MonthPlanItem,
  type MonthPlanKind,
  type LeaveChain,
  type LeaveBalance,
  type LeaveSummary,
  type PlanOverflow,
} from "@/lib/tracker";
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
  num,
  rowMeta,
  save,
  shortDate,
} from "./shared";
import { LeaveBatchForm } from "./LeaveBatchForm";

export function LeavePage() {
  const records = useRecords();
  const prefs = usePrefs();
  const today = useToday();
  const nowTime = useNowTime();
  const settings = useServiceSettings();
  if (!records || !prefs || !today || settings === undefined) return <PageSkeleton />;
  return <LeaveView records={records} prefs={prefs} today={today} nowTime={nowTime ?? undefined} settings={settings} />;
}

export function LeaveView({
  records,
  prefs,
  today,
  nowTime,
  settings,
}: {
  records: MililogRecords;
  prefs: MililogPrefs;
  today: ISODate;
  nowTime?: string;
  settings: ServiceSettings | null;
}) {
  const summary = useMemo(
    () => summarizeLeaves(records.leaves, { ...prefs, today, settings: settings ?? undefined }),
    [records.leaves, prefs, today, settings],
  );
  return (
    <div className="space-y-3 lg:space-y-5">
      <PageHeader title="출타" />
      <PageColumns wide>
        <Column>
          <LeaveSummaryCard summary={summary} />
          <MonthPlanCard records={records} today={today} summary={summary} />
          <GrantCard records={records} today={today} settings={settings} />
        </Column>
        <Column>
          <LeaveListCard records={records} today={today} nowTime={nowTime} />
        </Column>
      </PageColumns>
    </div>
  );
}

// 요약 -------------------------------------------------------------------------

/** 현황에 늘 보이는 휴가: 연가·위로(신병위로 기본 포함)·포상. 청원·기타는 내역이 있을 때만 */
const ALWAYS_SHOWN: LeaveBalance["type"][] = ["annual", "consolation", "reward"];

function balanceStat(b: LeaveBalance, summary: LeaveSummary) {
  // 2x2 칸이 좁아서 회색 보조 글은 "사용 계획"만 남겨요 (나머지는 잘려서 읽히지 않았어요).
  const sub = b.plannedUse ? `사용 계획 ${b.plannedUse}일` : undefined;
  // 청원휴가는 경조사 때마다 받아서, 부여를 안 넣었으면 쓴 일수를 보여줘요.
  if (b.type === "petition" && b.granted === 0) {
    return {
      label: "청원휴가 사용",
      value: b.used,
      total: undefined as number | undefined,
      tone: "default" as const,
      sub,
    };
  }
  return {
    label: `${LEAVE_TYPE_LABELS[b.type]}휴가`,
    value: b.remaining,
    total: b.granted as number | undefined,
    tone: b.remaining < 0 || (b.type === "reward" && summary.rewardOverCap > 0) ? ("destructive" as const) : ("default" as const),
    sub,
  };
}

function LeaveSummaryCard({ summary }: { summary: LeaveSummary }) {
  const pq = summary.passQuota;

  return (
    <Card>
      <CardTitle
        icon={<Luggage />}
        action={
          <div className="text-right leading-tight">
            <Fraction prefix={<span className="text-[13px] font-semibold text-muted-foreground">잔여 총</span>} value={summary.totalRemaining} unit="일" className="text-[22px] leading-none font-extrabold tracking-[-0.04em]" />
            {summary.plannedGrantedTotal > 0 && (
              <p className="tabular mt-1 text-[12px] font-medium text-muted-foreground">계획 포함 {summary.expectedTotalRemaining}일</p>
            )}
          </div>
        }
      >
        잔여
      </CardTitle>
      <section aria-label="휴가">
        <SectionLabel>휴가</SectionLabel>
        <div className="ledger-grid grid-cols-2 border-y border-border md:grid-cols-3 lg:grid-cols-2" data-testid="leave-balances">
          {summary.balances
            .filter((b) => ALWAYS_SHOWN.includes(b.type) || b.granted > 0 || b.used > 0 || b.upcoming > 0 || b.planned > 0 || b.plannedUse > 0)
            .map((b) => {
              const st = balanceStat(b, summary);
              return <Stat key={b.type} label={st.label} value={st.value} total={st.total} unit="일" tone={st.tone} sub={st.sub} />;
            })}
          {pq && (
            <Stat
              label="정기외박 · 분기"
              value={pq.regularOvernightRemaining}
              total={pq.regularOvernightLimit}
              unit="회"
              tone={pq.regularOvernightBlockedByOuting ? "destructive" : "default"}
              sub={
                pq.regularOvernightBlockedByOuting
                  ? "정기외출 사용함"
                  : summary.plannedOvernightDays
                    ? `사용 계획 ${summary.plannedOvernightDays}일`
                    : undefined
              }
            />
          )}
        </div>
      </section>

      {pq && (
        <section aria-label="외출" className="mt-6">
          <SectionLabel>외출 · 이달</SectionLabel>
          <div className="ledger-grid grid-cols-2 border-y border-border" data-testid="outing-quota">
            <QuotaBox
              label="정기 (토·일)"
              remaining={pq.regularOutingRemaining}
              limit={pq.regularOutingLimit}
              warn={pq.regularOutingBlockedByOvernight ? "정기외박 사용함" : null}
            />
            <QuotaBox label="평일" remaining={pq.weekdayOutingRemaining} limit={pq.weekdayOutingLimit} />
          </div>
        </section>
      )}

      {(summary.rewardOverCap > 0 || summary.notices.length > 0) && (
        <div className="mt-5 space-y-1.5 border-l-2 border-destructive py-0.5 pl-3 text-xs text-destructive">
          {summary.rewardOverCap > 0 && (
            <p className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="size-3.5 shrink-0" />
              포상휴가 누적 부여({summary.rewardGrantedTotal}일)가 한도 {REWARD_LEAVE_CAP_DAYS}일을 {summary.rewardOverCap}일 초과했어요.
            </p>
          )}
          {summary.notices.map((n) => (
            <p key={n.leaveId} className="flex items-center gap-1.5">
              <AlertTriangle className="size-3.5 shrink-0" />
              {n.message}
            </p>
          ))}
        </div>
      )}

    </Card>
  );
}

function SectionLabel({ children }: { children: ReactNode }) {
  return <p className="mb-2 text-[12px] font-medium text-faint">{children}</p>;
}

function QuotaBox({ label, remaining, limit, warn }: { label: string; remaining: number; limit: number; warn?: string | null }) {
  return (
    <div className="min-w-0">
      <p className="eyebrow truncate">{label}</p>
      <p className="mt-2">
        <Fraction
          prefix={<span className="text-[13px] font-semibold text-muted-foreground">잔여</span>}
          value={remaining}
          total={limit}
          unit="회"
          className="text-[24px] leading-none font-bold tracking-[-0.04em]"
        />
      </p>
      {warn && <p className="mt-1 text-[11px] text-destructive">{warn}</p>}
    </div>
  );
}

// 월별 휴가 계획 -------------------------------------------------------------------

/**
 * 정확한 날짜 없이 "이 달에 어떤 휴가를 며칠 쓸지"만 적는 계획.
 * 이번 달부터 보여주고, 지난 달 계획은 접어 둬요. 잔여 일수에서는 빼지 않고 "사용 계획"으로만 보여요.
 */
function MonthPlanCard({ records, today, summary }: { records: MililogRecords; today: ISODate; summary: LeaveSummary }) {
  const [editing, setEditing] = useState<MonthPlanItem | { month: string } | null>(null);
  const [showPast, setShowPast] = useState(false);
  const groups = useMemo(() => groupMonthPlans(records, today), [records, today]);
  const upcoming = groups.filter((g) => !g.past);
  const past = groups.filter((g) => g.past);
  const upcomingTotal = upcoming.reduce((s, g) => s + g.plannedDays, 0);
  const overflow = useMemo(() => computePlanOverflow(groups, summary.balances), [groups, summary.balances]);
  const thisMonth = today.slice(0, 7);
  const editingId = editing && "leave" in editing ? editing.leave.id : null;

  const planSummary =
    upcomingTotal > 0 ? (
      <span className="inline-flex items-center gap-1.5">
        앞으로 {Math.round(upcomingTotal * 10) / 10}일{overflow.totalOver > 0 && <OverBadge days={overflow.totalOver} />}
      </span>
    ) : null;

  return (
    <CollapsibleCard
      title="휴가 계획"
      summary={planSummary}
      defaultOpen={false}
      testId="month-plan-card"
      action={
        editing === null && (
          <button type="button" onClick={() => setEditing({ month: thisMonth })} className={cn(btnPill, "press")}>
            <Plus size={15} strokeWidth={2.4} aria-hidden="true" />
            추가
          </button>
        )
      }
    >
      {editing !== null && (
        <MonthPlanForm
          key={editingId ?? `new-${"month" in editing ? editing.month : ""}`}
          records={records}
          today={today}
          item={"leave" in editing ? editing : null}
          summary={summary}
          defaultMonth={"leave" in editing ? editing.leave.boardMonth! : editing.month}
          onDone={() => setEditing(null)}
        />
      )}
      {upcoming.length === 0 ? (
        <EmptyRow>아직 계획이 없어요.</EmptyRow>
      ) : (
        <div className="space-y-5" data-testid="month-plans">
          {overflow.lines.length > 0 && <PlanOverflowNotice overflow={overflow} />}
          {upcoming.map((g) => (
            <MonthPlanSection
              key={g.month}
              group={g}
              records={records}
              current={g.month === thisMonth}
              overflow={overflow}
              onAdd={() => setEditing({ month: g.month })}
              onEdit={(item) => setEditing(item)}
            />
          ))}
        </div>
      )}
      {past.length > 0 && (
        <div className="mt-4">
          <button
            type="button"
            onClick={() => setShowPast((v) => !v)}
            aria-expanded={showPast}
            className={buttonVariants({ variant: "ghost", size: "sm", className: "press gap-1.5" })}
          >
            지난 계획 {past.length}개월
            <Chevron open={showPast} />
          </button>
          <CollapsePanel open={showPast}>
            <div className="mt-2 space-y-5">
              {[...past].reverse().map((g) => (
                <MonthPlanSection key={g.month} group={g} records={records} onEdit={(item) => setEditing(item)} />
              ))}
            </div>
          </CollapsePanel>
        </div>
      )}
    </CollapsibleCard>
  );
}

function MonthPlanSection({
  group: g,
  records,
  current,
  overflow,
  onAdd,
  onEdit,
}: {
  group: MonthPlanGroup;
  records: MililogRecords;
  current?: boolean;
  overflow?: PlanOverflow;
  onAdd?: () => void;
  onEdit: (item: MonthPlanItem) => void;
}) {
  const label = formatPlanMonth(g.month);
  const [open, setOpen] = useState(true);
  const panelId = useId();
  const linked = g.items.length > 1;
  return (
    <section aria-label={`${label} 휴가 계획`}>
      <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-border pb-2">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((v) => !v)}
          className="press group -mx-1 flex min-w-0 items-center gap-1.5 rounded-md px-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="text-[14px] font-bold tracking-[-0.02em]">{label}</span>
          <Chevron open={open} className="size-3.5 group-hover:text-foreground" />
        </button>
        {current && <Badge tone="primary">이번 달</Badge>}
        <p className="tabular ml-auto text-[12px] whitespace-nowrap text-muted-foreground">
          계획 <b className="text-foreground">{g.plannedDays}일</b>
          {g.actualDays > 0 && ` · 실제 ${g.actualDays}일`}
        </p>
        {(overflow?.byMonth.get(g.month) ?? 0) > 0 && <OverBadge days={overflow!.byMonth.get(g.month)!} />}
        {onAdd && (
          <Button variant="ghost" size="icon-sm" onClick={onAdd} aria-label={`${label}에 계획 추가`} className="text-faint">
            <Plus className="size-4" aria-hidden="true" />
          </Button>
        )}
      </div>
      <CollapsePanel open={open} id={panelId}>
        {linked && (
          <p className="tabular mt-1.5 text-[12px] font-medium text-primary" data-testid="plan-chain">
            {g.items.length}건 붙여 쓰기 · 총 {g.plannedDays}일
          </p>
        )}
        <ul className={linked ? "mt-1.5 divide-y divide-border rounded-lg bg-muted/60 px-3" : "divide-y divide-border"}>
          {g.items.map((item, idx) => (
            <MonthPlanRow
              key={item.leave.id}
              item={item}
              records={records}
              over={overflow?.byLeaveId.get(item.leave.id) ?? 0}
              chainPos={linked ? (idx === 0 ? "first" : idx === g.items.length - 1 ? "last" : "middle") : undefined}
              onEdit={() => onEdit(item)}
            />
          ))}
        </ul>
      </CollapsePanel>
    </section>
  );
}

function MonthPlanRow({
  item,
  records,
  over,
  chainPos,
  onEdit,
}: {
  item: MonthPlanItem;
  records: MililogRecords;
  over: number;
  /** 같은 달 계획이 여럿이면 출타 기록의 붙여쓴 휴가처럼 연한 상자 하나로 묶어요 */
  chainPos?: "first" | "middle" | "last";
  onEdit: () => void;
}) {
  const month = formatPlanMonth(item.leave.boardMonth!);
  const onDelete = async () => {
    if (!(await confirmDialog(`${month} "${item.title}" ${item.days}일 계획을 지울까요?`))) return;
    await save(deleteMonthPlanChanges(records, item.leave.id));
  };
  return (
    <li
      className={cn(
        "list-item-enter flex items-center gap-2 py-2.5",
        over > 0 && (chainPos ? "-mx-3 bg-destructive-soft/60 px-3 first:rounded-t-lg last:rounded-b-lg" : "-mx-2 rounded-sm bg-destructive-soft/60 px-2"),
      )}
      data-over={over > 0 || undefined}
    >
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold">{item.title}</p>
        {over > 0 && (
          <p className="tabular mt-0.5 text-[12px] font-semibold text-destructive">이 계획에서 {over}일이 잔여를 넘어요</p>
        )}
        {item.leave.memo && <p className="mt-0.5 truncate text-[12.5px] text-faint">{item.leave.memo}</p>}
      </div>
      <span className={cn("tabular shrink-0 text-[15px] font-bold", over > 0 ? "text-destructive" : "text-primary")}>{item.days}일</span>
      <IconButton kind="edit" label={`${month} ${item.title} 계획 수정`} onClick={onEdit} />
      <IconButton kind="delete" label={`${month} ${item.title} 계획 삭제`} onClick={onDelete} />
    </li>
  );
}

/** 계획이 잔여를 넘은 일수 배지 */
function OverBadge({ days }: { days: number }) {
  return (
    <span
      data-testid="plan-over"
      className="state-pop tabular inline-flex items-center gap-1 rounded-sm bg-destructive-soft px-1.5 py-0.5 text-[11.5px] font-bold whitespace-nowrap text-destructive"
    >
      <AlertTriangle className="size-3" aria-hidden="true" />
      {days}일 초과
    </span>
  );
}

function PlanOverflowNotice({ overflow }: { overflow: PlanOverflow }) {
  return (
    <div role="status" className="state-pop space-y-1 border-l-2 border-destructive py-0.5 pl-3 text-xs text-destructive" data-testid="plan-overflow">
      {overflow.lines.map((l) => (
        <p key={l.type} className="tabular flex items-start gap-1.5">
          <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden="true" />
          {LEAVE_TYPE_LABELS[l.type]}휴가 계획 {l.planned}일이 쓸 수 있는 {l.available}일보다 <b>{l.over}일</b> 많아요.
        </p>
      ))}
    </div>
  );
}

function MonthPlanForm({
  records,
  today,
  item,
  summary,
  defaultMonth,
  onDone,
}: {
  records: MililogRecords;
  today: ISODate;
  item: MonthPlanItem | null;
  summary: LeaveSummary;
  defaultMonth: string;
  onDone: () => void;
}) {
  const [month, setMonth] = useState(defaultMonth);
  const [kind, setKind] = useState<MonthPlanKind>(item?.kind ?? "annual");
  const [days, setDays] = useState(item ? String(item.days) : "1");
  const [grantId, setGrantId] = useState(item?.leave.grantId ?? "");
  const [memo, setMemo] = useState(item?.leave.memo ?? "");
  const [saving, setSaving] = useState(false);
  const type = leaveKindParts(kind).type;
  const grantOptions = useMemo(
    () =>
      isGrantTrackedLeaveType(type)
        ? summarizeGrantUsage(records.leaves, { type, excludeUsedId: item?.leave.id }).filter(
            (g) => g.remaining - g.plannedUse > 0 || g.grant.id === grantId,
          )
        : [],
    [records.leaves, type, item, grantId],
  );
  const effectiveGrantId = grantOptions.some((g) => g.grant.id === grantId) ? grantId : "";
  const months = useMemo(() => {
    const list = upcomingPlanMonths(today, 12);
    return list.includes(month) ? list : [month, ...list].sort();
  }, [today, month]);
  // 청원·기타는 예전 데이터 호환용이라 기록이 있을 때만 보여요.
  const kindOptions = MONTH_PLAN_KINDS.filter(
    (k) => (k !== "petition" && k !== "other") || k === kind || records.leaves.some((l) => l.type === k),
  );
  const daysNum = num(days);
  const valid = daysNum !== null && daysNum > 0 && (kind !== "overnight" || daysNum >= 2);
  // 이 종류로 더 계획할 수 있는 일수: 잔여(+계획 부여) - 다른 계획 (이번 달 이후, 지금 고치는 계획은 빼고)
  const kindBalance = summary.balances.find((b) => b.type === type);
  const otherPlanned = useMemo(
    () =>
      groupMonthPlans(records, today)
        .filter((g) => !g.past)
        .flatMap((g) => g.items)
        .filter((i) => leaveKindParts(i.kind).type === type && i.leave.id !== item?.leave.id)
        .reduce((s, i) => s + i.days, 0),
    [records, today, type, item],
  );
  const capped = kindBalance !== undefined && !(type === "petition" && kindBalance.granted === 0 && kindBalance.planned === 0);
  const planAvailable = capped ? Math.max(0, Math.round((kindBalance.expectedRemaining - otherPlanned) * 10) / 10) : null;
  const formOver = planAvailable !== null && daysNum !== null ? Math.round((daysNum - planAvailable) * 10) / 10 : 0;

  return (
    <FormShell
      label={item ? "휴가 계획 수정" : "휴가 계획 추가"}
      valid={valid}
      saving={saving}
      onCancel={onDone}
      onSubmit={async () => {
        if (daysNum === null) return;
        setSaving(true);
        await save(
          saveMonthPlanChanges(
            records,
            { month, kind, days: daysNum, grantId: effectiveGrantId || null, memo },
            await rowMeta(),
            item?.leave.id,
          ),
        );
        setSaving(false);
        onDone();
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <Field label="언제 (달)">
          <NativeSelect value={month} onChange={(e) => setMonth(e.target.value)} className="mt-1.5" aria-label="계획 달">
            {months.map((m) => (
              <NativeSelectOption key={m} value={m}>
                {formatPlanMonth(m)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field label={kind === "overnight" ? "일수 (1박 2일 = 2일)" : "일수"}>
          <Input
            type="number"
            inputMode="decimal"
            min={kind === "overnight" ? 2 : 0.5}
            step={kind === "overnight" ? 1 : 0.5}
            value={days}
            onChange={(e) => setDays(e.target.value)}
            className="mt-1.5"
            aria-label="계획 일수"
          />
        </Field>
      </div>
      <Field label="휴가 종류">
        <NativeSelect
          value={kind}
          onChange={(e) => {
            const k = e.target.value;
            if (!isMonthPlanKind(k)) return;
            setKind(k);
            if (k === "overnight" && (num(days) ?? 0) < 2) setDays("2");
          }}
          className="mt-1.5"
          aria-label="계획 휴가 종류"
        >
          {kindOptions.map((k) => (
            <NativeSelectOption key={k} value={k}>
              {LEAVE_KIND_FULL_LABELS[k]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </Field>
      {planAvailable !== null && (
        <div className="flex flex-wrap items-center gap-2 text-[12.5px]" aria-live="polite">
          <span className="text-muted-foreground">
            더 계획할 수 있는 {LEAVE_KIND_FULL_LABELS[kind]} <b className="tabular text-foreground">{planAvailable}일</b>
          </span>
          {formOver > 0 && (
            <span className="state-pop inline-flex items-center gap-1 font-semibold text-destructive">
              <AlertTriangle className="size-3.5" aria-hidden="true" />
              {formOver}일 초과해요
            </span>
          )}
        </div>
      )}
      {grantOptions.length > 0 && (
        <Field label="쓸 부여 항목 (선택)">
          <NativeSelect value={effectiveGrantId} onChange={(e) => setGrantId(e.target.value)} className="mt-1.5" aria-label="계획 부여 항목">
            <NativeSelectOption value="">지정 안 함</NativeSelectOption>
            {grantOptions.map((g) => (
              <NativeSelectOption key={g.grant.id} value={g.grant.id}>
                {formatGrantOptionLabel(g)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      )}
      <Field label="메모 (선택)">
        <Input value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="예: 설 연휴에 붙여서" className="mt-1.5" />
      </Field>
    </FormShell>
  );
}

// 추가 부여 (확정 + 계획) -----------------------------------------------------------

/** 추가로 부여받는 휴가 종류 (연가는 기본 일수 외 추가분) */
const GRANT_TYPES: LeaveType[] = ["consolation", "reward", "petition", "annual", "other"];

function sortByDateDesc(list: Leave[]): Leave[] {
  return [...list].sort(
    (a, b) =>
      (b.startDate ?? b.createdAt.slice(0, 10)).localeCompare(a.startDate ?? a.createdAt.slice(0, 10)) ||
      b.createdAt.localeCompare(a.createdAt),
  );
}

function GrantCard({ records, today, settings }: { records: MililogRecords; today: ISODate; settings: ServiceSettings | null }) {
  const [editing, setEditing] = useState<Leave | "new" | null>(null);
  const grants = useMemo(() => records.leaves.filter((l) => l.direction === "granted"), [records.leaves]);
  const planned = useMemo(() => sortByDateDesc(grants.filter((l) => l.status === "planned")).reverse(), [grants]);
  const actual = useMemo(() => sortByDateDesc(grants.filter((l) => l.status !== "planned")), [grants]);

  return (
    <CollapsibleCard
      title="휴가 추가"
      summary={grants.length > 0 ? `${grants.length}건` : undefined}
      testId="grant-card"
      action={
        <button type="button" onClick={() => setEditing("new")} className={cn(btnPill, "press")}>
          <Plus size={15} strokeWidth={2.4} aria-hidden="true" />
          등록
        </button>
      }
    >
      {editing !== null && (
        <GrantForm
          key={editing === "new" ? "new" : editing.id}
          records={records}
          today={today}
          settings={settings}
          leave={editing === "new" ? null : editing}
          onDone={() => setEditing(null)}
        />
      )}
      {grants.length === 0 ? (
        <EmptyRow>없어요</EmptyRow>
      ) : (
        <div className="space-y-6">
          {planned.length > 0 && (
            <section aria-label="계획한 휴가">
              <p className="eyebrow mb-1 border-b border-border pb-2">계획</p>
              <ul className="divide-y divide-border">
                {planned.map((l) => (
                  <GrantRow key={l.id} leave={l} records={records} today={today} onEdit={() => setEditing(l)} />
                ))}
              </ul>
            </section>
          )}
          {actual.length > 0 && (
            <section aria-label="받은 휴가">
              {planned.length > 0 && <p className="eyebrow mb-1 border-b border-border pb-2">받은 휴가</p>}
              <ul className="divide-y divide-border">
                {actual.map((l) => (
                  <GrantRow key={l.id} leave={l} records={records} today={today} onEdit={() => setEditing(l)} />
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </CollapsibleCard>
  );
}

function GrantRow({ leave: l, records, today, onEdit }: { leave: Leave; records: MililogRecords; today: ISODate; onEdit: () => void }) {
  const isPlanned = l.status === "planned";
  const title = l.reason?.trim() || leaveTitle({ type: l.type, subType: l.subType, direction: "used" });
  const board = formatBoardLabel(l.boardMonth, l.boardRound);
  const usage = useMemo(() => summarizeGrantUsage(records.leaves, { type: l.type }).find((g) => g.grant.id === l.id), [records.leaves, l.id, l.type]);
  // 첫 줄: 종류·날짜·사용, 둘째 줄: 상벌심의·만료 같은 덧붙임 (둘 다 한 줄로 잘라서 옆으로 넘치지 않아요)
  const sub = [
    leaveTitle({ type: l.type, subType: l.subType, direction: "used" }),
    l.startDate ? `${shortDate(l.startDate)}${isPlanned ? " 예정" : ""}` : "",
    usage ? (usage.used > 0 ? `사용 ${usage.used}일` : "") : l.days !== null ? `+${l.days}일` : "",
    usage && usage.plannedUse > 0 ? `사용 계획 ${usage.plannedUse}일` : "",
  ].filter(Boolean);
  const detail = [
    board ?? "",
    !isPlanned && l.expiresOn ? `만료 ${shortDate(l.expiresOn)}` : "",
    !isPlanned && l.type === "consolation" && l.grantedRank ? `${rankLabel(l.grantedRank)} 내 사용` : "",
  ].filter(Boolean);

  const onDelete = async () => {
    const extra = l.meritConversionId ? "\n상점 전환으로 받은 휴가라 상점이 다시 돌아와요." : "";
    if (!(await confirmDialog(`"${title}" 기록을 지울까요?${extra}`))) return;
    await save(deleteLeaveChanges(records, l.id));
  };
  const onConfirm = async () => {
    if (!(await confirmDialog(`"${title}" ${l.days ?? 0}일을 받은 휴가로 확정할까요?`))) return;
    await save(confirmLeaveGrantChanges(records, l.id, await rowMeta(), today));
  };
  return (
    <li className="py-3">
      {/* 첫 줄: 제목·배지·단추, 그 아래 회색 줄은 단추에 밀리지 않게 카드 폭을 다 써요 */}
      <div className="flex items-center gap-1.5">
        <p className="flex min-w-0 flex-1 items-center gap-1.5 text-[15px] font-semibold">
          <span className="min-w-0 truncate">{title}</span>
          {isPlanned && <Badge tone="primary">계획</Badge>}
          {usage && (usage.remaining <= 0 ? <Badge tone="muted">다 씀</Badge> : <Fraction prefix="잔여" value={usage.remaining} total={usage.granted} unit="일" className="shrink-0 text-[12.5px] font-bold text-muted-foreground" />)}
        </p>
        {isPlanned && (
          <Button variant="soft" size="sm" onClick={onConfirm} aria-label={`${title} 확정`} className="shrink-0 px-2.5">
            <Check className="size-3.5" aria-hidden="true" />
            확정
          </Button>
        )}
        {!l.meritConversionId && <IconButton kind="edit" label={`${title} 수정`} onClick={onEdit} />}
        <IconButton kind="delete" label={`${title} 삭제`} onClick={onDelete} />
      </div>
      {sub.length > 0 && <p className="tabular truncate text-[12.5px] text-faint">{sub.join(" · ")}</p>}
      {detail.length > 0 && <p className="tabular truncate text-[12.5px] text-faint">{detail.join(" · ")}</p>}
    </li>
  );
}

function GrantForm({
  records,
  today,
  settings,
  leave,
  onDone,
}: {
  records: MililogRecords;
  today: ISODate;
  settings: ServiceSettings | null;
  leave: Leave | null;
  onDone: () => void;
}) {
  const [type, setType] = useState<LeaveType>(leave?.type ?? "consolation");
  const [subType, setSubType] = useState<LeaveSubType | null>(leave?.subType ?? (leave ? null : "unit"));
  const [planned, setPlanned] = useState(leave ? leave.status === "planned" : false);
  const [date, setDate] = useState<ISODate>(leave?.startDate ?? today);
  const [days, setDays] = useState(leave?.days != null ? String(leave.days) : String(TYPICAL_UNIT_CONSOLATION_DAYS));
  const [daysTouched, setDaysTouched] = useState(Boolean(leave));
  const [boardMonth, setBoardMonth] = useState(leave?.boardMonth ?? today.slice(0, 7));
  const [boardRound, setBoardRound] = useState<BoardRound | "">(leave ? (leave.boardRound ?? "") : 1);
  const [reason, setReason] = useState(leave?.reason ?? "");
  const [memo, setMemo] = useState(leave?.memo ?? "");
  const [saving, setSaving] = useState(false);
  const showBoardFields = type === "reward" || type === "consolation";
  const daysNum = num(days);
  const valid = daysNum !== null && daysNum > 0;

  return (
    <FormShell
      label={leave ? "추가 부여 수정" : "휴가 등록 (받음 · 계획)"}
      valid={valid}
      saving={saving}
      onCancel={onDone}
      onSubmit={async () => {
        setSaving(true);
        const grantedRank =
          type === "consolation" && settings ? rankOn(date > today ? date : today, settings).rank : (leave?.grantedRank ?? null);
        const changes = saveLeaveChanges(
          records,
          {
            type,
            subType: type === "consolation" ? subType : null,
            direction: "granted",
            status: planned ? "planned" : "approved",
            days: daysNum,
            hours: null,
            startDate: date,
            endDate: date,
            boardMonth: showBoardFields && boardMonth ? boardMonth : null,
            boardRound: showBoardFields && boardRound ? (boardRound as BoardRound) : null,
            // 날짜가 바뀌면 포상휴가 유효기간을 새로 세요.
            expiresOn: leave && leave.startDate === date ? (leave.expiresOn ?? null) : null,
            grantedRank,
            reason: reason.trim() || null,
            memo: memo.trim() || null,
          },
          await rowMeta(),
          leave?.id,
        );
        await save(changes);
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
        <Field label="휴가 종류">
          <NativeSelect
            value={type}
            onChange={(e) => {
              const t = e.target.value as LeaveType;
              setType(t);
              setSubType(t === "consolation" ? "unit" : null);
              if (!daysTouched) setDays(t === "consolation" ? String(TYPICAL_UNIT_CONSOLATION_DAYS) : "1");
            }}
            className="mt-1.5"
          >
            {GRANT_TYPES.map((t) => (
              <NativeSelectOption key={t} value={t}>
                {t === "annual" ? "연가 (추가분)" : `${LEAVE_TYPE_LABELS[t]}휴가`}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field label="일수">
          <Input
            type="number"
            inputMode="decimal"
            min={0.5}
            step={0.5}
            value={days}
            onChange={(e) => {
              setDays(e.target.value);
              setDaysTouched(true);
            }}
            className="mt-1.5"
          />
        </Field>
      </div>
      {type === "consolation" && (
        <Field label="위로휴가 종류">
          <NativeSelect
            value={subType ?? "other"}
            onChange={(e) => {
              const st = e.target.value as LeaveSubType;
              setSubType(st);
              if (!daysTouched && st === "unit") setDays(String(TYPICAL_UNIT_CONSOLATION_DAYS));
            }}
            className="mt-1.5"
          >
            <NativeSelectOption value="unit">근무지 위로 (보통 6일 · 해당 계급 내 사용)</NativeSelectOption>
            <NativeSelectOption value="recruit">신병위로 (기본 외 추가분)</NativeSelectOption>
            <NativeSelectOption value="other">기타 위로 (해당 계급 내 사용)</NativeSelectOption>
          </NativeSelect>
        </Field>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Field label={planned ? "받을 날 (예상)" : "부여일"}>
          <Input type="date" required value={date} onChange={(e) => setDate(e.target.value || today)} className="mt-1.5" />
        </Field>
        <Field label="사유 (선택)">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="예: 사격 특급" className="mt-1.5" />
        </Field>
      </div>
      {showBoardFields && (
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
              <NativeSelectOption value="">직접 부여</NativeSelectOption>
            </NativeSelect>
          </Field>
        </div>
      )}
      <Field label="메모 (선택)">
        <Input value={memo} onChange={(e) => setMemo(e.target.value)} className="mt-1.5" />
      </Field>
    </FormShell>
  );
}

// 출타 목록 ---------------------------------------------------------------------

/** 목록 보기: 전체 / 대분류(휴가·외출) / 세부 종류 */
type LeaveFilter = "all" | LeaveCategory | LeaveKind;

function LeaveListCard({ records, today, nowTime }: { records: MililogRecords; today: ISODate; nowTime?: string }) {
  const [editing, setEditing] = useState<Leave | "new" | null>(null);
  const [filter, setFilter] = useState<LeaveFilter>("vacation");
  const used = useMemo(() => records.leaves.filter(isActualUsedLeave), [records.leaves]);
  const groups = useMemo(() => countLeavesByKind(used), [used]);
  const kindCounts = groups.flatMap((g) => g.kinds);
  // 고른 종류의 기록이 다 지워지면 대분류(없으면 전체)로 돌아가요.
  const active: LeaveFilter =
    filter === "all" || groups.some((g) => g.category === filter) || kindCounts.some((k) => k.kind === filter)
      ? filter
      : filter !== "vacation" && filter !== "outing" && groups.some((g) => g.category === leaveKindCategory(filter))
        ? leaveKindCategory(filter)
        : "all";
  const activeCategory: LeaveCategory | null =
    active === "all" ? null : active === "vacation" || active === "outing" ? active : leaveKindCategory(active);
  const activeKind: LeaveKind | null = active === "all" || active === "vacation" || active === "outing" ? null : active;
  const list = useMemo(
    () =>
      sortByDateDesc(
        active === "all"
          ? used
          : active === "vacation" || active === "outing"
            ? used.filter((l) => (l.type === "outing" ? "outing" : "vacation") === active)
            : used.filter((l) => leaveKindOf(l) === active),
      ),
    [used, active],
  );
  const chains = useMemo(() => buildLeaveChains(used), [used]);
  const displayBlocks = useMemo(() => groupLeavesForDisplay(list, chains), [list, chains]);
  const group = activeCategory ? groups.find((g) => g.category === activeCategory) : undefined;
  const selectedKind = activeKind ? kindCounts.find((k) => k.kind === activeKind) : undefined;

  let summaryText: string | null = null;
  if (selectedKind) {
    summaryText = selectedKind.kind.startsWith("outing:")
      ? `${LEAVE_KIND_FULL_LABELS[selectedKind.kind]} ${selectedKind.count}건`
      : `${LEAVE_KIND_FULL_LABELS[selectedKind.kind]} ${selectedKind.count}건 · 합계 ${selectedKind.amount}일`;
  } else if (group) {
    const parts = group.kinds.map((k) =>
      k.kind.startsWith("outing:") ? `${LEAVE_KIND_LABELS[k.kind]} ${k.count}건` : `${LEAVE_KIND_LABELS[k.kind]} ${k.amount}일`,
    );
    summaryText = `${LEAVE_CATEGORY_LABELS[group.category]} ${group.count}건 · ${parts.join(" · ")}`;
  }

  const defaultKind: LeaveKind | undefined = activeKind ?? (activeCategory === "outing" ? "outing:regular" : undefined);

  return (
    <Card>
      <CardTitle
        icon={<ClipboardList />}
        action={
          editing === null && (
            <button type="button" onClick={() => setEditing("new")} className={btnPill}>
              <CalendarPlus size={15} strokeWidth={2.2} aria-hidden="true" />
              추가
            </button>
          )
        }
      >
        기록
      </CardTitle>
      {editing !== null && (
        <LeaveBatchForm
          key={editing === "new" ? "new" : editing.id}
          records={records}
          today={today}
          nowTime={nowTime}
          leave={editing === "new" ? null : editing}
          defaultKind={defaultKind}
          onDone={() => setEditing(null)}
        />
      )}
      {used.length > 0 && (
        <div className="mb-2 space-y-1.5">
          <FilterChips
            label="출타 대분류별 보기"
            value={activeCategory ?? "all"}
            onChange={(v) => setFilter(v)}
            items={[
              { value: "all" as const, label: "전체", count: used.length },
              ...groups.map((g) => ({ value: g.category, label: LEAVE_CATEGORY_LABELS[g.category], count: g.count })),
            ]}
          />
          {group && group.kinds.length > 1 && (
            <FilterChips
              label={`${LEAVE_CATEGORY_LABELS[group.category]} 세부 종류별 보기`}
              value={activeKind ?? group.category}
              onChange={(v) => setFilter(v)}
              items={[
                { value: group.category, label: `${LEAVE_CATEGORY_LABELS[group.category]} 전체` },
                ...group.kinds.map((k) => ({ value: k.kind, label: LEAVE_KIND_LABELS[k.kind], count: k.count })),
              ]}
            />
          )}
          {summaryText && (
            <p className="tabular mt-1.5 px-1 text-[12.5px] text-faint" data-testid="leave-filter-summary">
              {summaryText}
            </p>
          )}
        </div>
      )}
      {list.length === 0 ? (
        <EmptyRow>아직 기록이 없어요.</EmptyRow>
      ) : (
        <ul key={String(active)} className="tab-swap divide-y divide-border" aria-label="출타 기록">
          {displayBlocks.map((block) =>
            block.kind === "chain" ? (
              <LeaveChainBlock
                key={block.id}
                items={block.items}
                onEdit={(l) => setEditing(l)}
                records={records}
                today={today}
                nowTime={nowTime}
              />
            ) : (
              <LeaveRow
                key={block.item.id}
                leave={block.item}
                onEdit={() => setEditing(block.item)}
                records={records}
                today={today}
                nowTime={nowTime}
                chainedElsewhere={chains.has(block.item.id)}
              />
            ),
          )}
        </ul>
      )}
    </Card>
  );
}

function leaveAmount(l: Leave): string {
  if (l.type === "outing") return "";
  if (l.type === "overnight") return `${leaveDaysOf(l)}일`;
  return l.days !== null ? `${l.days}일` : "";
}

const STAGE_TONE = { upcoming: "primary", ongoing: "success", done: "muted", cancelled: "destructive" } as const;

type DisplayBlock =
  | { kind: "single"; item: Leave }
  | { kind: "chain"; id: string; items: Leave[] };

function groupLeavesForDisplay(list: Leave[], chains: Map<string, LeaveChain>): DisplayBlock[] {
  // 연속 출타 사이에 외출(붙여쓰기 대상 아님)이 끼어 있어도 한 블록으로 모아요.
  const blocks: DisplayBlock[] = [];
  const chainBlocks = new Map<string, Extract<DisplayBlock, { kind: "chain" }>>();
  for (const item of list) {
    const chain = chains.get(item.id);
    if (!chain) {
      blocks.push({ kind: "single", item });
      continue;
    }
    const existing = chainBlocks.get(chain.id);
    if (existing) {
      existing.items.push(item);
    } else {
      const block = { kind: "chain" as const, id: chain.id, items: [item] };
      chainBlocks.set(chain.id, block);
      blocks.push(block);
    }
  }
  return blocks.map((b) => (b.kind === "chain" && b.items.length < 2 ? { kind: "single", item: b.items[0] } : b));
}

function LeaveChainBlock({
  items,
  onEdit,
  records,
  today,
  nowTime,
}: {
  items: Leave[];
  onEdit: (l: Leave) => void;
  records: MililogRecords;
  today: ISODate;
  nowTime?: string;
}) {
  const starts = items.map((i) => i.startDate!).sort();
  const ends = items.map((i) => i.endDate ?? i.startDate!).sort();
  const first = starts[0];
  const last = ends[ends.length - 1];
  const period = first === last ? shortDate(first) : `${shortDate(first)} – ${shortDate(last)}`;
  const totalDays = items.reduce((sum, i) => sum + (i.type === "outing" ? 0 : (leaveDaysOf(i) ?? 0)), 0);
  const summaryParts = [`${items.length}건 연속`, period, totalDays > 0 ? `총 ${totalDays}일` : ""].filter(Boolean);

  return (
    <li className="py-3" data-testid="leave-chain">
      <div className="overflow-hidden rounded-lg border border-primary/25 border-l-[3px] border-l-primary bg-primary/[0.04]">
        <p className="tabular flex items-center gap-1.5 border-b border-primary/15 px-3 py-2 text-[12px] font-semibold text-primary">
          <Link2 className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{summaryParts.join(" · ")}</span>
        </p>
        <ul className="divide-y divide-border px-3">
          {items.map((l, idx) => (
            <LeaveRow
              key={l.id}
              leave={l}
              onEdit={() => onEdit(l)}
              records={records}
              today={today}
              nowTime={nowTime}
              chainPos={idx === 0 ? "first" : idx === items.length - 1 ? "last" : "middle"}
            />
          ))}
        </ul>
      </div>
    </li>
  );
}

function LeaveRow({
  leave: l,
  onEdit,
  records,
  today,
  nowTime,
  chainPos,
  chainedElsewhere,
}: {
  leave: Leave;
  onEdit: () => void;
  records: MililogRecords;
  today: ISODate;
  nowTime?: string;
  chainPos?: "first" | "middle" | "last";
  chainedElsewhere?: boolean;
}) {
  const stage = leaveStage(l, today, nowTime);
  const title = l.reason?.trim() || leaveTitle(l);
  const period = l.startDate
    ? l.endDate && l.endDate !== l.startDate
      ? `${shortDate(l.startDate)} – ${shortDate(l.endDate)}`
      : shortDate(l.startDate)
    : "기간 없음";
  const linkedGrant = l.grantId ? records.leaves.find((g) => g.id === l.grantId) : undefined;
  const kindLabel = leaveTitle({ type: l.type, subType: l.subType, direction: "used" });
  // 휴가 추가 목록처럼 첫 줄은 종류·기간·일수, 둘째 줄은 어느 휴가에서 썼는지 (둘 다 한 줄로 잘라요)
  const sub = [kindLabel, period, leaveAmount(l)].filter(Boolean);
  const detail = linkedGrant ? `${grantDisplayTitle(linkedGrant)}에서 사용` : "";

  const onDelete = async () => {
    if (!(await confirmDialog(`"${title}" 기록을 지울까요?\n캘린더에 연결된 일정도 같이 지워요.`))) return;
    await save(deleteLeaveChanges(records, l.id));
  };
  return (
    <li className={chainPos ? "flex items-center gap-2 py-2.5" : "flex items-center gap-2 py-3"}>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p className="flex min-w-0 flex-1 items-center gap-1.5 text-[15px] font-semibold">
            <span className={stage === "cancelled" ? "min-w-0 truncate text-muted-foreground line-through" : "min-w-0 truncate"}>{title}</span>
            {stage !== "done" && <Badge tone={STAGE_TONE[stage]}>{LEAVE_STAGE_LABELS[stage]}</Badge>}
            {chainedElsewhere && <Badge tone="muted">붙여씀</Badge>}
          </p>
          <IconButton kind="edit" label={`${title} 수정`} onClick={onEdit} />
          <IconButton kind="delete" label={`${title} 삭제`} onClick={onDelete} />
        </div>
        <p className="tabular truncate text-[12.5px] text-faint">{sub.join(" · ")}</p>
        {detail && <p className="tabular truncate text-[12.5px] text-faint">{detail}</p>}
      </div>
    </li>
  );
}
