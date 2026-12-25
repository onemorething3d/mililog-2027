import { getSupabase } from "@/lib/supabase/client";
import { createBackup, serializeBackup, type MililogBackup } from "./backup";
import { prefsStore } from "./prefs-store";
import { recordsStore } from "./records-store";
import { settingsStore } from "./settings-store";
import { syncAfterSave } from "./sync";
import { markProfileChanged, syncMetaStore } from "./sync-meta";
import type { SyncState } from "./remote-sync";

/** 이 기기 데이터 전체를 백업 JSON 문자열로 */
export function exportBackupJson(): string {
  return serializeBackup(
    createBackup({
      settings: settingsStore.getSnapshot(),
      prefs: prefsStore.getSnapshot(),
      records: recordsStore.getSnapshot(),
    }),
  );
}

/**
 * 백업으로 이 기기 데이터를 통째로 바꿔요. 로그인돼 있으면 서버도 백업과 똑같이 맞춰요
 * (못 맞추면 `restorePending`이 남아 다음 동기화 때 다시 해요).
 */
export async function restoreBackup(backup: MililogBackup): Promise<SyncState> {
  settingsStore.set(backup.settings);
  prefsStore.set(backup.prefs);
  recordsStore.set(backup.records);
  markProfileChanged();
  if (syncMetaStore.getSnapshot().userId !== null || (await hasSession())) syncMetaStore.update({ restorePending: true });
  return syncAfterSave();
}

async function hasSession(): Promise<boolean> {
  const supabase = getSupabase();
  if (!supabase) return false;
  const { data } = await supabase.auth.getSession();
  return Boolean(data.session);
}
