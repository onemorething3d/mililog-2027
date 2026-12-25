import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EMPTY_RECORDS, emptyChanges } from "@/lib/calendar/records";
import { createServiceSettings } from "@/lib/military";
import { recordsStore } from "../records-store";
import { saveRecordChanges } from "../remote-records";
import { saveSettings } from "../remote-sync";
import { settingsStore } from "../settings-store";
import { syncAfterSave, syncNow } from "../sync";
import { EMPTY_SYNC_META, hasPending, parseSyncMeta, SYNC_META_STORAGE_KEY, syncMetaStore } from "../sync-meta";

const api = vi.hoisted(() => ({
  user: "u1",
  upsert: vi.fn(),
  remove: vi.fn(),
  getUser: vi.fn(),
  rows: [] as object[],
}));

vi.mock("@/lib/supabase/client", () => ({
  sessionUserId: async () => api.user,
  storedSessionUser: () => null,
  clearRefreshFailureCooldown: () => {},
  getSupabase: () => ({
    auth: { getUser: api.getUser },
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => ({ data: null }),
          order: () => ({ range: () => ({ data: table === "duties" ? api.rows : [] }) }),
        }),
      }),
      upsert: api.upsert,
      delete: () => ({ eq: () => ({ in: api.remove }) }),
    }),
  }),
}));

function edit(title: string) {
  const changes = emptyChanges();
  changes.upsert.duties.push({
    id: "a", userId: "u1", kind: "duty", title, startAt: "2026-01-01T00:00:00Z",
    createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z",
    endAt: null, minutes: null, location: null, memo: null,
  });
  return changes;
}

function remove() {
  const changes = emptyChanges();
  changes.remove.duties.push("a");
  return changes;
}

beforeEach(() => {
  vi.resetAllMocks();
  api.user = "u1";
  api.rows = [{ id: "a", title: "server", updated_at: "2026-12-01T00:00:00Z" }];
  api.getUser.mockImplementation(() => ({ data: { user: { id: api.user } } }));
  api.upsert.mockResolvedValue({ error: null });
  api.remove.mockResolvedValue({ error: null });
  const data = new Map<string, string>();
  vi.stubGlobal("window", { localStorage: {
    getItem: (key: string) => data.get(key),
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  } });
  vi.stubGlobal("navigator", { onLine: false });
  recordsStore.set(EMPTY_RECORDS);
  settingsStore.set(null);
  syncMetaStore.set({ ...EMPTY_SYNC_META, userId: "u1", lastSyncedAt: "2026-11-01T00:00:00Z" });
});

afterEach(() => vi.unstubAllGlobals());

it("persists only the latest offline action per ID and retries a failed upload despite server clock skew", async () => {
  await saveRecordChanges(edit("first"));
  await saveRecordChanges(remove());
  await saveRecordChanges(edit("last"));
  expect(api.getUser).not.toHaveBeenCalled();
  const stored = parseSyncMeta(JSON.parse(window.localStorage.getItem(SYNC_META_STORAGE_KEY)!));
  expect(stored.pendingUpserts.duties).toEqual(["a"]);
  expect(stored.pendingRemovals.duties).toEqual([]);
  syncMetaStore.set(stored);
  vi.stubGlobal("navigator", { onLine: true });
  api.upsert.mockResolvedValueOnce({ error: { message: "network" } });
  expect(await syncNow()).toBe("error");
  expect(hasPending(syncMetaStore.getSnapshot())).toBe(true);
  expect(await syncNow()).toBe("synced");
  expect(api.upsert).toHaveBeenLastCalledWith([expect.objectContaining({ id: "a", title: "last" })]);
  expect(hasPending(syncMetaStore.getSnapshot())).toBe(false);
});

it("serializes a delete made during an in-flight upsert without resurrecting the row", async () => {
  vi.stubGlobal("navigator", { onLine: true });
  let deletion: Promise<string> | undefined;
  api.upsert.mockImplementationOnce(() => {
    deletion = saveRecordChanges(remove());
    expect(syncMetaStore.getSnapshot().pendingRemovals.duties).toEqual(["a"]);
    return { error: null };
  });
  expect(await saveRecordChanges(edit("first"))).toBe("synced");
  expect(await deletion).toBe("synced");
  expect(api.remove).toHaveBeenCalledExactlyOnceWith("id", ["a"]);
  expect(recordsStore.getSnapshot().duties).toEqual([]);
  expect(hasPending(syncMetaStore.getSnapshot())).toBe(false);
});

it("keeps pending profile and delete operations isolated until their owner reconnects", async () => {
  await saveSettings(createServiceSettings("2026-03-01"));
  await saveRecordChanges(remove());
  api.user = "u2";
  vi.stubGlobal("navigator", { onLine: true });
  expect(await syncNow()).toBe("error");
  expect(api.upsert).not.toHaveBeenCalled();
  expect(api.remove).not.toHaveBeenCalled();
  expect(syncMetaStore.getSnapshot().profilePending).toBe(true);
  api.user = "u1";
  expect(await syncNow()).toBe("synced");
  expect(api.upsert).toHaveBeenCalledWith(expect.objectContaining({ user_id: "u1" }));
  expect(api.remove).toHaveBeenCalledWith("id", ["a"]);
  expect(hasPending(syncMetaStore.getSnapshot())).toBe(false);
});

it("preserves deletes from the previous storage format", () => {
  const meta = parseSyncMeta({ pendingRemovals: { duties: ["a"] } });
  expect(meta.pendingRemovals.duties).toEqual(["a"]);
  expect(meta.pendingUpserts.duties).toEqual([]);
  expect(hasPending(meta)).toBe(true);
});

it("warns when local storage is full and clears the warning after a successful save", async () => {
  const { storageHealth } = await import("../persist");
  vi.spyOn(window.localStorage, "setItem").mockImplementationOnce(() => { throw new Error("quota"); });
  await saveRecordChanges(edit("memory"));
  expect(storageHealth.hasFailure()).toBe(true);
  expect(recordsStore.getSnapshot().duties[0].title).toBe("memory");
  await saveRecordChanges(edit("persistent"));
  expect(storageHealth.hasFailure()).toBe(false);
});

it("does not keep a save button waiting on a slow network", async () => {
  vi.useFakeTimers();
  try {
    vi.stubGlobal("navigator", { onLine: true });
    let finish: (v: { error: null }) => void = () => {};
    api.upsert.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    recordsStore.apply(edit("slow"));
    const { queueChanges } = await import("../sync-meta");
    queueChanges(edit("slow"));
    const result = syncAfterSave(1000);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await result).toBe("pending");
    expect(hasPending(syncMetaStore.getSnapshot())).toBe(true);
    finish({ error: null });
    expect(await syncNow()).toBe("synced");
    expect(hasPending(syncMetaStore.getSnapshot())).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
