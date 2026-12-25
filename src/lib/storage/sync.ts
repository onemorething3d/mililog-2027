import { EMPTY_RECORDS, emptyChanges, type MililogRecords, type RecordTable } from "@/lib/calendar/records";
import { clearRefreshFailureCooldown, getSupabase, sessionUserId, storedSessionUser } from "@/lib/supabase/client";
import { DEFAULT_PREFS, prefsStore } from "./prefs-store";
import { RECORD_DB_TABLES, rowsToRecords } from "./record-rows";
import { recordsStore } from "./records-store";
import { lastPushErrorMessage, pushRecordChanges, pushRemoteProfile } from "./remote-write";
import { selectAllRows } from "./select-all";
import type { SyncState } from "./remote-sync";
import { profileRowToPrefs, profileRowToSettings, type ServiceProfileRow } from "./serialize";
import { settingsStore } from "./settings-store";
import { mergeProfile, mergeRecords, type MergeContext, type RemoteProfile } from "./sync-merge";
import { emptyRemovals, hasPending, syncMetaStore } from "./sync-meta";

/**
 * 로컬 ↔ Supabase 전체 동기화 (앱을 열 때, 로그인 직후, 온라인 복귀, 수동 버튼, 백업 복원 뒤).
 * 받아오기 → `sync-merge.ts` 규칙으로 병합 → 로컬 반영 → 서버에 올리기 순서예요.
 */

export interface SyncStatus {
  running: boolean;
  /** 마지막 동기화 결과 (아직 안 했으면 null) */
  state: SyncState | null;
  message: string | null;
}

let status: SyncStatus = { running: false, state: null, message: null };
const listeners = new Set<() => void>();

function setStatus(patch: Partial<SyncStatus>) {
  status = { ...status, ...patch };
  for (const l of listeners) l();
}

export const syncStatusStore = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  getSnapshot: (): SyncStatus => status,
};

const TABLES = Object.keys(EMPTY_RECORDS) as RecordTable[];

let rerun = false;
let inflight: Promise<SyncState> | null = null;

/** 한 번에 하나만 돌아요. 돌고 있으면 그 결과를 같이 기다려요. */
export function syncNow(): Promise<SyncState> {
  if (inflight) {
    rerun = true;
    return inflight;
  }
  setStatus({ running: true, message: null });
  inflight = drain()
    .catch((e: unknown): SyncState => {
      setStatus({ message: e instanceof Error ? e.message : String(e) });
      return "error";
    })
    .then((state) => {
      setStatus({ running: false, state, ...(state === "error" ? {} : { message: null }) });
      inflight = null;
      return state;
    });
  return inflight;
}

/** 저장 버튼이 기다리는 최대 시간. 느린 망에서도 화면은 바로 넘어가고 동기화는 뒤에서 이어가요. */
export const SAVE_SYNC_WAIT_MS = 5_000;

/**
 * 로컬 저장 뒤 동기화를 시작하고 결과를 잠깐만 기다려요.
 * 시간 안에 안 끝나면 "pending"(이 기기에 저장됨, 동기화는 계속 진행)을 돌려줘요.
 */
export function syncAfterSave(waitMs: number = SAVE_SYNC_WAIT_MS): Promise<SyncState> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = new Promise<SyncState>((resolve) => {
    timer = setTimeout(() => resolve("pending"), waitMs);
  });
  return Promise.race([syncNow(), wait]).finally(() => clearTimeout(timer));
}

async function drain(): Promise<SyncState> {
  let state: SyncState;
  do {
    rerun = false;
    state = await runSync();
  } while (rerun);
  return state;
}

async function runSync(): Promise<SyncState> {
  const supabase = getSupabase();
  if (!supabase) return "local-only";
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    setStatus({ message: "오프라인이에요. 연결되면 자동으로 동기화해요." });
    return "error";
  }
  clearRefreshFailureCooldown(supabase);
  const { data: auth, error: authError } = await supabase.auth.getUser();
  const user = auth.user;
  if (!user) {
    // 세션은 있는데 Auth 서버에 못 닿았으면(오프라인 등) 로그아웃이 아니라 동기화 실패예요.
    if (authError && ((await sessionUserId(supabase)) || storedSessionUser(supabase))) {
      setStatus({ message: "서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요." });
      return "error";
    }
    return "signed-out";
  }

  const startedAt = new Date().toISOString();
  const [profileRes, ...recordRes] = await Promise.all([
    supabase.from("service_profiles").select("*").eq("user_id", user.id).maybeSingle<ServiceProfileRow>(),
    ...TABLES.map((t) => selectAllRows(supabase, RECORD_DB_TABLES[t], user.id)),
  ]);
  const failed = [profileRes, ...recordRes].find((r) => r.error);
  if (failed?.error) {
    setStatus({ message: failed.error.message });
    return "error";
  }

  if ((await sessionUserId(supabase)) !== user.id) return "signed-out";
  const meta = syncMetaStore.getSnapshot();
  const foreign = meta.userId !== null && meta.userId !== user.id;
  if (foreign && hasPending(meta)) {
    setStatus({ message: "이전 계정으로 로그인해 대기 중인 변경을 먼저 동기화해 주세요." });
    return "error";
  }
  const ctx: MergeContext = {
    userId: user.id,
    lastUserId: meta.userId,
    lastSyncedAt: meta.lastSyncedAt,
    pendingUpserts: meta.pendingUpserts,
    profilePending: meta.profilePending,
    mode: meta.restorePending ? "prefer-local" : "merge",
  };

  // 1. 프로필 (복무 설정 + 기본 연가 일수)
  const row = profileRes.data;
  const remoteProfile: RemoteProfile | null = row
    ? { settings: profileRowToSettings(row), prefs: profileRowToPrefs(row, foreign ? DEFAULT_PREFS : prefsStore.getSnapshot()), updatedAt: row.updated_at ?? null }
    : null;
  const profile = mergeProfile(
    { settings: settingsStore.getSnapshot(), prefs: prefsStore.getSnapshot(), updatedAt: meta.profileUpdatedAt },
    remoteProfile,
    ctx,
  );
  if (JSON.stringify(profile.settings) !== JSON.stringify(settingsStore.getSnapshot())) settingsStore.set(profile.settings);
  if (JSON.stringify(profile.prefs) !== JSON.stringify(prefsStore.getSnapshot())) prefsStore.set(profile.prefs);
  // 2. 기록
  const remoteRecords = rowsToRecords(
    Object.fromEntries(TABLES.map((t, i) => [t, recordRes[i].data ?? []])) as Record<RecordTable, Record<string, unknown>[]>,
  );
  const merged = mergeRecords(recordsStore.getSnapshot(), remoteRecords, ctx, meta.pendingRemovals);
  if (JSON.stringify(merged.records) !== JSON.stringify(recordsStore.getSnapshot())) recordsStore.set(merged.records);

  if (profile.push && profile.settings) {
    const s = await pushRemoteProfile(profile.settings, profile.prefs, user.id);
    if (s !== "synced") {
      if (s === "error") setStatus({ message: "복무 설정을 서버에 저장하지 못했어요." });
      return s;
    }
  }

  const changes = emptyChanges();
  changes.upsert = merged.upload as MililogRecords;
  changes.remove = merged.removeRemote;
  if (TABLES.some((t) => changes.upsert[t].length > 0 || changes.remove[t].length > 0)) {
    const s = await pushRecordChanges(changes, user.id);
    if (s !== "synced") {
      if (s === "error") setStatus({ message: lastPushErrorMessage() });
      return s;
    }
  }

  // 업로드 중 편집한 경우 스냅샷 전체를 다시 병합해요. 새 작업을 지우지 않아요.
  if (syncMetaStore.getSnapshot() !== meta) {
    rerun = true;
    return "synced";
  }
  syncMetaStore.update({
    userId: user.id,
    lastSyncedAt: startedAt,
    profileUpdatedAt: profile.push ? meta.profileUpdatedAt : (remoteProfile?.updatedAt ?? null),
    pendingRemovals: emptyRemovals(),
    pendingUpserts: emptyRemovals(),
    profilePending: false,
    restorePending: false,
  });
  return "synced";
}
