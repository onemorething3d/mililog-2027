/**
 * 캘린더 화면용: 한 달 격자와 날짜별 일정(반복 펼침, 여러 날 일정은 날마다) 계산.
 */
import { addDays, daysInMonth, formatISODate, type ISODate, type ServiceSettings } from "@/lib/military";
import type { CalendarCategory, CalendarEvent } from "@/lib/domain/types";
import { buildLeaveChains } from "@/lib/tracker/leave-chains";
import { isMilitaryCalendarEvent } from "./classify";
import { collectFeedEvents } from "./ics-build";
import type { MililogRecords } from "./records";
import { expandOccurrences } from "./recurrence";
import { eventDateSpan, kstDateOf, kstTimeOf, parseInstant } from "./time";

export interface AgendaItem {
  /** 화면 key (uid + 회차 시작) */
  key: string;
  /** 사용자가 만든·가져온 일정이면 id (지우기 가능), 계산된 일정이면 null */
  eventId: string | null;
  event: CalendarEvent | null;
  title: string;
  category: CalendarCategory;
  allDay: boolean;
  startAt: string;
  endAt: string | null;
  recurring: boolean;
  /** 이 날짜에서 보이는 시간 표시 (`09:00–11:00`, `종일`, `계속`) */
  timeLabel: string;
  /** 같은 회차(여러 날에 걸쳐도 하나)를 묶는 key */
  occurrenceKey: string;
  /** 이 회차가 걸친 첫날·마지막 날 (한국 시간) */
  spanFirst: ISODate;
  spanLast: ISODate;
  /** 붙여쓴 연속 출타 묶음이면 그 묶음 id와 묶음 안 순서·개수 (외출은 묶지 않아요) */
  chainId?: string;
  chainIndex?: number;
  chainSize?: number;
}

/** 월 격자: 일요일 시작, 6주 고정이 아니라 필요한 주만 */
/** 그 달을 덮는 주 단위 날짜 칸. weekStartsOn 0 = 일요일 시작, 1 = 월요일 시작 */
export function monthGrid(year: number, month: number, weekStartsOn: 0 | 1 = 0): ISODate[] {
  const weekdayOf = (day: number) => new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const first = formatISODate({ year, month, day: 1 });
  const lastDay = daysInMonth(year, month);
  const last = formatISODate({ year, month, day: lastDay });
  const start = addDays(first, -((weekdayOf(1) - weekStartsOn + 7) % 7));
  const end = addDays(last, (weekStartsOn + 6 - weekdayOf(lastDay) + 7) % 7);
  const days: ISODate[] = [];
  for (let x = start; x <= end; x = addDays(x, 1)) days.push(x);
  return days;
}

const CATEGORY_ORDER: Record<CalendarCategory, number> = { promotion: 0, leave: 1, rest: 2, exam: 3, duty: 4, personal: 5, other: 6 };

/** [from, to] 날짜별 일정 */
export function buildAgenda(
  settings: ServiceSettings | null,
  records: MililogRecords,
  from: ISODate,
  to: ISODate,
): Map<ISODate, AgendaItem[]> {
  const byId = new Map(records.calendarEvents.map((e) => [`${e.id}@mililog`, e]));
  // 화면에는 구독 제외(exportToIcs=false) 일정도 보여요.
  const feed = collectFeedEvents({
    settings,
    records: { ...records, calendarEvents: records.calendarEvents.map((e) => ({ ...e, exportToIcs: true })) },
  });

  const chains = buildLeaveChains(records.leaves);

  const out = new Map<ISODate, AgendaItem[]>();
  for (const fe of feed) {
    const event = byId.get(fe.uid) ?? null;
    // 개인·기타 일정은 캘린더에 보여 주지 않아요 (휴무·미출근·전투휴무와 기록에서 생긴 일정만)
    if (event && !isMilitaryCalendarEvent(event)) continue;
    const chain = event?.linkedTable === "leaves" && event.linkedId ? chains.get(event.linkedId) : undefined;
    const chainInfo = chain
      ? { chainId: chain.id, chainIndex: chain.items.findIndex((l) => l.id === event!.linkedId), chainSize: chain.items.length }
      : {};
    for (const occ of expandOccurrences(fe, from, to)) {
      const span = eventDateSpan({ allDay: fe.allDay, startAt: occ.startAt, endAt: occ.endAt });
      for (let date = span.first < from ? from : span.first; date <= span.last && date <= to; date = addDays(date, 1)) {
        const item: AgendaItem = {
          key: `${fe.uid}|${occ.startAt}|${date}`,
          eventId: event?.id ?? null,
          event,
          title: fe.title,
          category: fe.category,
          allDay: fe.allDay,
          startAt: occ.startAt,
          endAt: occ.endAt,
          recurring: Boolean(fe.recurrenceRule),
          timeLabel: timeLabel(fe.allDay, occ.startAt, occ.endAt, date),
          occurrenceKey: `${fe.uid}|${occ.startAt}`,
          spanFirst: span.first,
          spanLast: span.last,
          ...chainInfo,
        };
        const list = out.get(date) ?? [];
        list.push(item);
        out.set(date, list);
      }
    }
  }
  for (const list of out.values()) {
    list.sort(
      (a, b) =>
        Number(b.allDay) - Number(a.allDay) ||
        parseInstant(a.startAt) - parseInstant(b.startAt) ||
        CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category],
    );
  }
  return out;
}

function timeLabel(allDay: boolean, startAt: string, endAt: string | null, date: ISODate): string {
  if (allDay) return "종일";
  const startDate = kstDateOf(startAt);
  const endDate = endAt ? kstDateOf(parseInstant(endAt) - 1) : startDate;
  const start = startDate === date ? kstTimeOf(startAt) : null;
  const end = endAt && endDate === date ? kstTimeOf(endAt) : null;
  if (start && end) return `${start}–${end}`;
  if (start) return endAt ? `${start}–` : start;
  if (end) return `–${end}`;
  return "계속";
}
