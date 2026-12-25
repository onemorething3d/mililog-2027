"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Eye, FileDown, Upload } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Card, CardTitle, PageHeader, Skeleton } from "@/components/common/ui";
import {
  IMPORT_CLASS_OPTIONS,
  classFromKey,
  classKey,
  classifyText,
  type ImportClassKey,
} from "@/lib/calendar/classify";
import { isTimeTreeCalendar, parseIcs, type ParsedIcsCalendar, type ParsedIcsEvent } from "@/lib/calendar/ics-parse";
import { findImported, planImport, type ImportSummary } from "@/lib/calendar/import";
import { newId, type MililogRecords } from "@/lib/calendar/records";
import { eventDateSpan, kstTimeOf } from "@/lib/calendar/time";
import type { CalendarSource } from "@/lib/domain/types";
import { useRecords, useServiceSettings, useToday } from "@/lib/hooks/use-service";
import { type ISODate, type ServiceSettings } from "@/lib/military";
import { currentUserId, saveRecordChanges } from "@/lib/storage/remote-records";
import { RepeatIcon } from "./shared";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";

type ImportSource = Exclude<CalendarSource, "mililog">;

interface Row {
  event: ParsedIcsEvent;
  include: boolean;
  key: ImportClassKey;
  suggested: ImportClassKey;
  keyword: string | null;
}

const PAGE = 150;
const MAX_FILE_BYTES = 20_000_000;

export function IcsImport() {
  const settings = useServiceSettings();
  const records = useRecords();
  const today = useToday();
  if (settings === undefined || records === undefined || today === null) return <Skeleton className="h-96" />;
  return <ImportFlow settings={settings} records={records} today={today} />;
}

function ImportFlow({ settings, records, today }: { settings: ServiceSettings | null; records: MililogRecords; today: ISODate }) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [cal, setCal] = useState<ParsedIcsCalendar | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [source, setSource] = useState<ImportSource>("timetree");
  const [onlyService, setOnlyService] = useState(false);
  const [filter, setFilter] = useState<"all" | "military" | "general">("all");
  const [shown, setShown] = useState(PAGE);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<ImportSummary | null>(null);

  const onFile = async (file: File | undefined) => {
    setError(null);
    setResult(null);
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setError("파일이 너무 커요 (20MB까지).");
      return;
    }
    const parsed = parseIcs(await file.text());
    if (parsed.events.length === 0) {
      setError(parsed.warnings[0] ?? "가져올 일정이 없어요.");
      setCal(null);
      setRows([]);
      return;
    }
    setFileName(file.name);
    setCal(parsed);
    setSource(isTimeTreeCalendar(parsed) || /timetree/i.test(file.name) ? "timetree" : "ics_import");
    setShown(PAGE);
    setRows(
      parsed.events.map((event) => {
        const c = classifyText(event.summary, event.description);
        const key = classKey(c.value);
        return { event, include: true, key, suggested: key, keyword: c.keyword };
      }),
    );
  };

  const inScope = (r: Row) => !onlyService || !settings || eventDateSpan(r.event).last >= settings.enlistmentDate;
  const visible = rows.filter(
    (r) => inScope(r) && (filter === "all" || (filter === "general" ? r.key === "general" : r.key !== "general")),
  );
  const selected = rows.filter((r) => r.include && inScope(r));

  const counts = useMemo(() => {
    const c = { leave: 0, duty: 0, exam: 0, general: 0, existing: 0 };
    for (const r of selected) {
      c[classFromKey(r.key).kind]++;
      if (findImported(records, source, r.event.uid)) c.existing++;
    }
    return c;
  }, [selected, records, source]);

  const update = (uid: string, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.event.uid === uid ? { ...r, ...patch } : r)));
  const setAllVisible = (include: boolean) => {
    const ids = new Set(visible.map((r) => r.event.uid));
    setRows((rs) => rs.map((r) => (ids.has(r.event.uid) ? { ...r, include } : r)));
  };

  const save = async () => {
    setSaving(true);
    const { changes, summary } = planImport(
      records,
      selected.map((r) => ({ event: r.event, cls: classFromKey(r.key) })),
      { source, userId: await currentUserId(), settings, today, now: new Date().toISOString(), newId },
    );
    const state = await saveRecordChanges(changes);
    setSaving(false);
    if (state === "error") setError("이 기기에는 저장했지만 서버 동기화에 실패했어요. 연결되면 자동으로 다시 시도해요.");
    setResult(summary);
  };

  if (result) {
    return (
      <div className="space-y-3">
        <PageHeader title="가져오기 완료" />
        <Card>
          <p className="text-base font-semibold" role="status">
            {result.added + result.updated}개 일정을 저장했어요.
          </p>
          <ul aria-label="가져오기 결과" className="tabular mt-3 grid grid-cols-2 gap-2 text-sm">
            <Stat label="새로 추가" value={result.added} />
            <Stat label="갱신" value={result.updated} />
            <Stat label="출타 기록" value={result.leaves} />
            <Stat label="근무 기록" value={result.duties} />
            <Stat label="진급시험 기록" value={result.exams} />
            <Stat label="일반 일정" value={result.general} />
          </ul>
          {error && <p className="mt-3 text-xs text-destructive">{error}</p>}
        </Card>
        <Link href="/calendar" className={buttonVariants({ size: "lg", className: "w-full" })}>
          캘린더에서 보기
        </Link>
        <button
          type="button"
          onClick={() => {
            setResult(null);
            setCal(null);
            setRows([]);
            setFileName(null);
          }}
          className={buttonVariants({ variant: "ghost", className: "w-full" })}
        >
          다른 파일 가져오기
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-20">
      <div className="flex items-center gap-1">
        <Link href="/calendar" aria-label="캘린더로" className={buttonVariants({ variant: "ghost", size: "icon", className: "h-10 w-10 text-foreground" })}>
          <ChevronLeft size={22} aria-hidden="true" />
        </Link>
        <PageHeader title=".ics 가져오기" />
      </div>

      <Card>
        <CardTitle icon={<FileDown />}>파일 고르기</CardTitle>
        <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-md border border-dashed border-input px-4 py-10 text-center transition-colors hover:border-primary-muted hover:bg-primary-soft/50">
          <Upload size={22} aria-hidden="true" className="mb-1 text-primary" />
          <span className="text-[15px] font-bold">{fileName ?? ".ics 파일 선택"}</span>
          <span className="text-xs text-muted-foreground">TimeTree·구글·애플 캘린더에서 내보낸 iCalendar 파일</span>
          <input
            type="file"
            accept=".ics,text/calendar"
            aria-label=".ics 파일"
            className="sr-only"
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
        </label>
        {error && !cal && (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {error}
          </p>
        )}
        {!cal && (
          <details className="group mt-4 border-y border-border py-3 text-[13px] leading-relaxed text-muted-foreground">
            <summary className="flex cursor-pointer items-center gap-1.5 font-semibold text-foreground"><ChevronRight size={15} aria-hidden="true" className="transition-transform group-open:rotate-90" />TimeTree 일정을 .ics로 받는 법</summary>
            <ol className="mt-2 list-decimal space-y-1 pl-4">
              <li>
                PC에서 <code className="rounded bg-muted px-1">pip install timetree-exporter</code>
              </li>
              <li>
                <code className="rounded bg-muted px-1">timetree-exporter -o timetree.ics</code> 실행 후 TimeTree 계정으로 로그인
              </li>
              <li>만든 timetree.ics를 휴대폰으로 옮겨 여기서 선택</li>
            </ol>
            <p className="mt-2">같은 파일을 다시 가져와도 중복되지 않고 갱신돼요.</p>
          </details>
        )}
      </Card>

      {cal && (
        <>
          <Card>
            <CardTitle icon={<Eye />}>미리보기</CardTitle>
            <p className="text-sm">
              {cal.calendarName ? `「${cal.calendarName}」 ` : ""}
              <span className="tabular font-semibold">{rows.length}</span>개 일정을 찾았어요.
              {cal.skippedCancelled > 0 && <span className="text-muted-foreground"> (취소된 {cal.skippedCancelled}개 제외)</span>}
            </p>
            <ul className="tabular mt-3 grid grid-cols-4 gap-1.5 text-center text-xs">
              <Chip label="출타" value={counts.leave} />
              <Chip label="근무" value={counts.duty} />
              <Chip label="시험" value={counts.exam} />
              <Chip label="일반" value={counts.general} />
            </ul>
            {counts.existing > 0 && (
              <p className="mt-2 text-xs text-muted-foreground">이미 가져온 일정 {counts.existing}개는 새로 만들지 않고 갱신해요.</p>
            )}
            {cal.warnings.length > 0 && (
              <details className="mt-2 text-xs text-destructive">
                <summary className="cursor-pointer">읽지 못한 일정 {cal.warnings.length}개</summary>
                <ul className="mt-1 list-disc pl-4">
                  {cal.warnings.slice(0, 20).map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </details>
            )}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-xs text-muted-foreground">출처</span>
                <NativeSelect value={source} onChange={(e) => setSource(e.target.value as ImportSource)} className="mt-1.5">
                  <NativeSelectOption value="timetree">TimeTree</NativeSelectOption>
                  <NativeSelectOption value="ics_import">다른 캘린더 (.ics)</NativeSelectOption>
                </NativeSelect>
              </label>
              <label className="block">
                <span className="text-xs text-muted-foreground">보기</span>
                <NativeSelect value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)} className="mt-1.5">
                  <NativeSelectOption value="all">전체</NativeSelectOption>
                  <NativeSelectOption value="military">군 관련만</NativeSelectOption>
                  <NativeSelectOption value="general">일반 일정만</NativeSelectOption>
                </NativeSelect>
              </label>
            </div>
            {settings && (
              <label className="mt-3 flex items-center justify-between gap-3 border-y border-border py-3 text-[14px] font-medium">
                입대일({settings.enlistmentDate}) 이후 일정만
                <Switch checked={onlyService} onCheckedChange={setOnlyService} />
              </label>
            )}
          </Card>

          <Card contentClassName="px-0 py-2">
            <div className="flex items-center justify-between px-4 py-2 text-xs text-muted-foreground">
              <span className="tabular">
                {visible.length}개 중 {visible.filter((r) => r.include).length}개 선택
              </span>
              <span className="flex gap-1">
                <button type="button" onClick={() => setAllVisible(true)} className="rounded-full px-2 py-1 hover:bg-muted">
                  모두 선택
                </button>
                <button type="button" onClick={() => setAllVisible(false)} className="rounded-full px-2 py-1 hover:bg-muted">
                  모두 해제
                </button>
              </span>
            </div>
            <ul className="divide-y divide-border" aria-label="가져올 일정">
              {visible.slice(0, shown).map((r) => (
                <PreviewRow
                  key={r.event.uid}
                  row={r}
                  existing={Boolean(findImported(records, source, r.event.uid))}
                  onChange={(patch) => update(r.event.uid, patch)}
                />
              ))}
            </ul>
            {visible.length > shown && (
              <button type="button" onClick={() => setShown((n) => n + PAGE)} className={buttonVariants({ variant: "ghost", className: "mt-1 w-full text-primary" })}>
                {visible.length - shown}개 더 보기
              </button>
            )}
          </Card>

          <div className="fixed inset-x-0 bottom-[calc(62px+env(safe-area-inset-bottom))] z-10 mx-auto max-w-lg px-4 pb-3">
            <button
              type="button"
              onClick={save}
              disabled={selected.length === 0 || saving}
              className={buttonVariants({ size: "lg", className: "w-full" })}
            >
              {saving ? "저장 중…" : `선택한 ${selected.length}개 저장`}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function whenLabel(ev: ParsedIcsEvent): string {
  const { first, last } = eventDateSpan(ev);
  const d = (iso: string) => {
    const [y, m, day] = iso.split("-").map(Number);
    const w = ["일", "월", "화", "수", "목", "금", "토"][new Date(Date.UTC(y, m - 1, day)).getUTCDay()];
    return `${String(y).slice(2)}.${String(m).padStart(2, "0")}.${String(day).padStart(2, "0")} (${w})`;
  };
  const range = first === last ? d(first) : `${d(first)} – ${d(last)}`;
  return ev.allDay ? range : `${range} ${kstTimeOf(ev.startAt)}`;
}

function PreviewRow({ row, existing, onChange }: { row: Row; existing: boolean; onChange: (patch: Partial<Row>) => void }) {
  const ev = row.event;
  return (
    <li className={`flex gap-3 px-4 py-3 ${row.include ? "" : "opacity-50"}`}>
      <Checkbox
        checked={row.include}
        onCheckedChange={(c) => onChange({ include: c === true })}
        aria-label={`${ev.summary} 가져오기`}
        className="mt-1 size-5 shrink-0 rounded-md"
      />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 text-[15px] font-semibold">
          <span className="truncate">{ev.summary}</span>
          {ev.recurrenceRule && (
            <span className="shrink-0 text-muted-foreground">
              <RepeatIcon />
            </span>
          )}
          {existing && <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">갱신</span>}
        </p>
        <p className="tabular mt-0.5 text-[13px] text-muted-foreground">{whenLabel(ev)}</p>
        <NativeSelect
          value={row.key}
          onChange={(e) => onChange({ key: e.target.value as ImportClassKey })}
          aria-label={`${ev.summary} 분류`}
          className="mt-1.5 mt-2 h-9 rounded-lg px-2.5 text-sm"
        >
          {IMPORT_CLASS_OPTIONS.map((g) => (
            <optgroup key={g.group} label={g.group}>
              {g.options.map((o) => (
                <NativeSelectOption key={o.key} value={o.key}>
                  {o.label}
                </NativeSelectOption>
              ))}
            </optgroup>
          ))}
        </NativeSelect>
        {row.keyword && row.key === row.suggested && (
          <p className="mt-1 text-[11px] text-highlight">‘{row.keyword}’ 보고 추천했어요</p>
        )}
      </div>
    </li>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <li className="flex justify-between border-b border-border py-2.5">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-semibold">{value}</span>
    </li>
  );
}

function Chip({ label, value }: { label: string; value: number }) {
  return (
    <li className="border-b border-border py-2">
      <span className="block text-base font-bold">{value}</span>
      <span className="text-muted-foreground">{label}</span>
    </li>
  );
}
