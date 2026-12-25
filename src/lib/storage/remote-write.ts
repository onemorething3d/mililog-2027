import type { ServiceSettings } from "@/lib/military";
import type { MililogPrefs } from "./prefs-store";
import { settingsToProfileRow } from "./serialize";
import { type RecordChanges, type RecordTable } from "@/lib/calendar/records";
import { getSupabase, sessionUserId } from "@/lib/supabase/client";
import { RECORD_DB_TABLES, recordToRow } from "./record-rows";
import { chunk } from "./select-all";
import type { SyncState } from "./remote-sync";

/** 마이그레이션 0003·0004 전 DB면 설정 컬럼이 없어요 → 없는 컬럼만 빼고 다시 써요. */
const PREFS_COLUMNS = ["week_starts_on", "annual_leave_days"] as const;
function missingPrefsColumn(message: string | undefined): (typeof PREFS_COLUMNS)[number] | null {
  return PREFS_COLUMNS.find((c) => message?.includes(c)) ?? null;
}

/** 복무 프로필(설정 + 기본 연가 일수)을 서버에 저장해요 (로그인돼 있을 때만). */
export async function pushRemoteProfile(
  settings: ServiceSettings,
  prefs: MililogPrefs,
  expectedUserId: string,
): Promise<SyncState> {
  const supabase = getSupabase();
  if (!supabase) return "local-only";
  const userId = await sessionUserId(supabase);
  if (userId !== expectedUserId) return "signed-out";
  const row = settingsToProfileRow(userId, settings, prefs);
  let { error } = await supabase.from("service_profiles").upsert(row);
  for (let i = 0; error && i < PREFS_COLUMNS.length; i++) {
    const missing = missingPrefsColumn(error.message);
    if (!missing || !(missing in row)) break;
    delete row[missing];
    ({ error } = await supabase.from("service_profiles").upsert(row));
  }
  return error ? "error" : "synced";
}

/** delete ... in (id들)은 URL에 실려서 너무 길면 잘려요. upsert도 본문이 너무 크면 거절돼요. */
const DELETE_CHUNK = 100;
const UPSERT_CHUNK = 500;

/** 새 컬럼 (마이그레이션 0008 · 0009). 값이 비어 있으면 예전 DB에 올릴 때 빼도 돼요. */
const NEW_COLUMNS: Partial<Record<RecordTable, string[]>> = {
  meritPoints: ["planned"],
  promotionExams: ["details", "title"],
};

/**
 * 마이그레이션 0008(merit_points.planned · 일정 분류 rest)·0009(진급 점수제: conduct · details · title) 전 DB가 거절하는 행.
 * 이런 행은 예전 DB에 올리면 정보가 빠지므로 올리지 않고 이 기기에 남겨요.
 */
export function needsPlansMigration(table: RecordTable, row: Record<string, unknown>): boolean {
  if (table === "meritPoints") return row.planned === true;
  if (table === "calendarEvents") return row.category === "rest";
  if (table === "promotionExams") return row.subject === "conduct" || (row.details != null && row.details !== undefined) || Boolean(row.title);
  return false;
}

/** 0008·0009 전 DB의 오류인지 (새 컬럼 없음 · check 위반) */
export function isPlansMigrationError(error: { message?: string; code?: string } | null): boolean {
  const msg = error?.message ?? "";
  return (
    /'(planned|details|title)' column|column "(planned|details|title)"|column .*\.(planned|details|title) does not exist/.test(msg) ||
    msg.includes("calendar_events_category_check") ||
    msg.includes("promotion_exams_subject_check")
  );
}

export const PLANS_MIGRATION_MESSAGE =
  "서버 DB에 마이그레이션 0008·0009(계획 상·벌점 · 전투휴무 · 진급 점수제)가 아직 없어서 일부 기록은 이 기기에만 저장돼 있어요.";

let lastPushError: string | null = null;
/** 마지막으로 서버에 쓰다 난 오류 메시지 (동기화 상태 표시용) */
export function lastPushErrorMessage(): string | null {
  return lastPushError;
}

/** 0008 전 DB에 맞춘 행: 계획 상점·전투휴무 일정은 빼고, 확정 상점은 planned 컬럼을 지워요. */
function withoutPlansColumns(table: RecordTable, rows: Record<string, unknown>[]): Record<string, unknown>[] {
  return rows
    .filter((r) => !needsPlansMigration(table, r))
    .map((r) => {
      const cols = NEW_COLUMNS[table] ?? [];
      if (!cols.some((c) => c in r)) return r;
      const rest = { ...r };
      for (const c of cols) delete rest[c];
      return rest;
    });
}

/**
 * 변경분을 서버에 써요 (로그인돼 있을 때만). 외래 키 때문에 상점 → 출타·근무·시험 → 일정 순으로 올리고,
 * 지울 때는 반대로 지워요 (상점 전환의 상점·포상휴가 두 행이 같이 움직여요).
 */
export async function pushRecordChanges(changes: RecordChanges, expectedUserId: string): Promise<SyncState> {
  const supabase = getSupabase();
  if (!supabase) return "local-only";
  const userId = await sessionUserId(supabase);
  if (userId !== expectedUserId) return "signed-out";

  const order: RecordTable[] = ["meritPoints", "leaves", "duties", "promotionExams", "calendarEvents"];
  for (const table of [...order].reverse()) {
    const ids = changes.remove[table];
    if (ids.length === 0) continue;
    for (const part of chunk(ids, DELETE_CHUNK)) {
      const { error } = await supabase.from(RECORD_DB_TABLES[table]).delete().eq("user_id", userId).in("id", part);
      if (error) {
        lastPushError = error.message;
        return "error";
      }
    }
  }
  let migrationMissing = false;
  for (const table of order) {
    const rows = (changes.upsert[table] as object[]).map((r) => ({ ...recordToRow(table, r), user_id: userId }));
    if (rows.length === 0) continue;
    for (const part of chunk(rows, UPSERT_CHUNK)) {
      let { error } = await supabase.from(RECORD_DB_TABLES[table]).upsert(part);
      if (error && isPlansMigrationError(error)) {
        // 0008 전 DB: 올릴 수 있는 것만 올리고, 나머지는 이 기기에 남겨 둬요(동기화가 끝나지 않아 다음에 다시 시도).
        migrationMissing = true;
        const compatible = withoutPlansColumns(table, part);
        error = compatible.length > 0 ? (await supabase.from(RECORD_DB_TABLES[table]).upsert(compatible)).error : null;
      }
      if (error) {
        lastPushError = error.message;
        return "error";
      }
    }
  }
  if (migrationMissing) {
    lastPushError = PLANS_MIGRATION_MESSAGE;
    return "error";
  }
  lastPushError = null;
  return "synced";
}
