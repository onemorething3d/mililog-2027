import type { RecordChanges } from "@/lib/calendar/records";
import { getSupabase, sessionUserId } from "@/lib/supabase/client";
import { recordsStore } from "./records-store";
import type { SyncState } from "./remote-sync";
import { syncAfterSave } from "./sync";
import { queueChanges, syncMetaStore } from "./sync-meta";

export { isPlansMigrationError, needsPlansMigration } from "./remote-write";

export async function currentUserId(): Promise<string> {
  return syncMetaStore.getSnapshot().userId ?? (await sessionUserId()) ?? "local";
}

export async function saveRecordChanges(changes: RecordChanges): Promise<SyncState> {
  recordsStore.apply(changes);
  if (!getSupabase()) return "local-only";
  queueChanges(changes);
  return syncAfterSave();
}
