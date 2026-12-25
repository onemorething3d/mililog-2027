"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useSyncMeta, useSyncStatus } from "@/lib/hooks/use-service";
import { storageHealth } from "@/lib/storage/persist";
import { syncNow, syncStatusStore } from "@/lib/storage/sync";
import { hasPending, syncMetaStore } from "@/lib/storage/sync-meta";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase/client";

const RESYNC_AFTER_MS = 5 * 60_000;

function subscribeNetwork(listener: () => void) {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

export function SyncBootstrap() {
  const online = useSyncExternalStore(subscribeNetwork, () => navigator.onLine, () => true);
  const failed = useSyncExternalStore(storageHealth.subscribe, storageHealth.hasFailure, () => false);
  const meta = useSyncMeta();
  const status = useSyncStatus();

  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return;
    const sync = () => {
      if (navigator.onLine) void syncNow();
    };
    sync();
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_IN") window.setTimeout(sync, 0);
    });
    const retry = () => {
      if (document.visibilityState !== "visible" || syncStatusStore.getSnapshot().running) return;
      const current = syncMetaStore.getSnapshot();
      const last = current.lastSyncedAt;
      if (hasPending(current) || syncStatusStore.getSnapshot().state === "error" ||
          !last || Date.now() - Date.parse(last) >= RESYNC_AFTER_MS) sync();
    };
    const timer = window.setInterval(retry, 30_000);
    window.addEventListener("online", sync);
    window.addEventListener("focus", retry);
    document.addEventListener("visibilitychange", retry);
    return () => {
      data.subscription.unsubscribe();
      window.clearInterval(timer);
      window.removeEventListener("online", sync);
      window.removeEventListener("focus", retry);
      document.removeEventListener("visibilitychange", retry);
    };
  }, []);

  if (failed) {
    return (
      <p role="alert" className="mb-3 text-sm text-destructive">
        이 기기에 저장하지 못했어요. 앱을 닫기 전에 설정에서 JSON 백업을 받아 주세요.
      </p>
    );
  }
  if (!meta || !isSupabaseConfigured()) return null;
  const pending = hasPending(meta);
  if (online && !pending && status.state !== "error") return null;
  return (
    <div role="status" className="mb-3 rounded-lg bg-muted px-3 py-2 text-center text-xs font-medium">
      {!online ? (pending ? "오프라인 · 이 기기에 저장했어요. 연결되면 동기화해요." : "오프라인 · 이 기기에 저장해요.")
        : status.running ? "동기화 중…"
        : status.state === "error" ? "동기화 지연 · 자동으로 다시 시도해요."
        : "동기화 대기 중"}
      {online && !status.running && status.state === "error" && status.message && (
        <span className="mt-1 block break-words font-normal text-muted-foreground">{status.message}</span>
      )}
      {online && !status.running && (
        <button className="ml-2 underline" type="button" onClick={() => void syncNow()}>지금 동기화</button>
      )}
    </div>
  );
}
