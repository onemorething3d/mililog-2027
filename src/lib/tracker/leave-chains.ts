/**
 * 붙여쓴(연속) 출타 묶음과 여러 출타를 한 번에 저장하는 도우미.
 * 외출은 붙여쓰기 대상이 아니라 묶음에서 빼요.
 */
import { emptyChanges, type MililogRecords, type RecordChanges, type RecordTable } from "@/lib/calendar/records";
import type { Leave, LeaveType } from "@/lib/domain/types";
import { addDays, type ISODate } from "@/lib/military";
import type { LinkEventOptions, RowMeta } from "./common";
import { deleteLeaveChanges, saveLeaveChanges, summarizeGrantUsage, type GrantUsageSummary, type LeaveInput } from "./leave";
import { round1 } from "./common";

export interface LeaveChain {
  /** 묶음 id (항목 id를 + 로 이은 값) */
  id: string;
  /** 시작일 순 */
  items: Leave[];
}

/** 붙여쓰기 대상: 사용 출타, 취소 아님, 시작일 있음, 외출 아님 */
export function isChainableLeave(l: Pick<Leave, "direction" | "status" | "type" | "startDate">): boolean {
  return l.direction === "used" && l.status !== "cancelled" && l.type !== "outing" && Boolean(l.startDate);
}

/**
 * 붙여쓴 연속 출타(휴가·외박)를 묶어요. 앞 출타의 복귀일과 같은 날이나 다음 날 시작하면 이어져요.
 * 두 건 이상인 묶음만 담아, 각 출타 id → 묶음으로 돌려줘요.
 */
export function buildLeaveChains(leaves: Leave[]): Map<string, LeaveChain> {
  const dated = leaves.filter(isChainableLeave).sort((a, b) => {
    const s = a.startDate!.localeCompare(b.startDate!);
    if (s !== 0) return s;
    const ae = a.endDate ?? a.startDate!;
    const be = b.endDate ?? b.startDate!;
    return ae.localeCompare(be) || a.createdAt.localeCompare(b.createdAt);
  });

  const groups: Leave[][] = [];
  for (const l of dated) {
    const prevGroup = groups[groups.length - 1];
    if (prevGroup) {
      // 묶음 안에서 가장 늦게 끝나는 날 기준으로 이어 붙여요.
      const prevEnd = prevGroup.reduce((max, x) => {
        const e = x.endDate ?? x.startDate!;
        return e > max ? e : max;
      }, prevGroup[0].endDate ?? prevGroup[0].startDate!);
      if (l.startDate! <= addDays(prevEnd, 1)) {
        prevGroup.push(l);
        continue;
      }
    }
    groups.push([l]);
  }

  const byLeaveId = new Map<string, LeaveChain>();
  for (const g of groups) {
    if (g.length < 2) continue;
    const chain = { id: g.map((x) => x.id).join("+"), items: g };
    for (const x of g) byLeaveId.set(x.id, chain);
  }
  return byLeaveId;
}

/** 이 출타와 붙여쓴 출타 전부 (묶음이 없으면 자기 하나) */
export function leaveChainOf(leaves: Leave[], leave: Leave): Leave[] {
  return buildLeaveChains(leaves).get(leave.id)?.items ?? [leave];
}

/** 붙여서 이어 쓸 다음 출타의 시작일: 앞 출타 복귀일 다음 날 */
export function nextChainStart(prev: { startDate: ISODate; endDate?: ISODate | null }): ISODate {
  return addDays(prev.endDate && prev.endDate > prev.startDate ? prev.endDate : prev.startDate, 1);
}

/** 변경분 여러 개를 하나로 합쳐요 (나중 것이 같은 id를 덮어요). */
export function mergeRecordChanges(...list: RecordChanges[]): RecordChanges {
  const out = emptyChanges();
  for (const c of list) {
    for (const table of Object.keys(out.upsert) as RecordTable[]) {
      const target = out.upsert[table] as { id: string }[];
      for (const row of c.upsert[table] as { id: string }[]) {
        const i = target.findIndex((r) => r.id === row.id);
        if (i >= 0) target[i] = row;
        else target.push(row);
      }
      for (const id of c.remove[table]) if (!out.remove[table].includes(id)) out.remove[table].push(id);
    }
  }
  // 지우는 행은 올리지 않아요.
  for (const table of Object.keys(out.upsert) as RecordTable[]) {
    const removed = new Set(out.remove[table]);
    (out.upsert as unknown as Record<RecordTable, { id: string }[]>)[table] = (out.upsert[table] as { id: string }[]).filter((r) => !removed.has(r.id));
  }
  return out;
}

export interface LeaveBatchItem {
  /** 고치는 기록 id (새 출타면 없음) */
  id?: string;
  input: LeaveInput;
}

/** 여러 출타를 한 번에 추가·수정·삭제하는 변경분 */
export function saveLeaveBatchChanges(
  records: MililogRecords,
  items: LeaveBatchItem[],
  removedIds: string[],
  meta: RowMeta,
  opts: LinkEventOptions = {},
): RecordChanges {
  const parts: RecordChanges[] = [];
  for (const id of removedIds) parts.push(deleteLeaveChanges(records, id));
  for (const it of items) parts.push(saveLeaveChanges(records, it.input, meta, it.id, opts));
  return mergeRecordChanges(...parts);
}

/**
 * 한 팝업에서 여러 출타를 고칠 때의 부여 항목 잔여.
 * 고치는 기록들의 기존 사용분은 빼고, 같은 팝업의 다른 출타가 고른 사용분을 더해 계산해요.
 */
export function summarizeGrantUsageForDrafts(
  leaves: Leave[],
  type: LeaveType,
  editingIds: string[],
  others: { grantId: string | null | undefined; days: number | null | undefined }[],
): GrantUsageSummary[] {
  const editing = new Set(editingIds);
  const base = summarizeGrantUsage(
    leaves.filter((l) => !editing.has(l.id)),
    { type },
  );
  return base.map((g) => {
    const extra = others.reduce((sum, o) => (o.grantId === g.grant.id ? sum + (o.days ?? 0) : sum), 0);
    if (extra === 0) return g;
    const used = round1(g.used + extra);
    return { ...g, used, remaining: round1(g.granted - used) };
  });
}
