"use client";

import { useSyncExternalStore } from "react";
import { kstTimeOf, toKstISO } from "@/lib/calendar/time";
import { todayISO, type ISODate, type ServiceSettings } from "@/lib/military";
import type { MililogRecords } from "@/lib/calendar/records";
import { recordsStore } from "@/lib/storage/records-store";
import { syncStatusStore, type SyncStatus } from "@/lib/storage/sync";
import { syncMetaStore, type SyncMeta } from "@/lib/storage/sync-meta";
import { settingsStore } from "@/lib/storage/settings-store";
import { prefsStore, type MililogPrefs } from "@/lib/storage/prefs-store";

/** 저장된 복무 설정. 서버 렌더링 중에는 undefined, 설정이 없으면 null. */
export function useServiceSettings(): ServiceSettings | null | undefined {
  return useSyncExternalStore(settingsStore.subscribe, settingsStore.getSnapshot, settingsStore.getServerSnapshot);
}

/** 캘린더 일정·출타·근무·시험 기록. 서버 렌더링 중에는 undefined. */
export function useRecords(): MililogRecords | undefined {
  return useSyncExternalStore(recordsStore.subscribe, recordsStore.getSnapshot, recordsStore.getServerSnapshot);
}

/** 기기 공통 설정 (기본 연가 일수 등). 서버 렌더링 중에는 undefined. */
export function usePrefs(): MililogPrefs | undefined {
  return useSyncExternalStore(prefsStore.subscribe, prefsStore.getSnapshot, prefsStore.getServerSnapshot);
}

function subscribeMinute(callback: () => void) {
  const id = window.setInterval(callback, 60_000);
  const onVisible = () => document.visibilityState === "visible" && callback();
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    window.clearInterval(id);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

/** 한국 시간 기준 오늘. 서버 렌더링 중에는 null (프리렌더에 날짜를 굽지 않아요). */
export function useToday(): ISODate | null {
  return useSyncExternalStore(
    subscribeMinute,
    () => todayISO(),
    () => null,
  );
}

/** 한국 시간 기준 현재 시각(`HH:mm`). 서버 렌더링 중에는 null. */
export function useNowTime(): string | null {
  return useSyncExternalStore(
    subscribeMinute,
    () => kstTimeOf(toKstISO(Date.now())),
    () => null,
  );
}

/** 동기화 진행 상태 (돌고 있는지, 마지막 결과) */
export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(syncStatusStore.subscribe, syncStatusStore.getSnapshot, syncStatusStore.getSnapshot);
}

/** 동기화 메타 (마지막 동기화 시각 등). 서버 렌더링 중에는 undefined. */
export function useSyncMeta(): SyncMeta | undefined {
  return useSyncExternalStore(syncMetaStore.subscribe, syncMetaStore.getSnapshot, syncMetaStore.getServerSnapshot);
}
