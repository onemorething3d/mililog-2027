/**
 * JSON 백업 파일 (순수 함수). 복무 설정 + 기본 연가 일수 + 모든 기록을 한 파일로 주고받아요.
 * 클라우드 연결과 상관없이 쓸 수 있고, 가져올 때는 모양을 다시 검사해요.
 */
import { EMPTY_RECORDS, type MililogRecords, type RecordTable } from "@/lib/calendar/records";
import type { ServiceSettings } from "@/lib/military";
import { parsePrefs, type MililogPrefs } from "./prefs-store";
import { parseStoredRecords } from "./records-store";
import { parseStoredSettings } from "./serialize";

export const BACKUP_FORMAT = "mililog-backup";
export const BACKUP_VERSION = 1;

export interface MililogBackup {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  settings: ServiceSettings | null;
  prefs: MililogPrefs;
  records: MililogRecords;
}

export interface BackupData {
  settings: ServiceSettings | null;
  prefs: MililogPrefs;
  records: MililogRecords;
}

export function createBackup(data: BackupData, now: string = new Date().toISOString()): MililogBackup {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now,
    settings: data.settings,
    prefs: data.prefs,
    records: data.records,
  };
}

export function serializeBackup(backup: MililogBackup): string {
  return `${JSON.stringify(backup, null, 2)}\n`;
}

/** `mililog-backup-20261210-0930.json` (한국 시간) */
export function backupFileName(now: Date = new Date()): string {
  const kst = new Date(now.getTime() + 9 * 3600_000).toISOString();
  return `mililog-backup-${kst.slice(0, 10).replaceAll("-", "")}-${kst.slice(11, 16).replace(":", "")}.json`;
}

export type ParseBackupResult = { ok: true; backup: MililogBackup } | { ok: false; error: string };

export function parseBackup(text: string): ParseBackupResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "JSON 파일이 아니에요." };
  }
  if (!raw || typeof raw !== "object") return { ok: false, error: "백업 파일 모양이 아니에요." };
  const r = raw as Record<string, unknown>;
  if (r.format !== BACKUP_FORMAT) return { ok: false, error: "밀리로그 백업 파일이 아니에요." };
  if (typeof r.version !== "number" || r.version > BACKUP_VERSION) {
    return { ok: false, error: "더 새 버전 앱에서 만든 백업이에요. 앱을 업데이트해 주세요." };
  }
  const settings = r.settings == null ? null : parseStoredSettings(r.settings);
  if (r.settings != null && !settings) return { ok: false, error: "복무 설정 값이 올바르지 않아요." };
  return {
    ok: true,
    backup: {
      format: BACKUP_FORMAT,
      version: r.version,
      exportedAt: typeof r.exportedAt === "string" ? r.exportedAt : "",
      settings,
      prefs: parsePrefs(r.prefs),
      records: parseStoredRecords(r.records),
    },
  };
}

/** 미리보기용 개수 */
export function countRecords(records: MililogRecords): Record<RecordTable, number> & { total: number } {
  const counts = Object.fromEntries(
    (Object.keys(EMPTY_RECORDS) as RecordTable[]).map((t) => [t, records[t].length]),
  ) as Record<RecordTable, number>;
  return { ...counts, total: Object.values(counts).reduce((a, b) => a + b, 0) };
}
