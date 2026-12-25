"use client";

import { Link2, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useState } from "react";
import { confirmDialog } from "@/components/common/confirm";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import type { MililogRecords } from "@/lib/calendar/records";
import {
  LEAVE_CATEGORY_LABELS,
  LEAVE_KIND_LABELS,
  LEGACY_VACATION_KINDS,
  OUTING_KINDS,
  VACATION_KINDS,
  leaveKindCategory,
  leaveKindOf,
  leaveKindParts,
  type Leave,
  type LeaveCategory,
  type LeaveKind,
  type LeaveSubType,
  type LeaveType,
} from "@/lib/domain/types";
import type { ISODate } from "@/lib/military";
import {
  LEAVE_STAGE_LABELS,
  defaultLeaveDays,
  defaultLeaveInputDays,
  defaultOutingHours,
  formatGrantOptionLabel,
  isGrantTrackedLeaveType,
  leaveChainOf,
  leaveStage,
  nextChainStart,
  outingDefaultWindow,
  saveLeaveBatchChanges,
  storedLeaveStatus,
  isActualUsedLeave,
  summarizeGrantUsageForDrafts,
  validatePassUsage,
  type LeaveBatchItem,
  type LeaveStage,
} from "@/lib/tracker";
import { cn } from "@/lib/utils";
import { Field, FilterChips, FormShell, rowMeta, save, shortDate } from "./shared";

/** 대분류를 바꿀 때 처음 고를 세부 종류 */
const FIRST_KIND: Record<LeaveCategory, LeaveKind> = { vacation: "annual", outing: "outing:regular" };

/** 팝업 안 출타 한 건의 입력 상태 */
export interface LeaveDraft {
  key: string;
  original: Leave | null;
  kind: LeaveKind;
  overnightSub: LeaveSubType;
  start: ISODate;
  end: ISODate;
  grantId: string;
  reason: string;
  memo: string;
  cancelled: boolean;
  /** 기존 기록을 지우려고 표시함 (저장할 때 지워요) */
  removed: boolean;
}

let draftSeq = 0;
const draftKey = () => `draft-${++draftSeq}`;

function draftFromLeave(l: Leave, today: ISODate): LeaveDraft {
  return {
    key: l.id,
    original: l,
    kind: leaveKindOf(l),
    overnightSub: l.type === "overnight" && l.subType === "other" ? "other" : "regular",
    start: l.startDate ?? today,
    end: l.endDate ?? l.startDate ?? today,
    grantId: l.grantId ?? "",
    reason: l.reason ?? "",
    memo: l.memo ?? "",
    cancelled: l.status === "cancelled",
    removed: false,
  };
}

function newDraft(kind: LeaveKind, start: ISODate): LeaveDraft {
  return {
    key: draftKey(),
    original: null,
    kind,
    overnightSub: "regular",
    start,
    end: start,
    grantId: "",
    reason: "",
    memo: "",
    cancelled: false,
    removed: false,
  };
}

/**
 * 팝업을 열 때의 출타 목록. 고치는 출타가 붙여쓴 연속 출타면 묶음 전체를 시작일 순으로 함께 열어요.
 * 외출은 붙여쓰기 대상이 아니라 자기 하나만 열어요.
 */
export function initialLeaveDrafts(records: MililogRecords, leave: Leave | null, today: ISODate, defaultKind?: LeaveKind): LeaveDraft[] {
  if (!leave) return [newDraft(defaultKind ?? "annual", today)];
  const used = records.leaves.filter(isActualUsedLeave);
  return leaveChainOf(used, leave).map((l) => draftFromLeave(l, today));
}

/** 입력값에서 계산되는 값 */
export function deriveDraft(d: LeaveDraft, today: ISODate, nowTime?: string) {
  const parts = leaveKindParts(d.kind);
  const type: LeaveType = parts.type;
  const o = d.original;
  const subType: LeaveSubType | null =
    type === "overnight" ? d.overnightSub : type === "outing" ? parts.subType : o?.type === type ? (o.subType ?? null) : null;
  const isOuting = type === "outing";
  const isOvernight = type === "overnight";
  const effectiveEnd = isOuting || d.end < d.start ? d.start : d.end;
  const outingWin = outingDefaultWindow(subType, d.start);
  const autoHours = isOuting ? defaultOutingHours(subType, d.start) : null;
  // 종류·날짜를 그대로 두면 예전에 넣은 일수를 지켜요.
  const sameAsBefore = o && o.type === type && o.startDate === d.start && (o.endDate ?? o.startDate) === effectiveEnd;
  const autoDays = isOuting ? null : sameAsBefore && o.days !== null ? o.days : (defaultLeaveDays(type, d.start, effectiveEnd) ?? 1);
  const shownDays = isOuting ? null : (defaultLeaveInputDays(type, d.start, effectiveEnd) ?? 1);
  const stage: LeaveStage = d.cancelled
    ? "cancelled"
    : leaveStage({ type, subType, hours: autoHours, status: "approved", startDate: d.start, endDate: effectiveEnd }, today, nowTime);
  const valid = !isOvernight || (shownDays ?? 0) > 1;
  return { type, subType, isOuting, isOvernight, effectiveEnd, outingWin, autoHours, autoDays, shownDays, stage, valid };
}

/** 저장할 입력값 (지운 출타는 빼요) */
export function draftsToBatch(drafts: LeaveDraft[], today: ISODate, nowTime: string | undefined, validGrantIds: (d: LeaveDraft) => string): LeaveBatchItem[] {
  return drafts
    .filter((d) => !d.removed)
    .map((d) => {
      const x = deriveDraft(d, today, nowTime);
      return {
        id: d.original?.id,
        input: {
          type: x.type,
          subType: x.subType,
          direction: "used" as const,
          status: storedLeaveStatus(d.cancelled, x.effectiveEnd, today, nowTime, x.isOuting ? x.outingWin.endTime : undefined),
          days: x.autoDays,
          hours: x.autoHours,
          startDate: d.start,
          endDate: x.effectiveEnd,
          grantId: validGrantIds(d) || null,
          reason: d.reason.trim() || null,
          memo: d.memo.trim() || null,
        },
      };
    });
}

/** 탭에 쓰는 짧은 날짜 (예: 6/1) */
const tabDate = (iso: ISODate) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${m}/${d}`;
};

/**
 * 탭 라벨. 종류와 일수(외출은 날짜)를 보여주고, 같은 종류가 여러 개면 번호를 붙여 구분해요.
 * 예: "연가 · 3일", "포상 1 · 2일", "포상 2 · 1일", "외출 · 6/4"
 */
export function draftTabLabels(drafts: LeaveDraft[], today: ISODate, nowTime?: string): Map<string, { title: string; sub: string }> {
  const total = new Map<LeaveKind, number>();
  for (const d of drafts) total.set(d.kind, (total.get(d.kind) ?? 0) + 1);
  const seen = new Map<LeaveKind, number>();
  return new Map(
    drafts.map((d) => {
      const n = (seen.get(d.kind) ?? 0) + 1;
      seen.set(d.kind, n);
      const x = deriveDraft(d, today, nowTime);
      const name = `${LEAVE_KIND_LABELS[d.kind]}${(total.get(d.kind) ?? 0) > 1 ? ` ${n}` : ""}`;
      const title = x.shownDays !== null ? `${name} · ${x.shownDays}일` : name;
      const sub = x.isOuting || x.effectiveEnd === d.start ? tabDate(d.start) : `${tabDate(d.start)}–${tabDate(x.effectiveEnd)}`;
      return [d.key, { title, sub }];
    }),
  );
}

/** 탭을 지운 뒤 옮겨 갈 탭: 오른쪽 이웃, 없으면 왼쪽 이웃 (지운 기록 탭은 건너뛰어요) */
export function activeKeyAfterRemove(drafts: LeaveDraft[], removedKey: string): string | null {
  const i = drafts.findIndex((d) => d.key === removedKey);
  if (i < 0) return null;
  const alive = (d: LeaveDraft) => !d.removed && d.key !== removedKey;
  const next = drafts.slice(i + 1).find(alive) ?? [...drafts.slice(0, i)].reverse().find(alive);
  return next?.key ?? (drafts[i].original ? removedKey : null);
}

/**
 * 출타(사용) 추가·수정 팝업. 붙여쓴 여러 출타를 휴가별 탭으로 나눠 고치고, 탭을 붙여서 추가하거나 지울 수 있어요.
 * 상태는 고르지 않아요: 날짜로 예정 → 출타 중 → 다녀옴이 자동으로 정해지고, 취소만 따로 표시해요.
 */
export function LeaveBatchForm({
  records,
  today,
  nowTime,
  leave,
  defaultKind,
  exportToIcs: initialExport,
  onDone,
}: {
  records: MililogRecords;
  today: ISODate;
  nowTime?: string;
  leave: Leave | null;
  defaultKind?: LeaveKind;
  /** 캘린더에서 열면 구독(.ics) 내보내기 스위치를 함께 보여줘요 */
  exportToIcs?: boolean;
  onDone: () => void;
}) {
  const [drafts, setDrafts] = useState<LeaveDraft[]>(() => initialLeaveDrafts(records, leave, today, defaultKind));
  const [exportToIcs, setExportToIcs] = useState(initialExport ?? true);
  const [saving, setSaving] = useState(false);
  const [activeKey, setActiveKey] = useState<string>(() => (leave && drafts.some((d) => d.key === leave.id) ? leave.id : drafts[0].key));

  const active = drafts.filter((d) => !d.removed);
  const removedExisting = drafts.filter((d) => d.removed && d.original);
  const editingIds = drafts.flatMap((d) => (d.original ? [d.original.id] : []));
  const derived = new Map(drafts.map((d) => [d.key, deriveDraft(d, today, nowTime)]));

  const patch = (key: string, p: Partial<LeaveDraft>) => setDrafts((list) => list.map((d) => (d.key === key ? { ...d, ...p } : d)));
  const removeDraft = (d: LeaveDraft) => {
    const nextKey = activeKeyAfterRemove(drafts, d.key);
    setDrafts((list) => (d.original ? list.map((x) => (x.key === d.key ? { ...x, removed: true } : x)) : list.filter((x) => x.key !== d.key)));
    if (nextKey) setActiveKey(nextKey);
  };
  const addDraft = () => {
    const alive = drafts.filter((d) => !d.removed);
    const last = alive.reduce<LeaveDraft | null>((m, d) => {
      const e = deriveDraft(d, today, nowTime).effectiveEnd;
      return !m || e > deriveDraft(m, today, nowTime).effectiveEnd ? d : m;
    }, null);
    const start = last ? nextChainStart({ startDate: last.start, endDate: deriveDraft(last, today, nowTime).effectiveEnd }) : today;
    const lastKind = last && leaveKindCategory(last.kind) === "vacation" ? last.kind : "annual";
    const added = newDraft(lastKind, start);
    setDrafts((list) => [...list, added]);
    setActiveKey(added.key);
  };

  const grantOptionsOf = (d: LeaveDraft) => {
    const x = derived.get(d.key)!;
    if (!isGrantTrackedLeaveType(x.type)) return [];
    const others = active
      .filter((o) => o.key !== d.key && !o.cancelled && derived.get(o.key)!.type === x.type)
      .map((o) => ({ grantId: o.grantId || null, days: derived.get(o.key)!.shownDays }));
    return summarizeGrantUsageForDrafts(records.leaves, x.type, editingIds, others).filter(
      (g) => g.remaining > 0 || g.grant.id === d.grantId,
    );
  };
  const effectiveGrantId = (d: LeaveDraft) => (grantOptionsOf(d).some((g) => g.grant.id === d.grantId) ? d.grantId : "");

  const valid = active.every((d) => derived.get(d.key)!.valid) && (active.length > 0 || removedExisting.length > 0);
  const multi = drafts.length > 1;
  const label = leave ? (multi ? "연속 출타 수정" : "출타 수정") : multi ? "새 출타 (여러 건)" : "새 출타";

  const tabLabels = draftTabLabels(drafts, today, nowTime);
  const currentIndex = Math.max(0, drafts.findIndex((d) => d.key === activeKey));
  const current = drafts[currentIndex];

  const sorted = [...active].sort((a, b) => a.start.localeCompare(b.start));
  const totalDays = active.reduce((sum, d) => sum + (d.cancelled ? 0 : (derived.get(d.key)!.shownDays ?? 0)), 0);
  const periodText =
    sorted.length > 0
      ? `${shortDate(sorted[0].start)} – ${shortDate(sorted.reduce((m, d) => (derived.get(d.key)!.effectiveEnd > m ? derived.get(d.key)!.effectiveEnd : m), sorted[0].start))}`
      : "";

  return (
    <FormShell
      label={label}
      valid={valid}
      saving={saving}
      onCancel={onDone}
      onSubmit={async () => {
        if (removedExisting.length > 0) {
          const names = removedExisting.map((d) => `"${d.original!.reason?.trim() || LEAVE_KIND_LABELS[leaveKindOf(d.original!)]}"`).join(", ");
          if (!(await confirmDialog(`${names} 기록을 지울까요?\n캘린더에 연결된 일정도 같이 지워요.`))) return;
        }
        setSaving(true);
        const changes = saveLeaveBatchChanges(
          records,
          draftsToBatch(drafts, today, nowTime, effectiveGrantId),
          removedExisting.map((d) => d.original!.id),
          await rowMeta(),
          initialExport === undefined ? {} : { exportToIcs },
        );
        await save(changes);
        setSaving(false);
        onDone();
      }}
    >
      {active.length > 1 && (
        <p className="tabular flex items-center gap-1.5 text-[13px] font-semibold text-primary" data-testid="leave-batch-summary">
          <Link2 className="size-3.5" aria-hidden="true" />
          {`${active.length}건 · ${periodText}${totalDays > 0 ? ` · 총 ${totalDays}일` : ""}`}
        </p>
      )}
      <div className="-mx-1 flex items-stretch gap-1 border-b border-border" data-testid="leave-batch-tabs">
        <div role="tablist" aria-label="휴가별 탭" className="flex min-w-0 flex-1 gap-1 overflow-x-auto px-1 pb-px [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {drafts.map((d, i) => {
            const t = tabLabels.get(d.key)!;
            const selected = d.key === current.key;
            return (
              <button
                key={d.key}
                type="button"
                role="tab"
                id={`leave-tab-${d.key}`}
                aria-selected={selected}
                aria-controls="leave-batch-panel"
                onClick={() => setActiveKey(d.key)}
                onKeyDown={(e) => {
                  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
                  e.preventDefault();
                  const j = (i + (e.key === "ArrowRight" ? 1 : drafts.length - 1)) % drafts.length;
                  setActiveKey(drafts[j].key);
                  document.getElementById(`leave-tab-${drafts[j].key}`)?.focus();
                }}
                className={cn(
                  "tabular -mb-px flex shrink-0 flex-col items-start rounded-t-md border border-b-0 px-2.5 pt-1.5 pb-1 text-left transition-colors",
                  selected ? "border-border bg-background" : "border-transparent text-muted-foreground hover:text-foreground",
                  selected && "shadow-[inset_0_2px_0_var(--color-primary)]",
                )}
              >
                <span className={cn("whitespace-nowrap text-[13px] font-bold", d.removed && "text-destructive line-through")}>{t.title}</span>
                <span className={cn("whitespace-nowrap text-[11px] font-medium text-muted-foreground", d.removed && "line-through")}>{t.sub}</span>
              </button>
            );
          })}
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={addDraft} className="shrink-0 self-center text-primary" aria-label="붙여서 휴가 탭 추가">
          <Plus className="size-4" aria-hidden="true" />
          추가
        </Button>
      </div>
      <div role="tabpanel" id="leave-batch-panel" aria-labelledby={`leave-tab-${current.key}`}>
        {current.removed ? (
          <div className="flex items-center justify-between gap-2 rounded-md border border-dashed border-destructive/50 px-3 py-2.5 text-[13px]">
            <span className="truncate text-muted-foreground line-through">
              {current.original?.reason?.trim() || LEAVE_KIND_LABELS[current.kind]} · {shortDate(current.start)}
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={() => patch(current.key, { removed: false })}>
              <RotateCcw className="size-3.5" aria-hidden="true" />
              되돌리기
            </Button>
          </div>
        ) : (
          <DraftFields
            key={current.key}
            draft={current}
            index={currentIndex}
            multi={multi}
            records={records}
            today={today}
            derived={derived.get(current.key)!}
            grantOptions={grantOptionsOf(current)}
            effectiveGrantId={effectiveGrantId(current)}
            canRemove={drafts.length > 1 || Boolean(current.original)}
            onChange={(p) => patch(current.key, p)}
            onRemove={() => removeDraft(current)}
          />
        )}
      </div>
      {initialExport !== undefined && (
        <label className="flex items-center justify-between gap-3 border-y border-border py-3">
          <span>
            <span className="block text-[15px] font-medium">구독 캘린더에 보내기</span>
            <span className="block text-[12px] text-muted-foreground">.ics 구독 주소에 이 출타 일정을 포함해요</span>
          </span>
          <Switch checked={exportToIcs} onCheckedChange={setExportToIcs} />
        </label>
      )}
    </FormShell>
  );
}

function DraftFields({
  draft: d,
  index,
  multi,
  records,
  today,
  derived: x,
  grantOptions,
  effectiveGrantId,
  canRemove,
  onChange,
  onRemove,
}: {
  draft: LeaveDraft;
  index: number;
  multi: boolean;
  records: MililogRecords;
  today: ISODate;
  derived: ReturnType<typeof deriveDraft>;
  grantOptions: ReturnType<typeof summarizeGrantUsageForDrafts>;
  effectiveGrantId: string;
  canRemove: boolean;
  onChange: (p: Partial<LeaveDraft>) => void;
  onRemove: () => void;
}) {
  const initialKind = d.original ? leaveKindOf(d.original) : d.kind;
  const category = leaveKindCategory(d.kind);
  // 청원·기타는 예전 데이터 호환용: 그 종류 기록이 있을 때만 보여요.
  const legacyKinds = LEGACY_VACATION_KINDS.filter((k) => k === initialKind || records.leaves.some((l) => l.type === k));
  const kindOptions: LeaveKind[] =
    category === "vacation" ? [...VACATION_KINDS, ...legacyKinds] : OUTING_KINDS.map((k) => `outing:${k}` as const);
  const prefix = multi ? `${index + 1}번째 ` : "";
  const passWarnings = d.cancelled
    ? []
    : validatePassUsage(records.leaves, { type: x.type, subType: x.subType, direction: "used", status: "approved", startDate: d.start }, d.original?.id);
  const selectedGrant = grantOptions.find((g) => g.grant.id === effectiveGrantId);

  return (
    <fieldset className="min-w-0 space-y-4" aria-label={`${prefix}출타`}>
      {multi && (
        <div className="flex items-center justify-between gap-2">
          <p className="tabular truncate text-[13px] font-bold">
            {index + 1}번째 · {LEAVE_KIND_LABELS[d.kind]}
            <span className="ml-1.5 font-medium text-muted-foreground">
              {x.isOuting || x.effectiveEnd === d.start ? shortDate(d.start) : `${shortDate(d.start)} – ${shortDate(x.effectiveEnd)}`}
              {x.shownDays !== null ? ` · ${x.shownDays}일` : ""}
            </span>
          </p>
          {canRemove && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onRemove}
              aria-label={`${prefix}출타 삭제`}
              className="shrink-0 text-faint hover:bg-destructive-soft hover:text-destructive"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              탭 삭제
            </Button>
          )}
        </div>
      )}
      <div className="space-y-2" data-testid="leave-kind-picker">
        <div role="radiogroup" aria-label={`${prefix}출타 대분류`} className="grid grid-cols-2 rounded-md border border-input p-0.5">
          {(["vacation", "outing"] as const).map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={category === c}
              onClick={() => category !== c && onChange({ kind: FIRST_KIND[c] })}
              className={
                category === c
                  ? "h-9 rounded-[5px] bg-foreground text-[14px] font-bold text-background"
                  : "h-9 rounded-[5px] text-[14px] font-semibold text-muted-foreground hover:text-foreground"
              }
            >
              {LEAVE_CATEGORY_LABELS[c]}
            </button>
          ))}
        </div>
        <FilterChips
          label={`${prefix}${LEAVE_CATEGORY_LABELS[category]} 종류`}
          value={d.kind}
          onChange={(k) => onChange({ kind: k })}
          items={kindOptions.map((k) => ({ value: k, label: LEAVE_KIND_LABELS[k] }))}
        />
        {x.isOvernight && (
          <Field label="외박 구분">
            <NativeSelect value={d.overnightSub} onChange={(e) => onChange({ overnightSub: e.target.value as LeaveSubType })} className="mt-1.5">
              <NativeSelectOption value="regular">정기외박 (분기 1회)</NativeSelectOption>
              <NativeSelectOption value="other">기타 외박</NativeSelectOption>
            </NativeSelect>
          </Field>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Field label={x.isOuting ? "날짜" : "시작일"}>
          <Input
            type="date"
            required
            value={d.start}
            onChange={(e) => {
              const s = e.target.value || today;
              onChange({ start: s, end: d.end < s || x.isOuting ? s : d.end });
            }}
            className="mt-1.5"
          />
        </Field>
        {!x.isOuting && (
          <Field label="복귀일">
            <Input type="date" min={d.start} value={d.end} onChange={(e) => onChange({ end: e.target.value || d.start })} className="mt-1.5" />
          </Field>
        )}
      </div>
      {!x.isOuting && (
        <p className="tabular text-xs text-muted-foreground">
          {x.isOvernight && (x.shownDays ?? 0) <= 1 ? (
            <span className="font-medium text-destructive">외박은 복귀일을 시작일 다음 날 이후로 골라 주세요.</span>
          ) : (
            `기간 자동 계산: ${x.shownDays}일`
          )}
        </p>
      )}
      {passWarnings.length > 0 && (
        <div role="alert" className="space-y-1 border-l-2 border-destructive py-0.5 pl-3 text-xs font-medium text-destructive">
          {passWarnings.map((w) => (
            <p key={w}>{w}</p>
          ))}
        </div>
      )}

      <Field label="이름 (선택)">
        <Input value={d.reason} onChange={(e) => onChange({ reason: e.target.value })} placeholder={x.isOuting ? "예: 면회 외출" : "예: 1차 정기휴가"} className="mt-1.5" />
      </Field>
      {grantOptions.length > 0 && (
        <div className="space-y-1.5">
          <Field label="사용할 부여 항목">
            <NativeSelect value={effectiveGrantId} onChange={(e) => onChange({ grantId: e.target.value })} className="mt-1.5">
              <NativeSelectOption value="">선택 안 함 (전체에서 차감)</NativeSelectOption>
              {grantOptions.map((g) => (
                <NativeSelectOption key={g.grant.id} value={g.grant.id}>
                  {formatGrantOptionLabel(g)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          {selectedGrant && x.shownDays !== null && selectedGrant.remaining < x.shownDays && (
            <p className="text-xs font-medium text-destructive">선택한 항목 잔여({selectedGrant.remaining}일)보다 많이 써요.</p>
          )}
        </div>
      )}
      <Field label="메모 (선택)">
        <Input value={d.memo} onChange={(e) => onChange({ memo: e.target.value })} className="mt-1.5" />
      </Field>

      <div className="flex items-center justify-between gap-3 border-y border-border py-3">
        <p className="text-[13px] text-muted-foreground">
          상태 <b className="text-foreground">{LEAVE_STAGE_LABELS[x.stage]}</b>
        </p>
        <div className="flex shrink-0 items-center gap-1">
          {d.original && (
            <label className="flex items-center gap-1.5 text-[13px] font-semibold">
              <input
                type="checkbox"
                checked={d.cancelled}
                onChange={(e) => onChange({ cancelled: e.target.checked })}
                className="size-4 accent-destructive"
              />
              취소됨
            </label>
          )}
          {!multi && canRemove && d.original && (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onRemove}
              aria-label="출타 삭제"
              className="text-faint hover:bg-destructive-soft hover:text-destructive"
            >
              <Trash2 />
            </Button>
          )}
        </div>
      </div>
    </fieldset>
  );
}
