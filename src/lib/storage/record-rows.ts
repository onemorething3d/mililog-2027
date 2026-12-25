/**
 * 기록 ↔ Supabase 행 변환 (camelCase ↔ snake_case).
 * 클라이언트 동기화와 구독 피드 서버(서비스 키) 둘 다 써요.
 */
import type { MililogRecords, RecordTable } from "@/lib/calendar/records";

export const RECORD_DB_TABLES: Record<RecordTable, string> = {
  calendarEvents: "calendar_events",
  leaves: "leaves",
  meritPoints: "merit_points",
  duties: "duties",
  promotionExams: "promotion_exams",
};

const camelToSnake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const snakeToCamel = (k: string) => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

/** 필드 이름이 규칙과 다른 것 */
const RENAMES: Partial<Record<RecordTable, Record<string, string>>> = {
  calendarEvents: { exdates: "recurrence_exdates" },
};

const GRANT_TAG_RE = /\n?\[\[grant:([^\]]+)\]\]/g;

function encodeLeaveGrantInMemo(memo: unknown, grantId: unknown): string | null {
  const clean = typeof memo === "string" ? memo.replace(GRANT_TAG_RE, "").trim() : "";
  if (typeof grantId !== "string" || !grantId) return clean || null;
  return clean ? `${clean}\n[[grant:${grantId}]]` : `[[grant:${grantId}]]`;
}

function decodeLeaveGrantFromMemo(memo: unknown): { memo: string | null; grantId: string | null } {
  if (typeof memo !== "string") return { memo: (memo as string | null | undefined) ?? null, grantId: null };
  let grantId: string | null = null;
  const clean = memo
    .replace(GRANT_TAG_RE, (_, id: string) => {
      grantId = id;
      return "";
    })
    .trim();
  return { memo: clean || null, grantId };
}

export function recordToRow(table: RecordTable, record: object): Record<string, unknown> {
  const renames = RENAMES[table] ?? {};
  const row: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(record)) {
    if (v === undefined) continue;
    if (table === "leaves" && k === "grantId") continue;
    row[renames[k] ?? camelToSnake(k)] = v;
  }
  if (table === "leaves") {
    const rec = record as { memo?: unknown; grantId?: unknown };
    if ("grantId" in rec || "memo" in rec) {
      row.memo = encodeLeaveGrantInMemo(rec.memo, rec.grantId);
    }
  }
  // PostgREST 배치 upsert는 배열의 한 행에 키가 빠지면 NULL을 채워 NOT NULL 제약을 깨요.
  if (table === "calendarEvents" && !Array.isArray(row.recurrence_exdates)) {
    row.recurrence_exdates = [];
  }
  return row;
}

export function rowToRecord<T>(table: RecordTable, row: Record<string, unknown>): T {
  const reverse = Object.fromEntries(Object.entries(RENAMES[table] ?? {}).map(([a, b]) => [b, a]));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[reverse[k] ?? snakeToCamel(k)] = v;
  if (table === "leaves") {
    const { memo, grantId } = decodeLeaveGrantFromMemo(out.memo);
    out.memo = memo;
    if (grantId) out.grantId = grantId;
  }
  // numeric 컬럼은 문자열로 올 수 있어요.
  for (const key of ["days", "hours", "score", "convertedLeaveDays"]) {
    if (typeof out[key] === "string") out[key] = Number(out[key]);
  }
  return out as T;
}

export function rowsToRecords(rows: Record<RecordTable, Record<string, unknown>[]>): MililogRecords {
  return {
    calendarEvents: rows.calendarEvents.map((r) => rowToRecord("calendarEvents", r)),
    leaves: rows.leaves.map((r) => rowToRecord("leaves", r)),
    meritPoints: (rows.meritPoints ?? []).map((r) => rowToRecord("meritPoints", r)),
    duties: rows.duties.map((r) => rowToRecord("duties", r)),
    promotionExams: rows.promotionExams.map((r) => rowToRecord("promotionExams", r)),
  };
}
