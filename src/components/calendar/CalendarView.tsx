"use client";

import {
  CalendarCog,
  ChevronLeft,
  ChevronRight,
  CornerUpLeft,
  Ellipsis,
  ExternalLink,
  FileDown,
  MapPin,
  Pencil,
  Plus,
  Rss,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { confirmDialog } from "@/components/common/confirm";
import { FormSheet } from "@/components/common/FormSheet";
import { Skeleton, formatKoreanDate } from "@/components/common/ui";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Switch } from "@/components/ui/switch";
import { buildAgenda, monthGrid, type AgendaItem } from "@/lib/calendar/agenda";
import { hiddenCounts, layoutMonth, type MonthBar, type WeekLayout } from "@/lib/calendar/month-layout";
import { deleteEventChanges, emptyChanges, newId, type MililogRecords } from "@/lib/calendar/records";
import { swipeMonthDelta } from "@/lib/calendar/swipe";
import { kstDateOf, kstDateTimeISO, kstMidnightISO, kstTimeOf, parseInstant } from "@/lib/calendar/time";
import {
  EXAM_SUBJECT_LABELS,
  LEAVE_KIND_FULL_LABELS,
  LEGACY_VACATION_KINDS,
  OUTING_KINDS,
  VACATION_KINDS,
  leaveKindOf,
  leaveKindParts,
  type CalendarCategory,
  type CalendarEvent,
  type DutyKind,
  type ExamSubject,
  type LeaveKind,
} from "@/lib/domain/types";
import { classifyText, guessDutyKind } from "@/lib/calendar/classify";
import { detectGrade, examTargetRank } from "@/lib/calendar/import";
import { usePrefs, useRecords, useServiceSettings, useToday } from "@/lib/hooks/use-service";
import { addDays, addMonthsToYearMonth, parseISODate, todayISO, type ISODate, type ServiceSettings } from "@/lib/military";
import { currentUserId, saveRecordChanges } from "@/lib/storage/remote-records";
import {
  DUTY_KIND_NAMES,
  defaultLeaveDays,
  defaultLeaveInputDays,
  defaultOutingHours,
  isGrantTrackedLeaveType,
  leaveTitle,
  passedFromGrade,
  saveDutyChanges,
  saveExamChanges,
  saveLeaveChanges,
  storedLeaveStatus,
  formatGrantOptionLabel,
  summarizeGrantUsage,
  TEST_SUBJECTS,
  validatePassUsage,
} from "@/lib/tracker";
import { cn } from "@/lib/utils";
import { buildRRule, defaultRepeat, describeRepeat, repeatFromRule, weekdayOfISO, WEEKDAY_SHORT, type RepeatForm, type RepeatFreq } from "@/lib/calendar/repeat";
import { LeaveBatchForm } from "@/components/tracker/LeaveBatchForm";
import { CATEGORY_BAR, CATEGORY_DOT, CATEGORY_NAMES, CATEGORY_STRIPE, RepeatIcon } from "./shared";

export function CalendarPage() {
  const settings = useServiceSettings();
  const records = useRecords();
  const today = useToday();
  const prefs = usePrefs();
  if (settings === undefined || records === undefined || today === null || prefs === undefined) {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="불러오는 중">
        <Skeleton className="h-10" />
        <Skeleton className="h-[26rem]" />
        <Skeleton className="h-32" />
      </div>
    );
  }
  return <CalendarView settings={settings} records={records} today={today} weekStartsOn={prefs.weekStartsOn} />;
}

const WEEKDAY_NAMES = ["일", "월", "화", "수", "목", "금", "토"];
/** 개인·기타 일정은 보여 주지 않아서 필터에서도 빼요 */
const FILTER_CATEGORIES: CalendarCategory[] = ["promotion", "leave", "rest", "duty", "exam"];
const FILTER_KEY = "mililog:calendar-hidden:v1";

/** 보기에서 숨긴 분류 (이 기기 브라우저에만 기억) */
function useHiddenCategories() {
  const [hidden, setHidden] = useState<Set<CalendarCategory>>(() => new Set());
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(FILTER_KEY);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 저장된 필터는 마운트 뒤에만 읽을 수 있어요
      if (raw) setHidden(new Set(JSON.parse(raw) as CalendarCategory[]));
    } catch {
      // 저장소를 못 쓰면 기본(모두 보기)
    }
  }, []);
  const toggle = (c: CalendarCategory) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(c)) next.delete(c);
      else next.add(c);
      try {
        window.localStorage.setItem(FILTER_KEY, JSON.stringify([...next]));
      } catch {
        // 무시
      }
      return next;
    });
  return { hidden, toggle };
}

type Editing = { mode: "new"; date: ISODate } | { mode: "edit"; event: CalendarEvent } | null;

function CalendarView({
  settings,
  records,
  today,
  weekStartsOn,
}: {
  settings: ServiceSettings | null;
  records: MililogRecords;
  today: ISODate;
  weekStartsOn: 0 | 1;
}) {
  const t = parseISODate(today);
  const [ym, setYmState] = useState({ year: t.year, month: t.month });
  /** 달을 옮긴 방향 (1 = 다음 달, -1 = 이전 달): 달력이 그 방향으로 미끄러져 들어와요 */
  const [slideDir, setSlideDir] = useState<1 | -1>(1);
  const setYm = (next: { year: number; month: number }) => {
    const cmp = next.year * 12 + next.month - (ym.year * 12 + ym.month);
    if (cmp !== 0) setSlideDir(cmp > 0 ? 1 : -1);
    setYmState(next);
  };
  const [selected, setSelected] = useState<ISODate>(today);
  const [editing, setEditing] = useState<Editing>(null);
  const { hidden, toggle } = useHiddenCategories();

  const grid = useMemo(() => monthGrid(ym.year, ym.month, weekStartsOn), [ym, weekStartsOn]);
  const agenda = useMemo(() => {
    const full = buildAgenda(settings, records, grid[0], grid[grid.length - 1]);
    if (hidden.size === 0) return full;
    const filtered = new Map<ISODate, AgendaItem[]>();
    for (const [date, items] of full)
      filtered.set(
        date,
        items.filter((x) => !hidden.has(x.category)),
      );
    return filtered;
  }, [settings, records, grid, hidden]);
  const weeks = useMemo(() => layoutMonth(grid, agenda), [grid, agenda]);
  const selectedItems = agenda.get(selected) ?? [];

  const moveMonth = (delta: number) => {
    const next = addMonthsToYearMonth(ym.year, ym.month, delta);
    setYm(next);
    const sameAsToday = next.year === t.year && next.month === t.month;
    setSelected(sameAsToday ? today : `${next.year}-${String(next.month).padStart(2, "0")}-01`);
  };
  const goToday = () => {
    setYm({ year: t.year, month: t.month });
    setSelected(today);
  };
  const selectDate = (date: ISODate) => {
    setSelected(date);
    const p = parseISODate(date);
    if (p.month !== ym.month) setYm({ year: p.year, month: p.month });
  };

  const swipe = useMonthSwipe(moveMonth);

  // 출타 기록에 연결된 일정은 붙여쓴 출타까지 한 팝업에서 함께 고쳐요.
  const editLeave =
    editing?.mode === "edit" && editing.event.linkedTable === "leaves"
      ? records.leaves.find((l) => l.id === editing.event.linkedId && l.direction === "used")
      : undefined;

  const awayFromToday = ym.year !== t.year || ym.month !== t.month || selected !== today;

  return (
    <div className="page-enter space-y-6">
      <div className="grid gap-7 lg:grid-cols-[minmax(0,1fr)_19rem] lg:items-start lg:gap-12">
        <section aria-label="월간 달력">
          {/* 머리글: 달 이름 하나와 이동 버튼만. 나머지는 … 메뉴 안에 */}
          <div className="mb-3.5 flex items-end justify-between gap-2 pt-3 md:mb-4 md:pt-1">
            <button
              type="button"
              onClick={goToday}
              disabled={!awayFromToday}
              title={awayFromToday ? "오늘로" : undefined}
              className="group flex min-w-0 items-baseline gap-2.5 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
            >
              <h1
                key={`${ym.year}-${ym.month}`}
                className="month-title-slide tabular text-[30px] leading-none font-extrabold tracking-[-0.05em] md:text-[40px]"
                data-dir={slideDir > 0 ? "next" : "prev"}
                aria-live="polite"
              >
                {ym.month}월
              </h1>
              <span className="tabular text-[15px] font-semibold md:text-[17px] tracking-[-0.02em] text-faint">{ym.year}</span>
              {awayFromToday && (
                <CornerUpLeft className="size-3.5 self-center text-faint transition-colors group-hover:text-primary" aria-label="오늘로" />
              )}
            </button>
            <div className="flex shrink-0 items-center">
              <Button variant="ghost" size="icon-sm" className="text-muted-foreground" onClick={() => moveMonth(-1)} aria-label="이전 달">
                <ChevronLeft />
              </Button>
              <Button variant="ghost" size="icon-sm" className="text-muted-foreground" onClick={() => moveMonth(1)} aria-label="다음 달">
                <ChevronRight />
              </Button>
              <CalendarMenu hidden={hidden} toggle={toggle} awayFromToday={awayFromToday} goToday={goToday} />
            </div>
          </div>

          <div className="-mx-5 touch-pan-y overflow-x-clip border-y border-border select-none md:mx-0" {...swipe}>
            <div key={`${ym.year}-${ym.month}`} className="month-slide" data-dir={slideDir > 0 ? "next" : "prev"}>
              <MonthGrid weeks={weeks} ym={ym} today={today} selected={selected} agenda={agenda} weekStartsOn={weekStartsOn} onSelect={selectDate} />
            </div>
          </div>

          {hidden.size > 0 && <p className="mt-3 text-[12px] text-faint">{[...hidden].map((c) => CATEGORY_NAMES[c]).join(" · ")} 숨김</p>}
        </section>

        <DayPanel
          date={selected}
          today={today}
          items={selectedItems}
          records={records}
          onAdd={() => setEditing({ mode: "new", date: selected })}
          onEdit={(event) => setEditing({ mode: "edit", event })}
        />
      </div>

      {editing && editLeave ? (
        <LeaveBatchForm
          key={editLeave.id}
          records={records}
          today={today}
          leave={editLeave}
          exportToIcs={editing.mode === "edit" ? editing.event.exportToIcs : true}
          onDone={() => setEditing(null)}
        />
      ) : editing && (
        <EventForm
          key={editing.mode === "new" ? `new-${editing.date}` : editing.event.id}
          date={editing.mode === "new" ? editing.date : kstDateOf(editing.event.startAt)}
          event={editing.mode === "edit" ? editing.event : null}
          records={records}
          onDone={() => setEditing(null)}
        />
      )}
    </div>
  );
}

/** 보기 필터 · 가져오기 · 구독 · 설정을 모은 … 메뉴 */
function CalendarMenu({
  hidden,
  toggle,
  awayFromToday,
  goToday,
}: {
  hidden: Set<CalendarCategory>;
  toggle: (c: CalendarCategory) => void;
  awayFromToday: boolean;
  goToday: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="relative text-muted-foreground" aria-label="달력 메뉴">
          <Ellipsis />
          {hidden.size > 0 && <span aria-hidden="true" className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-primary" />}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52 rounded-xl p-1.5">
        {awayFromToday && (
          <>
            <DropdownMenuItem onSelect={goToday} className="h-9 rounded-lg px-2.5 text-[14px]">
              <CornerUpLeft />
              오늘로
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuLabel className="px-2.5 text-[12px] font-semibold text-faint">보일 일정</DropdownMenuLabel>
        {FILTER_CATEGORIES.map((c) => (
          <DropdownMenuCheckboxItem
            key={c}
            checked={!hidden.has(c)}
            onCheckedChange={() => toggle(c)}
            onSelect={(e) => e.preventDefault()}
            className="h-9 rounded-lg px-2.5 text-[14px]"
          >
            <span aria-hidden="true" className={cn("size-2 rounded-full", CATEGORY_DOT[c])} />
            {CATEGORY_NAMES[c]}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="h-9 rounded-lg px-2.5 text-[14px]">
          <Link href="/calendar/import">
            <FileDown />
            .ics 가져오기
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="h-9 rounded-lg px-2.5 text-[14px]">
          <Link href="/settings#calendar-feed">
            <Rss />
            구독 주소
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="h-9 rounded-lg px-2.5 text-[14px]">
          <Link href="/settings#calendar-prefs">
            <CalendarCog />
            달력 설정
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/* ---------------------------------------------------------------- 월간 격자 */

function MonthGrid({
  weeks,
  ym,
  today,
  selected,
  agenda,
  weekStartsOn,
  onSelect,
}: {
  weeks: WeekLayout[];
  ym: { year: number; month: number };
  today: ISODate;
  selected: ISODate;
  agenda: Map<ISODate, AgendaItem[]>;
  weekStartsOn: 0 | 1;
  onSelect: (date: ISODate) => void;
}) {
  const weekdays = Array.from({ length: 7 }, (_, i) => (i + weekStartsOn) % 7);
  return (
    <div role="grid" aria-label={`${ym.year}년 ${ym.month}월`}>
      <div role="row" className="grid grid-cols-7">
        {weekdays.map((wd) => (
          <div
            key={wd}
            role="columnheader"
            className={cn("py-1.5 text-center text-[11px] font-bold tracking-[0.04em] sm:px-2 sm:text-left", wd === 0 ? "text-destructive/70" : wd === 6 ? "text-primary/70" : "text-faint")}
          >
            {WEEKDAY_NAMES[wd]}
          </div>
        ))}
      </div>
      <div>
        {weeks.map((week) => (
          <WeekRow key={week.dates[0]} week={week} ym={ym} today={today} selected={selected} agenda={agenda} onSelect={onSelect} />
        ))}
      </div>
    </div>
  );
}

/*
 * 달력 좌우 스와이프로 달 넘기기. 세로 스크롤은 브라우저에 맡기고(touch-action: pan-y),
 * 가로로 충분히 민 경우에만 이전/다음 버튼과 같은 moveMonth를 불러요.
 * 스와이프 직후 따라오는 클릭은 캡처 단계에서 막아 날짜 칸이 잘못 선택되지 않게 해요.
 */
function useMonthSwipe(moveMonth: (delta: number) => void) {
  const start = useRef<{ id: number; x: number; y: number } | null>(null);
  const suppressClick = useRef(false);
  return {
    onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      suppressClick.current = false;
      if (!e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) return;
      start.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
    },
    onPointerUp: (e: React.PointerEvent<HTMLDivElement>) => {
      const s = start.current;
      start.current = null;
      if (!s || s.id !== e.pointerId) return;
      const delta = swipeMonthDelta(e.clientX - s.x, e.clientY - s.y);
      if (delta === 0) return;
      suppressClick.current = true;
      moveMonth(delta);
    },
    onPointerCancel: () => {
      start.current = null;
    },
    onClickCapture: (e: React.MouseEvent<HTMLDivElement>) => {
      if (!suppressClick.current) return;
      suppressClick.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}

/*
 * 한 주: 날짜 칸(버튼) 위에 일정 막대를 겹쳐 그려요. 막대는 클릭을 통과시켜 칸이 선택돼요.
 * 타임트리처럼 한 칸에 일정을 여러 줄 보여줘요: 모바일 3줄, sm 이상 4줄까지 보이고 나머지는 "+n".
 * 칸 높이는 줄 수에 맞춰 잡아 달력이 세로로 너무 길어지지 않게 해요(모바일 ≈1.7:1, 넓은 화면 ≈1.4:1).
 * 시간 일정은 앞의 시각을 빼고 제목만, 좁은 칸에서는 말줄임표 대신 글자를 잘라 한 글자라도 더 보여요.
 */
const LANES_MOBILE = 3;
const LANES_WIDE = 4;

function WeekRow({
  week,
  ym,
  today,
  selected,
  agenda,
  onSelect,
}: {
  week: WeekLayout;
  ym: { year: number; month: number };
  today: ISODate;
  selected: ISODate;
  agenda: Map<ISODate, AgendaItem[]>;
  onSelect: (date: ISODate) => void;
}) {
  const hiddenMobile = hiddenCounts(week, LANES_MOBILE);
  const hiddenWide = hiddenCounts(week, LANES_WIDE);
  return (
    <div role="row" className="relative grid grid-cols-7 border-t border-border">
      {week.dates.map((date, col) => {
        const p = parseISODate(date);
        const wd = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
        const inMonth = p.month === ym.month;
        const isSelected = date === selected;
        const isToday = date === today;
        const count = agenda.get(date)?.length ?? 0;
        return (
          <button
            key={date}
            type="button"
            role="gridcell"
            aria-selected={isSelected}
            aria-label={`${formatKoreanDate(date)}${count ? `, 일정 ${count}개` : ""}`}
            data-date={date}
            onClick={() => onSelect(date)}
            className={cn(
              "relative flex min-h-[5.25rem] flex-col items-center pt-0.5 text-left transition-colors outline-none focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset sm:min-h-[7.25rem] sm:items-start sm:px-1",
              isSelected ? "bg-muted" : "hover:bg-muted/60",
            )}
          >
            <span
              className={cn(
                "tabular grid size-6 place-items-center rounded-full text-[12.5px]",
                isToday
                  ? "bg-primary font-bold text-primary-foreground"
                  : !inMonth
                    ? "font-medium text-faint/60"
                    : wd === 0
                      ? "font-semibold text-destructive/80"
                      : wd === 6
                        ? "font-semibold text-primary/80"
                        : "font-semibold text-foreground",
                isSelected && !isToday && "bg-foreground font-bold text-background",
              )}
            >
              {p.day}
            </span>
            {hiddenMobile[col] > 0 && (
              <span className="tabular absolute bottom-0.5 left-1/2 -translate-x-1/2 text-[9.5px] leading-none font-semibold text-faint sm:hidden">
                +{hiddenMobile[col]}
              </span>
            )}
            {hiddenWide[col] > 0 && (
              <span className="tabular absolute bottom-0.5 left-1.5 hidden text-[11px] leading-none font-semibold text-faint sm:block">+{hiddenWide[col]}</span>
            )}
          </button>
        );
      })}

      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-[1.625rem] sm:top-7">
        {week.bars.map((bar) => (
          <EventBar
            key={bar.key}
            bar={bar}
            dimmed={parseISODate(week.dates[bar.startCol]).month !== ym.month && parseISODate(week.dates[bar.endCol]).month !== ym.month}
          />
        ))}
      </div>
    </div>
  );
}

function EventBar({ bar, dimmed }: { bar: MonthBar; dimmed: boolean }) {
  const { item } = bar;
  // 붙여쓴 연속 출타는 앞·뒤 막대와 틈 없이 맞붙여 하나로 이어 보여요 (타임트리처럼).
  const openBefore = bar.continuesBefore || bar.joinBefore;
  const openAfter = bar.continuesAfter || bar.joinAfter;
  // 칸 경계에서 1px만 띄워 글자 자리를 최대한 남겨요
  const left = `calc(${(bar.startCol / 7) * 100}% + ${openBefore ? 0 : 1}px)`;
  const width = `calc(${((bar.endCol - bar.startCol + 1) / 7) * 100}% - ${(openBefore ? 0 : 1) + (openAfter ? 0 : 1)}px)`;
  return (
    <div
      className={cn(
        "absolute flex items-center overflow-hidden text-[10px] leading-none font-semibold tracking-[-0.04em] whitespace-nowrap sm:text-[11.5px] sm:tracking-[-0.02em]",
        "top-[calc(var(--lane)*16px)] h-[15px] sm:top-[calc(var(--lane)*19px)] sm:h-[17px]",
        bar.lane >= LANES_MOBILE && "max-sm:hidden",
        bar.lane >= LANES_WIDE && "hidden",
        dimmed && "opacity-45",
        bar.kind === "bar"
          ? cn(
              "px-[3px] sm:px-1.5",
              CATEGORY_BAR[item.category],
              openBefore ? "rounded-l-none" : "rounded-l-[3px] sm:rounded-l-[4px]",
              openAfter ? "rounded-r-none" : "rounded-r-[3px] sm:rounded-r-[4px]",
              // 이어진 출타 사이 경계만 옅은 선으로 구분해요
              bar.joinBefore && !bar.continuesBefore && "shadow-[inset_1px_0_0_rgb(255_255_255/0.45)] dark:shadow-[inset_1px_0_0_rgb(0_0_0/0.3)]",
            )
          : "gap-[3px] pr-px text-foreground sm:gap-1 sm:px-0.5",
      )}
      style={{ left, width, ["--lane" as string]: bar.lane } as React.CSSProperties}
      data-chain={bar.item.chainId ? "joined" : undefined}
    >
      {/* 시간 일정: 배경 없이 왼쪽 색 띠 + 제목만 (앞의 시각은 빼요) */}
      {bar.kind === "chip" && <span className={cn("h-[11px] w-[3px] shrink-0 rounded-full sm:h-3", CATEGORY_DOT[item.category])} />}
      <span className="min-w-0 overflow-hidden text-clip sm:text-ellipsis">{item.title}</span>
    </div>
  );
}

/* ---------------------------------------------------------------- 날짜별 목록 */

const LINK_LABEL: Record<NonNullable<CalendarEvent["linkedTable"]>, string> = {
  leaves: "출타 기록",
  duties: "근무 기록",
  promotion_exams: "시험 기록",
};
const LINK_HREF: Record<NonNullable<CalendarEvent["linkedTable"]>, string> = {
  leaves: "/leave",
  duties: "/duty",
  promotion_exams: "/exams",
};
const CATEGORY_HREF: Partial<Record<CalendarCategory, string>> = {
  leave: "/leave",
  duty: "/duty",
  exam: "/exams",
};

function DayPanel({
  date,
  today,
  items,
  records,
  onAdd,
  onEdit,
}: {
  date: ISODate;
  today: ISODate;
  items: AgendaItem[];
  records: MililogRecords;
  onAdd: () => void;
  onEdit: (event: CalendarEvent) => void;
}) {
  const diff = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  const rel = diff === 0 ? "오늘" : diff === 1 ? "내일" : diff === -1 ? "어제" : diff > 0 ? `${diff}일 뒤` : `${-diff}일 전`;
  return (
    <section aria-label="선택한 날의 일정" className="border-t border-border pt-5 lg:sticky lg:top-10 lg:mt-[4rem]">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="tabular flex min-w-0 flex-wrap items-baseline gap-x-2 text-[16px] font-bold tracking-[-0.03em]">
          {formatKoreanDate(date)}
          <span className="text-[13px] font-medium text-faint">{rel}</span>
        </h2>
        <Button variant="outline" size="icon-sm" onClick={onAdd} aria-label="일정 추가">
          <Plus strokeWidth={2.4} />
        </Button>
      </div>
      {items.length === 0 ? (
        <p className="py-8 text-center text-[13px] text-faint">일정 없음</p>
      ) : (
        <ul className="divide-y divide-border" aria-label="이 날의 일정">
          {items.map((item) => (
            <AgendaRow key={item.key} item={item} records={records} onEdit={onEdit} />
          ))}
        </ul>
      )}
    </section>
  );
}

function AgendaRow({ item, records, onEdit }: { item: AgendaItem; records: MililogRecords; onEdit: (event: CalendarEvent) => void }) {
  const ev = item.event;
  const multiDay = item.spanFirst !== item.spanLast;
  const recordHref = ev?.linkedTable ? LINK_HREF[ev.linkedTable] : !ev ? CATEGORY_HREF[item.category] : undefined;
  const onDelete = async () => {
    if (!ev) return;
    const extra = [ev.recurrenceRule ? "반복 일정 전체가 지워져요." : "", ev.linkedTable ? `연결된 ${LINK_LABEL[ev.linkedTable]}도 같이 지워요.` : ""]
      .filter(Boolean)
      .join(" ");
    if (!(await confirmDialog(`"${ev.title}" 일정을 지울까요?${extra ? `\n${extra}` : ""}`))) return;
    await saveRecordChanges(deleteEventChanges(records, ev.id));
  };
  return (
    <li className="flex items-stretch gap-3 py-3">
      <span aria-hidden="true" className={cn("w-[3px] shrink-0", CATEGORY_STRIPE[item.category])} />
      <div className="min-w-0 flex-1 py-0.5">
        <p className="flex items-center gap-1.5 text-[15px] font-semibold">
          <span className="truncate">{item.title}</span>
          {item.recurring && (
            <span className="shrink-0 text-muted-foreground">
              <RepeatIcon />
            </span>
          )}
        </p>
        <p className="tabular mt-0.5 truncate text-[12.5px] text-faint">
          {multiDay ? `${shortDate(item.spanFirst)} – ${shortDate(item.spanLast)}` : item.timeLabel} · {CATEGORY_NAMES[item.category]}
          {ev && ev.source !== "mililog" && ` · ${ev.source === "timetree" ? "TimeTree" : ".ics"}`}
        </p>
        {ev?.location && (
          <p className="mt-0.5 flex items-center gap-1 text-[12.5px] text-faint">
            <MapPin size={13} aria-hidden="true" />
            {ev.location}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center">
        {recordHref && (
          <Link
            href={recordHref}
            aria-label={`${item.title} 기록 보기`}
            className={buttonVariants({
              variant: "ghost",
              size: "icon-sm",
              className: "text-faint",
            })}
          >
            <ExternalLink className="size-4" />
          </Link>
        )}
        {ev && (
          <Button variant="ghost" size="icon-sm" className="text-faint" aria-label={`${ev.title} 수정`} onClick={() => onEdit(ev)}>
            <Pencil className="size-4" />
          </Button>
        )}
        {ev && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-faint hover:bg-destructive-soft hover:text-destructive"
            aria-label={`${ev.title} 삭제`}
            onClick={onDelete}
          >
            <Trash2 />
          </Button>
        )}
      </div>
    </li>
  );
}

function shortDate(iso: ISODate): string {
  const p = parseISODate(iso);
  return `${p.month}. ${p.day}.`;
}

/* ---------------------------------------------------------------- 추가·수정 폼 */

/** 새 일정은 군대 일정만 (개인 일정은 만들지 않아요) */
const ADD_CATEGORIES: CalendarCategory[] = ["leave", "rest", "duty", "exam"];

/** 출타 종류 선택지: 휴가(연가·위로·포상·외박) / 외출(정기·평일·포상). 청원·기타는 예전 기록일 때만 보여요. */
const CALENDAR_LEAVE_OPTION_LABELS: Record<LeaveKind, string> = {
  annual: "연가",
  consolation: "위로휴가",
  reward: "포상휴가",
  overnight: "외박 (정기외박 분기 1회)",
  petition: "청원휴가",
  other: "기타 휴가",
  "outing:regular": "정기외출 (토·일, 월 1회)",
  "outing:weekday": "평일외출 (월 2회)",
  "outing:reward": "포상외출 (휴가 일수 안 씀)",
};

function calendarLeaveGroups(current: LeaveKind): { label: string; kinds: LeaveKind[] }[] {
  const legacy = LEGACY_VACATION_KINDS.filter((k) => k === current);
  return [
    { label: "휴가", kinds: [...VACATION_KINDS, ...legacy] },
    { label: "외출", kinds: OUTING_KINDS.map((k) => `outing:${k}` as const) },
  ];
}

/** 캘린더 분류 → 연결 기록 테이블 */
const RECORD_TABLE: Partial<Record<CalendarCategory, NonNullable<CalendarEvent["linkedTable"]>>> = {
  leave: "leaves",
  duty: "duties",
  exam: "promotion_exams",
};

function EventForm({
  date,
  event,
  records,
  onDone,
}: {
  date: ISODate;
  event: CalendarEvent | null;
  records: MililogRecords;
  onDone: () => void;
}) {
  const settings = useServiceSettings();
  // 이 일정에 연결된 기록 (출타·근무·시험)
  const linkedLeave = event?.linkedTable === "leaves" ? records.leaves.find((l) => l.id === event.linkedId) : undefined;
  const linkedDuty = event?.linkedTable === "duties" ? records.duties.find((d) => d.id === event.linkedId) : undefined;
  const linkedExam = event?.linkedTable === "promotion_exams" ? records.promotionExams.find((x) => x.id === event.linkedId) : undefined;
  const hasLinkedRecord = Boolean(linkedLeave || linkedDuty || linkedExam);
  // 연결 안 된 일정을 기록으로 바꿀 때 제목으로 세부 종류를 추정해요
  const guess = event && !hasLinkedRecord ? classifyText(event.title, event.description).value : null;

  const initialEnd = event?.allDay && event.endAt ? kstDateOf(parseInstant(event.endAt) - 1) : date;
  const [title, setTitle] = useState(() => {
    if (linkedLeave) return linkedLeave.reason ?? "";
    if (linkedDuty) return linkedDuty.title === DUTY_KIND_NAMES[linkedDuty.kind] ? "" : linkedDuty.title;
    return event?.title ?? "";
  });
  const [startDate, setStartDate] = useState<ISODate>(date);
  const [allDay, setAllDay] = useState(event?.allDay ?? true);
  const [endDate, setEndDate] = useState<ISODate>(initialEnd < date ? date : initialEnd);
  const [startTime, setStartTime] = useState(event && !event.allDay ? kstTimeOf(event.startAt) : "09:00");
  const [endTime, setEndTime] = useState(event && !event.allDay && event.endAt ? kstTimeOf(event.endAt) : "10:00");
  const [category, setCategory] = useState<CalendarCategory>(event?.category ?? "rest");
  const initialLeaveKind: LeaveKind = linkedLeave
    ? leaveKindOf(linkedLeave)
    : guess?.kind === "leave"
      ? leaveKindOf({ type: guess.leaveType, subType: guess.subType })
      : "annual";
  const [leaveKind, setLeaveKind] = useState<LeaveKind>(initialLeaveKind);
  const [dutyKind, setDutyKind] = useState<DutyKind>(linkedDuty?.kind ?? (guess?.kind === "duty" ? guess.dutyKind : "business_trip"));
  const [dutyKindTouched, setDutyKindTouched] = useState(false);
  const [examSubject, setExamSubject] = useState<ExamSubject>(linkedExam?.subject ?? (guess?.kind === "exam" ? guess.subject : "physical"));
  const [leaveGrantId, setLeaveGrantId] = useState<string>(linkedLeave?.grantId ?? "");
  const [location, setLocation] = useState(linkedDuty?.location ?? event?.location ?? "");
  const [exportToIcs, setExportToIcs] = useState(event?.exportToIcs ?? true);
  const [saving, setSaving] = useState(false);
  // 반복: 폼으로 나타낼 수 없는 가져온 규칙(custom)은 "기존 규칙 유지"로 그대로 둬요.
  const [initialRepeat] = useState(() => repeatFromRule(event?.recurrenceRule, date));
  const [keepCustom, setKeepCustom] = useState(initialRepeat === "custom");
  const [repeat, setRepeat] = useState<RepeatForm>(initialRepeat === "custom" ? defaultRepeat(date) : initialRepeat);
  const rrule = hasLinkedRecord ? null : keepCustom ? (event?.recurrenceRule ?? null) : buildRRule(repeat, startDate);
  const patchRepeat = (patch: Partial<RepeatForm>) => setRepeat((r) => ({ ...r, ...patch }));

  // 분류가 출타·근무·시험이면 그 기록과 양방향으로 연결해요 (반복 일정은 기록 하나로 못 바꿔서 제외)
  const recordTable = RECORD_TABLE[category];
  const recordMode =
    recordTable && !rrule && (!event?.linkedTable || !hasLinkedRecord || event.linkedTable === recordTable)
      ? recordTable
      : null;
  const isLeaveRecord = recordMode === "leaves";
  const isDutyRecord = recordMode === "duties";
  const isExamRecord = recordMode === "promotion_exams";
  const linkEventId = event && !hasLinkedRecord ? event.id : undefined;

  const leaveOpt = leaveKindParts(leaveKind);
  const isLeaveOuting = isLeaveRecord && leaveOpt.type === "outing";
  const effectiveEnd = endDate < startDate ? startDate : endDate;
  const computedLeaveDays = defaultLeaveDays(leaveOpt.type, startDate, effectiveEnd);
  // 외박도 일수로 보여줘요 (저장은 박 수, 1박 2일 = 2일)
  const shownLeaveDays = defaultLeaveInputDays(leaveOpt.type, startDate, effectiveEnd) ?? 1;
  const leaveGrantOptions =
    isLeaveRecord && isGrantTrackedLeaveType(leaveOpt.type)
      ? summarizeGrantUsage(records.leaves, { type: leaveOpt.type, excludeUsedId: linkedLeave?.id }).filter((g) => g.remaining > 0)
      : [];
  const selectedLeaveGrant = leaveGrantOptions.find((g) => g.grant.id === leaveGrantId);
  const effectiveLeaveGrantId = selectedLeaveGrant ? selectedLeaveGrant.grant.id : "";
  const passWarnings = isLeaveRecord
    ? validatePassUsage(
        records.leaves,
        { type: leaveOpt.type, subType: leaveOpt.subType, direction: "used", status: "approved", startDate },
        linkedLeave?.id,
      )
    : [];

  // 출타·시험은 날짜 단위 기록이라 종일로 저장해요
  const effectiveAllDay = isLeaveRecord || isExamRecord ? true : allDay;
  const startAt = effectiveAllDay ? kstMidnightISO(startDate) : kstDateTimeISO(startDate, startTime);
  const endAt = effectiveAllDay
    ? kstMidnightISO(addDays(isExamRecord || isLeaveOuting ? startDate : effectiveEnd, 1))
    : kstDateTimeISO(endTime <= startTime ? addDays(startDate, 1) : startDate, endTime);
  const valid = recordMode || category === "rest" ? true : title.trim().length > 0;
  const label = event ? "일정 수정" : "새 일정";
  const categories = event && !ADD_CATEGORIES.includes(event.category) ? [event.category, ...ADD_CATEGORIES] : ADD_CATEGORIES;
  const recordName = isLeaveRecord ? "출타" : isDutyRecord ? "근무" : "진급시험";

  const saveLeave = async (now: string) => {
    const uid = linkedLeave?.userId ?? event?.userId ?? (await currentUserId());
    const sameKind = linkedLeave && leaveKind === initialLeaveKind;
    const endDateValue = isLeaveOuting ? startDate : effectiveEnd;
    const sameDates = linkedLeave && linkedLeave.startDate === startDate && (linkedLeave.endDate ?? linkedLeave.startDate) === endDateValue;
    const days = isLeaveOuting ? null : sameKind && sameDates ? linkedLeave.days : (computedLeaveDays ?? 1);
    const hours = isLeaveOuting ? defaultOutingHours(leaveOpt.subType, startDate) : null;
    return saveLeaveChanges(
      records,
      {
        type: leaveOpt.type,
        subType: sameKind ? linkedLeave.subType : leaveOpt.subType,
        direction: "used",
        // 상태는 날짜로 정해요 (예정 → 출타 중 → 다녀옴). 캘린더에서 다시 저장하면 취소도 풀려요.
        status: storedLeaveStatus(false, endDateValue, todayISO()),
        days,
        hours,
        startDate,
        endDate: endDateValue,
        boardMonth: linkedLeave?.boardMonth,
        boardRound: linkedLeave?.boardRound,
        expiresOn: linkedLeave?.expiresOn,
        grantedRank: linkedLeave?.grantedRank,
        grantId: effectiveLeaveGrantId || null,
        reason: title.trim() || (linkedLeave ? null : leaveTitle({ type: leaveOpt.type, subType: leaveOpt.subType, direction: "used" })),
        memo: linkedLeave ? linkedLeave.memo : location.trim() ? `장소: ${location.trim()}` : (event?.description ?? null),
      },
      { userId: uid, now, newId },
      linkedLeave?.id,
      { linkEventId, exportToIcs },
    );
  };

  const saveDuty = async (now: string) => {
    const uid = linkedDuty?.userId ?? event?.userId ?? (await currentUserId());
    const sameTimes = linkedDuty && linkedDuty.startAt === startAt && linkedDuty.endAt === endAt;
    return saveDutyChanges(
      records,
      {
        kind: dutyKind,
        title: title.trim() || DUTY_KIND_NAMES[dutyKind],
        startAt,
        endAt,
        minutes: sameTimes ? linkedDuty.minutes : null,
        location: location.trim() || null,
        memo: linkedDuty ? linkedDuty.memo : (event?.description ?? null),
      },
      { userId: uid, now, newId },
      linkedDuty?.id,
      { linkEventId, exportToIcs },
    );
  };

  const saveExam = async (now: string) => {
    const uid = linkedExam?.userId ?? event?.userId ?? (await currentUserId());
    const grade = linkedExam ? linkedExam.grade : detectGrade(`${title} ${event?.description ?? ""}`);
    return saveExamChanges(
      records,
      {
        subject: examSubject,
        targetRank: linkedExam?.targetRank ?? examTargetRank(startDate, settings ?? null),
        takenOn: startDate,
        grade,
        passed: linkedExam ? linkedExam.passed : passedFromGrade(grade),
        score: linkedExam?.score ?? null,
        memo: linkedExam ? linkedExam.memo : (event?.description ?? null),
      },
      { userId: uid, now, newId },
      linkedExam?.id,
      { linkEventId, exportToIcs },
    );
  };

  return (
    <FormSheet title={label} description={formatKoreanDate(startDate)} onClose={onDone}>
      <form
        aria-label={label}
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!valid) return;
          setSaving(true);
          const now = new Date().toISOString();
          if (recordMode) {
            const changes = isLeaveRecord ? await saveLeave(now) : isDutyRecord ? await saveDuty(now) : await saveExam(now);
            await saveRecordChanges(changes);
            setSaving(false);
            onDone();
            return;
          }
          const changes = emptyChanges();
          const base: CalendarEvent = event ?? {
            id: newId(),
            userId: await currentUserId(),
            createdAt: now,
            updatedAt: now,
            title: "",
            description: null,
            location: null,
            allDay,
            startAt,
            endAt,
            recurrenceRule: null,
            category,
            linkedTable: null,
            linkedId: null,
            source: "mililog",
            externalUid: null,
            externalUpdatedAt: null,
            exportToIcs,
          };
          const ruleChanged = rrule !== (event?.recurrenceRule ?? null);
          changes.upsert.calendarEvents.push({
            ...base,
            updatedAt: now,
            title: title.trim() || (category === "rest" ? CATEGORY_NAMES.rest : ""),
            location: location.trim() || null,
            allDay,
            startAt,
            endAt,
            category,
            exportToIcs,
            recurrenceRule: rrule,
            // 반복 규칙이 바뀌면 예전에 뺀 회차(EXDATE)는 맞지 않아서 비워요.
            exdates: ruleChanged ? (event ? [] : undefined) : base.exdates,
            // 연결 기록이 사라진 일정이면 끊어진 연결도 정리해요.
            linkedTable: hasLinkedRecord ? base.linkedTable : null,
            linkedId: hasLinkedRecord ? base.linkedId : null,
          });
          await saveRecordChanges(changes);
          setSaving(false);
          onDone();
        }}
      >
        {!isExamRecord && (
          <label className="block">
            <span className="text-[13px] font-semibold text-muted-foreground">제목{recordMode ? " (비우면 자동 입력)" : ""}</span>
            <Input
              autoFocus
              required={!recordMode && category !== "rest"}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                // 근무 종류를 직접 고르지 않았으면 제목으로 맞춰요 (예: "식기" → 식기)
                if (!linkedDuty && !dutyKindTouched) {
                  const g = guessDutyKind(e.target.value);
                  if (g) setDutyKind(g);
                }
              }}
              placeholder={
                isLeaveRecord ? `예: ${LEAVE_KIND_FULL_LABELS[leaveKind]}` : isDutyRecord ? `예: ${DUTY_KIND_NAMES[dutyKind]}` : category === "rest" ? "비우면 전투휴무" : "예: 면회, 병원 진료"
              }
              className="mt-1.5"
            />
          </label>
        )}
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-[13px] font-semibold text-muted-foreground">분류</span>
            <NativeSelect
              value={category}
              disabled={hasLinkedRecord}
              onChange={(e) => setCategory(e.target.value as CalendarCategory)}
              className="mt-1.5"
            >
              {categories.map((c) => (
                <NativeSelectOption key={c} value={c}>
                  {CATEGORY_NAMES[c]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
          {isLeaveRecord ? (
            <label className="block">
              <span className="text-[13px] font-semibold text-muted-foreground">출타 종류</span>
              <NativeSelect value={leaveKind} onChange={(e) => setLeaveKind(e.target.value as LeaveKind)} className="mt-1.5">
                {calendarLeaveGroups(initialLeaveKind).map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.kinds.map((k) => (
                      <NativeSelectOption key={k} value={k}>
                        {CALENDAR_LEAVE_OPTION_LABELS[k]}
                      </NativeSelectOption>
                    ))}
                  </optgroup>
                ))}
              </NativeSelect>
            </label>
          ) : isDutyRecord ? (
            <label className="block">
              <span className="text-[13px] font-semibold text-muted-foreground">근무 종류</span>
              <NativeSelect
                value={dutyKind}
                onChange={(e) => {
                  setDutyKind(e.target.value as DutyKind);
                  setDutyKindTouched(true);
                }}
                className="mt-1.5"
              >
                {(Object.keys(DUTY_KIND_NAMES) as DutyKind[]).map((k) => (
                  <NativeSelectOption key={k} value={k}>
                    {DUTY_KIND_NAMES[k]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
          ) : isExamRecord ? (
            <label className="block">
              <span className="text-[13px] font-semibold text-muted-foreground">시험 과목</span>
              <NativeSelect value={examSubject} onChange={(e) => setExamSubject(e.target.value as ExamSubject)} className="mt-1.5">
                {TEST_SUBJECTS.map((s) => (
                  <NativeSelectOption key={s} value={s}>
                    {EXAM_SUBJECT_LABELS[s]}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
          ) : (
            <label className="flex h-11 items-center justify-between gap-2 self-end rounded-md border border-input px-3.5">
              <span className="text-[15px] font-medium">종일</span>
              <Switch checked={allDay} onCheckedChange={setAllDay} />
            </label>
          )}
        </div>
        {leaveGrantOptions.length > 0 && (
          <div className="space-y-1">
            <label className="block">
              <span className="text-[13px] font-semibold text-muted-foreground">사용할 부여 항목</span>
              <NativeSelect value={effectiveLeaveGrantId} onChange={(e) => setLeaveGrantId(e.target.value)} className="mt-1.5">
                <NativeSelectOption value="">선택 안 함 (전체에서 차감)</NativeSelectOption>
                {leaveGrantOptions.map((g) => (
                  <NativeSelectOption key={g.grant.id} value={g.grant.id}>
                    {formatGrantOptionLabel(g)}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </label>
            {selectedLeaveGrant && selectedLeaveGrant.remaining < shownLeaveDays && (
              <p className="text-xs font-medium text-destructive">
                선택한 항목 잔여({selectedLeaveGrant.remaining}일)보다 많이 써요.
              </p>
            )}
          </div>
        )}
        {recordMode && (
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              {hasLinkedRecord ? `${recordName} 기록과 연결됨` : `${recordName} 기록에도 등록돼요`}
            </p>
            {isDutyRecord && (
              <label className="flex items-center gap-2 text-xs font-medium">
                <span>종일</span>
                <Switch checked={allDay} onCheckedChange={setAllDay} />
              </label>
            )}
          </div>
        )}
        {category === "rest" && (
          <p className="text-xs text-muted-foreground">휴가 일수·근무 통계에 들어가지 않아요.</p>
        )}
        {recordTable && rrule && (
          <p className="text-xs text-muted-foreground">반복 일정은 일정으로만 저장돼요.</p>
        )}
        {isLeaveRecord && !hasLinkedRecord && (
          <p className="text-xs text-muted-foreground">
            {isLeaveOuting
              ? "외출 횟수에 반영돼요."
              : `${leaveOpt.type === "overnight" ? "정기외박" : "휴가"} ${shownLeaveDays}일 차감`}
          </p>
        )}
        {passWarnings.length > 0 && (
          <div role="alert" className="space-y-1 border-l-2 border-destructive py-0.5 pl-3 text-xs font-medium text-destructive">
            {passWarnings.map((w) => (
              <p key={w}>{w}</p>
            ))}
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-[13px] font-semibold text-muted-foreground">{effectiveAllDay ? (isExamRecord ? "응시일" : "시작일") : "날짜"}</span>
            <Input
              type="date"
              value={startDate}
              onChange={(e) => {
                const v = e.target.value || startDate;
                setStartDate(v);
                if (endDate < v) setEndDate(v);
              }}
              className="mt-1.5"
            />
          </label>
          {effectiveAllDay && !isLeaveOuting && !isExamRecord && (
            <label className="block">
              <span className="text-[13px] font-semibold text-muted-foreground">종료일</span>
              <Input type="date" min={startDate} value={endDate} onChange={(e) => setEndDate(e.target.value || startDate)} className="mt-1.5" />
            </label>
          )}
        </div>
        {!effectiveAllDay && (
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-[13px] font-semibold text-muted-foreground">시작</span>
              <Input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="mt-1.5" />
            </label>
            <label className="block">
              <span className="text-[13px] font-semibold text-muted-foreground">끝</span>
              <Input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="mt-1.5" />
            </label>
            {endTime <= startTime && <p className="col-span-2 -mt-1 text-xs text-muted-foreground">끝 시각이 시작보다 빨라서 다음 날로 넣어요.</p>}
          </div>
        )}
        {!hasLinkedRecord && (
          <div className="space-y-3 border-y border-border py-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[15px] font-medium">반복</span>
              <NativeSelect
                aria-label="반복"
                value={keepCustom ? "custom" : repeat.freq}
                onChange={(e) => {
                  const v = e.target.value;
                  if (v === "custom") return setKeepCustom(true);
                  setKeepCustom(false);
                  patchRepeat({ freq: v as RepeatFreq, ...(v === "WEEKLY" && repeat.freq !== "WEEKLY" ? { weekdays: [weekdayOfISO(startDate)] } : {}) });
                }}
                className="mt-0 w-40"
              >
                {initialRepeat === "custom" && <NativeSelectOption value="custom">기존 규칙 유지</NativeSelectOption>}
                <NativeSelectOption value="none">안 함</NativeSelectOption>
                <NativeSelectOption value="DAILY">매일</NativeSelectOption>
                <NativeSelectOption value="WEEKLY">매주</NativeSelectOption>
                <NativeSelectOption value="MONTHLY">매월</NativeSelectOption>
                <NativeSelectOption value="YEARLY">매년</NativeSelectOption>
              </NativeSelect>
            </div>
            {keepCustom && event?.recurrenceRule && (
              <p className="text-[12px] break-all text-muted-foreground">가져온 반복 규칙을 그대로 써요 ({event.recurrenceRule})</p>
            )}
            {!keepCustom && repeat.freq !== "none" && (
              <>
                {repeat.freq === "WEEKLY" && (
                  <div role="group" aria-label="반복 요일" className="grid grid-cols-7 gap-1">
                    {WEEKDAY_SHORT.map((label, d) => {
                      const on = repeat.weekdays.includes(d);
                      return (
                        <button
                          key={label}
                          type="button"
                          aria-pressed={on}
                          onClick={() =>
                            patchRepeat({ weekdays: on ? repeat.weekdays.filter((x) => x !== d) : [...repeat.weekdays, d] })
                          }
                          className={cn(
                            "h-9 rounded-lg text-[13px] font-semibold transition-colors",
                            on ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-[13px] font-semibold text-muted-foreground">간격</span>
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={99}
                      value={repeat.interval}
                      onChange={(e) => patchRepeat({ interval: Math.max(1, Math.min(99, Number(e.target.value) || 1)) })}
                      className="mt-1.5"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[13px] font-semibold text-muted-foreground">끝</span>
                    <NativeSelect value={repeat.end} onChange={(e) => patchRepeat({ end: e.target.value as RepeatForm["end"] })} className="mt-1.5">
                      <NativeSelectOption value="never">계속</NativeSelectOption>
                      <NativeSelectOption value="until">날짜까지</NativeSelectOption>
                      <NativeSelectOption value="count">횟수</NativeSelectOption>
                    </NativeSelect>
                  </label>
                </div>
                {repeat.end === "until" && (
                  <label className="block">
                    <span className="text-[13px] font-semibold text-muted-foreground">마지막 날</span>
                    <Input type="date" min={startDate} value={repeat.until} onChange={(e) => patchRepeat({ until: e.target.value || startDate })} className="mt-1.5" />
                  </label>
                )}
                {repeat.end === "count" && (
                  <label className="block">
                    <span className="text-[13px] font-semibold text-muted-foreground">반복 횟수</span>
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={999}
                      value={repeat.count}
                      onChange={(e) => patchRepeat({ count: Math.max(1, Math.min(999, Number(e.target.value) || 1)) })}
                      className="mt-1.5"
                    />
                  </label>
                )}
                <p className="text-[12px] font-medium text-primary" data-testid="repeat-summary">
                  {describeRepeat(repeat)}
                </p>
              </>
            )}
          </div>
        )}
        {!isLeaveRecord && !isExamRecord && (
          <label className="block">
            <span className="text-[13px] font-semibold text-muted-foreground">장소 (선택)</span>
            <Input value={location} onChange={(e) => setLocation(e.target.value)} className="mt-1.5" />
          </label>
        )}
        <label className="flex items-center justify-between gap-3 border-y border-border py-3">
          <span>
            <span className="block text-[15px] font-medium">구독 캘린더에 보내기</span>
            <span className="block text-[12px] text-faint">.ics 구독에 포함</span>
          </span>
          <Switch checked={exportToIcs} onCheckedChange={setExportToIcs} />
        </label>
        {event?.recurrenceRule && <p className="text-[12px] text-muted-foreground">바꾸면 반복 전체에 적용돼요.</p>}
        <div className="grid grid-cols-2 gap-2 pt-2">
          <Button variant="outline" onClick={onDone}>
            취소
          </Button>
          <Button type="submit" disabled={!valid || saving}>
            {saving ? "저장 중…" : "저장"}
          </Button>
        </div>
      </form>
    </FormSheet>
  );
}
