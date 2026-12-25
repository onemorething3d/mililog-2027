import { persist } from "./persist";
import type { RecordChanges, RecordTable } from "@/lib/calendar/records";
import type { UUID } from "@/lib/domain/types";

/**
 * 기기 간 동기화 메타데이터 (이 기기 localStorage).
 *
 * - `userId`: 이 기기 데이터가 마지막으로 맞춰진 계정. null이면 한 번도 맞춘 적 없음(로컬 전용으로 쓰던 기기).
 * - `lastSyncedAt`: 마지막으로 서버와 다 맞춘 시각. 이후에 바뀐 로컬 기록만 "새로 만든 것"으로 보고 올려요.
 * - `profileUpdatedAt`: 복무 설정·기본 연가 일수를 이 기기에서 마지막으로 바꾼 시각.
 * - `pendingRemovals`: 오프라인 등으로 서버에서 못 지운 기록 id. 다음 동기화 때 먼저 지워요.
 * - `restorePending`: JSON 백업을 복원한 뒤 아직 서버에 못 올림 → 다음 동기화는 로컬을 정답으로 써요.
 */
export const SYNC_META_STORAGE_KEY = "mililog:sync-meta:v1";

export interface SyncMeta {
  userId: string | null;
  lastSyncedAt: string | null;
  profileUpdatedAt: string | null;
  pendingUpserts: Record<RecordTable, UUID[]>;
  profilePending: boolean;
  pendingRemovals: Record<RecordTable, UUID[]>;
  restorePending: boolean;
}

export function emptyRemovals(): Record<RecordTable, UUID[]> {
  return { calendarEvents: [], leaves: [], meritPoints: [], duties: [], promotionExams: [] };
}

export const EMPTY_SYNC_META: SyncMeta = {
  userId: null,
  lastSyncedAt: null,
  profileUpdatedAt: null,
  pendingUpserts: emptyRemovals(),
  profilePending: false,
  pendingRemovals: emptyRemovals(),
  restorePending: false,
};

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

export function parseSyncMeta(raw: unknown): SyncMeta {
  if (!raw || typeof raw !== "object") return EMPTY_SYNC_META;
  const r = raw as Record<string, unknown>;
  function idsByTable(value: unknown) {
    const result = emptyRemovals();
    if (!value || typeof value !== "object") return result;
    for (const table of Object.keys(result) as RecordTable[]) {
      const ids = (value as Record<string, unknown>)[table];
      if (Array.isArray(ids)) result[table] = ids.filter((id): id is string => typeof id === "string");
    }
    return result;
  }
  return {
    userId: str(r.userId),
    lastSyncedAt: str(r.lastSyncedAt),
    profileUpdatedAt: str(r.profileUpdatedAt),
    pendingRemovals: idsByTable(r.pendingRemovals),
    pendingUpserts: idsByTable(r.pendingUpserts),
    profilePending: r.profilePending === true,
    restorePending: r.restorePending === true,
  };
}

type Listener = () => void;
let memory: SyncMeta = EMPTY_SYNC_META;
let cache: SyncMeta | undefined;
const listeners = new Set<Listener>();

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function read(): SyncMeta {
  const s = storage();
  if (!s) return memory;
  try {
    const raw = s.getItem(SYNC_META_STORAGE_KEY);
    return raw ? parseSyncMeta(JSON.parse(raw)) : EMPTY_SYNC_META;
  } catch {
    return memory;
  }
}

function onStorage(event: StorageEvent) {
  if (event.key !== SYNC_META_STORAGE_KEY) return;
  cache = read();
  for (const listener of listeners) listener();
}

export const syncMetaStore = {
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    if (listeners.size === 1 && typeof window !== "undefined") window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      if (!listeners.size && typeof window !== "undefined") window.removeEventListener("storage", onStorage);
    };
  },
  getSnapshot(): SyncMeta {
    if (cache === undefined) cache = read();
    return cache;
  },
  getServerSnapshot(): SyncMeta | undefined {
    return undefined;
  },
  set(meta: SyncMeta): void {
    memory = meta;
    cache = meta;
    persist(SYNC_META_STORAGE_KEY, meta);
    for (const l of listeners) l();
  },
  update(patch: Partial<SyncMeta>): SyncMeta {
    const next = { ...syncMetaStore.getSnapshot(), ...patch };
    syncMetaStore.set(next);
    return next;
  },
};

/** 복무 설정·기본 연가 일수를 이 기기에서 바꿨다고 적어요. */
export function markProfileChanged(now: string = new Date().toISOString()): void {
  syncMetaStore.update({ profileUpdatedAt: now, profilePending: true });
}

export function hasPending(meta: SyncMeta): boolean {
  return meta.restorePending || meta.profilePending ||
    [...Object.values(meta.pendingUpserts), ...Object.values(meta.pendingRemovals)].some((ids) => ids.length > 0);
}

// 본문은 recordsStore에 있고 여기에는 각 id의 마지막 작업만 남겨요.
export function queueChanges(changes: RecordChanges): void {
  const meta = syncMetaStore.getSnapshot();
  const pendingUpserts = emptyRemovals();
  const pendingRemovals = emptyRemovals();
  for (const table of Object.keys(pendingUpserts) as RecordTable[]) {
    const writes = new Set(meta.pendingUpserts[table]);
    const deletes = new Set(meta.pendingRemovals[table]);
    for (const { id } of changes.upsert[table]) {
      deletes.delete(id);
      writes.add(id);
    }
    for (const id of changes.remove[table]) {
      writes.delete(id);
      deletes.add(id);
    }
    pendingUpserts[table] = [...writes];
    pendingRemovals[table] = [...deletes];
  }
  syncMetaStore.update({ pendingUpserts, pendingRemovals });
}
