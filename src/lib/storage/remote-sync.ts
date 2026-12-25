import type { ServiceSettings } from "@/lib/military";
import { getSupabase } from "@/lib/supabase/client";
import { prefsStore, type MililogPrefs } from "./prefs-store";
import { syncAfterSave } from "./sync";
import { settingsStore } from "./settings-store";
import { markProfileChanged } from "./sync-meta";

/** "pending": 이 기기에 저장했고 서버 동기화는 아직 진행 중(저장 버튼이 오래 기다리지 않게). */
export type SyncState = "local-only" | "signed-out" | "synced" | "error" | "pending";

export async function saveSettings(settings: ServiceSettings): Promise<SyncState> {
  settingsStore.set(settings);
  markProfileChanged();
  return syncAfterSave();
}

export async function savePrefs(prefs: MililogPrefs): Promise<SyncState> {
  prefsStore.set(prefs);
  if (!settingsStore.getSnapshot()) return getSupabase() ? "signed-out" : "local-only";
  markProfileChanged();
  return syncAfterSave();
}
