"use client";

import { CalendarClock, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { Card, CardTitle, Column, MonthNav, PageColumns, PageHeader } from "@/components/common/ui";
import type { MililogRecords } from "@/lib/calendar/records";
import { kstDateOf, kstDateTimeISO, kstMidnightISO, kstTimeOf, parseInstant } from "@/lib/calendar/time";
import type { Duty, DutyKind } from "@/lib/domain/types";
import { useRecords, useToday } from "@/lib/hooks/use-service";
import { guessDutyKind } from "@/lib/calendar/classify";
import { addDays, addMonthsToYearMonth, parseISODate, type ISODate } from "@/lib/military";
import {
  DUTY_KIND_NAMES,
  deleteDutyChanges,
  dutyMinutes,
  dutyMonth,
  formatMinutes,
  formatOvertimeHours,
  isMidnightSpan,
  minutesToOvertimeHours,
  parseOvertimeHoursToMinutes,
  saveDutyChanges,
  sortDutiesDesc,
  summarizeDuties,
  tripDays,
  type DutyTotals,
} from "@/lib/tracker";
import { Badge, EmptyRow, Field, FormShell, IconButton, PageSkeleton, Stat, btnPill, rowMeta, save, shortDate } from "./shared";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { confirmDialog } from "@/components/common/confirm";

export function DutyPage() {
  const records = useRecords();
  const today = useToday();
  if (!records || !today) return <PageSkeleton />;
  return <DutyView records={records} today={today} />;
}

const KIND_TONE: Record<DutyKind, "muted" | "highlight" | "primary"> = {
  duty: "muted",
  mess_duty: "muted",
  business_trip: "highlight",
  overtime: "primary",
};

export function DutyView({ records, today }: { records: MililogRecords; today: ISODate }) {
  const t = parseISODate(today);
  const [ym, setYm] = useState({ year: t.year, month: t.month });
  const [editing, setEditing] = useState<Duty | "new" | null>(null);
  const month = `${ym.year}-${String(ym.month).padStart(2, "0")}`;
  const summary = useMemo(() => summarizeDuties(records.duties, month), [records.duties, month]);
  const list = useMemo(() => sortDutiesDesc(records.duties.filter((d) => dutyMonth(d) === month)), [records.duties, month]);
  const [slideDir, setSlideDir] = useState<1 | -1>(1);
  const move = (delta: number) => {
    setSlideDir(delta > 0 ? 1 : -1);
    setYm(addMonthsToYearMonth(ym.year, ym.month, delta));
  };
  const dirAttr = slideDir > 0 ? "next" : "prev";
  const isThisMonth = ym.year === t.year && ym.month === t.month;

  return (
    <div className="space-y-3 lg:space-y-5">
      <PageHeader title="근무" />

      <PageColumns wide>
        <Column sticky>
          <Card>
            <div className="mb-4">
              <MonthNav label={<span key={month} className="month-title-slide" data-dir={dirAttr}>{`${ym.year}년 ${ym.month}월`}</span>} onPrev={() => move(-1)} onNext={() => move(1)} />
            </div>
            <div className="overflow-x-clip">
              <div key={month} className="month-slide" data-dir={dirAttr}>
                <Totals totals={summary.month} testId="duty-month" />
              </div>
            </div>
            <p className="tabular mt-5 text-[12.5px] leading-relaxed text-faint" data-testid="duty-total">
              누적 · 당직 {summary.total.dutyCount}회 · 식기 {summary.total.messCount}회 · 출장 {summary.total.tripDays}일 · 초과{" "}
              {formatOvertimeHours(summary.total.overtimeMinutes)}
            </p>
          </Card>
        </Column>

        <Column>
          <Card>
            <CardTitle
              icon={<CalendarClock />}
              action={
                editing === null && (
                  <button type="button" onClick={() => setEditing("new")} className={btnPill}>
                    <Plus size={15} strokeWidth={2.4} aria-hidden="true" />
                    추가
                  </button>
                )
              }
            >
              {isThisMonth ? "이번 달" : `${ym.month}월`}
            </CardTitle>
            {editing !== null && (
              <DutyForm
                key={editing === "new" ? "new" : editing.id}
                records={records}
                defaultDate={isThisMonth ? today : `${month}-01`}
                duty={editing === "new" ? null : editing}
                onDone={() => setEditing(null)}
              />
            )}
            {list.length === 0 ? (
              <EmptyRow>기록 없음</EmptyRow>
            ) : (
              <ul className="divide-y divide-border" aria-label="근무 기록">
                {list.map((d) => (
                  <DutyRow key={d.id} duty={d} records={records} onEdit={() => setEditing(d)} />
                ))}
              </ul>
            )}
          </Card>
        </Column>
      </PageColumns>
    </div>
  );
}

function Totals({ totals, testId }: { totals: DutyTotals; testId: string }) {
  return (
    <div className="ledger-grid grid-cols-2 border-y border-border sm:grid-cols-4 lg:grid-cols-2" data-testid={testId}>
      <Stat label="당직" value={totals.dutyCount} unit="회" />
      <Stat label="식기" value={totals.messCount} unit="회" />
      <Stat label="출장" value={totals.tripDays} unit="일" sub={`${totals.tripCount}건`} />
      <Stat
        label="초과근무"
        value={minutesToOvertimeHours(totals.overtimeMinutes)}
        unit="시간"
        sub={`${totals.overtimeCount}회`}
      />
    </div>
  );
}

function describe(d: Duty): string {
  if (d.kind === "business_trip") {
    const first = kstDateOf(d.startAt);
    const days = tripDays(d);
    const last = addDays(first, days - 1);
    return `${days > 1 ? `${shortDate(first)} – ${shortDate(last)}` : shortDate(first)} · ${days}일`;
  }
  const time = d.endAt ? `${kstTimeOf(d.startAt)}–${kstTimeOf(d.endAt)}` : kstTimeOf(d.startAt);
  const mins = dutyMinutes(d);
  const duration = d.kind === "overtime" ? formatOvertimeHours(mins) : formatMinutes(mins);
  return `${shortDate(kstDateOf(d.startAt))} ${time}${mins ? ` · ${duration}` : ""}`;
}

function DutyRow({ duty: d, records, onEdit }: { duty: Duty; records: MililogRecords; onEdit: () => void }) {
  const onDelete = async () => {
    if (!(await confirmDialog(`"${d.title}" 기록을 지울까요?`))) return;
    await save(deleteDutyChanges(records, d.id));
  };
  return (
    <li className="flex items-center gap-2 py-3">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-[15px] font-semibold">
          <span className="truncate">{d.title}</span>
          <Badge tone={KIND_TONE[d.kind]}>{DUTY_KIND_NAMES[d.kind]}</Badge>
        </p>
        <p className="tabular mt-0.5 truncate text-[13px] text-muted-foreground">
          {describe(d)}
          {d.location && ` · ${d.location}`}
        </p>
      </div>
      <IconButton kind="edit" label={`${d.title} 수정`} onClick={onEdit} />
      <IconButton kind="delete" label={`${d.title} 삭제`} onClick={onDelete} />
    </li>
  );
}

const PLACEHOLDER: Record<DutyKind, string> = {
  duty: "예: 불침번, 당직병, CCTV",
  mess_duty: "예: 아침 식기, 배식",
  business_trip: "예: 사단 출장",
  overtime: "예: 야간 작업",
};

export function DutyForm({
  records,
  defaultDate,
  duty,
  onDone,
}: {
  records: MililogRecords;
  defaultDate: ISODate;
  duty: Duty | null;
  onDone: () => void;
}) {
  const initialAllDay = duty ? isMidnightSpan(duty) : false;
  const [kind, setKind] = useState<DutyKind>(duty?.kind ?? "duty");
  const [kindTouched, setKindTouched] = useState(false);
  const [title, setTitle] = useState(duty?.title ?? "");
  const [date, setDate] = useState<ISODate>(duty ? kstDateOf(duty.startAt) : defaultDate);
  const [endDate, setEndDate] = useState<ISODate>(
    duty?.endAt
      ? initialAllDay
        ? kstDateOf(parseInstant(duty.endAt) - 1)
        : kstDateOf(duty.endAt)
      : duty
        ? kstDateOf(duty.startAt)
        : defaultDate,
  );
  const [startTime, setStartTime] = useState(duty && !initialAllDay ? kstTimeOf(duty.startAt) : kind === "overtime" ? "18:00" : "22:00");
  const [endTime, setEndTime] = useState(duty?.endAt && !initialAllDay ? kstTimeOf(duty.endAt) : kind === "overtime" ? "20:00" : "00:00");
  const [manualHours, setManualHours] = useState(
    duty?.kind === "overtime" && duty.minutes != null ? String(minutesToOvertimeHours(duty.minutes)) : "",
  );
  const [location, setLocation] = useState(duty?.location ?? "");
  const [memo, setMemo] = useState(duty?.memo ?? "");
  const [saving, setSaving] = useState(false);

  const isTrip = kind === "business_trip";
  const startAt = isTrip ? kstMidnightISO(date) : kstDateTimeISO(date, startTime);
  const endAt = isTrip
    ? kstMidnightISO(addDays(endDate < date ? date : endDate, 1))
    : kstDateTimeISO(endTime <= startTime ? addDays(date, 1) : date, endTime);
  const autoMinutes = Math.round((parseInstant(endAt) - parseInstant(startAt)) / 60_000);
  const parsedManualMinutes = parseOvertimeHoursToMinutes(manualHours);
  const valid = parseInstant(endAt) > parseInstant(startAt) && (kind !== "overtime" || parsedManualMinutes !== undefined);

  return (
    <FormShell
      label={duty ? "근무 수정" : "새 근무 기록"}
      valid={valid}
      saving={saving}
      onCancel={onDone}
      onSubmit={async () => {
        setSaving(true);
        await save(
          saveDutyChanges(
            records,
            {
              kind,
              title,
              startAt,
              endAt,
              minutes: kind === "overtime" && parsedManualMinutes !== undefined ? parsedManualMinutes : null,
              location: location.trim() || null,
              memo: memo.trim() || null,
            },
            await rowMeta(),
            duty?.id,
          ),
        );
        setSaving(false);
        onDone();
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <Field label="종류">
          <NativeSelect
            value={kind}
            onChange={(e) => {
              const k = e.target.value as DutyKind;
              setKind(k);
              setKindTouched(true);
              if (!duty && k === "overtime") {
                setStartTime("18:00");
                setEndTime("20:00");
              }
            }}
            className="mt-1.5"
          >
            {(Object.keys(DUTY_KIND_NAMES) as DutyKind[]).map((k) => (
              <NativeSelectOption key={k} value={k}>
                {DUTY_KIND_NAMES[k]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <Field label="이름">
          <Input
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              // 새 기록에서 종류를 직접 고르지 않았으면 이름으로 종류를 맞춰요 (예: "아침 식기" → 식기)
              if (!duty && !kindTouched) {
                const guess = guessDutyKind(e.target.value);
                if (guess && guess !== kind) setKind(guess);
              }
            }}
            placeholder={PLACEHOLDER[kind]}
            className="mt-1.5"
          />
        </Field>
      </div>
      {isTrip ? (
        <div className="grid grid-cols-2 gap-2">
          <Field label="시작일">
            <Input
              type="date"
              value={date}
              onChange={(e) => {
                const v = e.target.value || defaultDate;
                setDate(v);
                if (endDate < v) setEndDate(v);
              }}
              className="mt-1.5"
            />
          </Field>
          <Field label="종료일">
            <Input type="date" min={date} value={endDate} onChange={(e) => setEndDate(e.target.value || date)} className="mt-1.5" />
          </Field>
        </div>
      ) : (
        <>
          <Field label="날짜">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value || defaultDate)} className="mt-1.5" />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="시작">
              <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="mt-1.5" />
            </Field>
            <Field label="끝">
              <Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="mt-1.5" />
            </Field>
          </div>
          <p className="-mt-1 text-xs text-muted-foreground">
            {kind === "overtime" ? formatOvertimeHours(autoMinutes) : formatMinutes(autoMinutes)}
            {endTime <= startTime && " · 끝 시각이 시작보다 빨라서 다음 날로 넣어요."}
          </p>
        </>
      )}
      {kind === "overtime" && (
        <Field label="인정 시간(시간, 선택)">
          <Input
            type="number"
            inputMode="decimal"
            min={0}
            step={0.1}
            value={manualHours}
            onChange={(e) => setManualHours(e.target.value)}
            placeholder={`비우면 ${formatOvertimeHours(autoMinutes)} · 예: 1.5`}
            className="mt-1.5"
          />
        </Field>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Field label="장소 (선택)">
          <Input value={location} onChange={(e) => setLocation(e.target.value)} className="mt-1.5" />
        </Field>
        <Field label="메모 (선택)">
          <Input value={memo} onChange={(e) => setMemo(e.target.value)} className="mt-1.5" />
        </Field>
      </div>
    </FormShell>
  );
}
