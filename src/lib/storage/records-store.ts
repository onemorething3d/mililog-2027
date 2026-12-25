import { persist } from "./persist";
import { EMPTY_RECORDS, applyChanges, type MililogRecords, type RecordChanges } from "@/lib/calendar/records";

/**
 * 캘린더 일정 + 출타·근무·진급시험 기록의 클라이언트 저장소 (`settings-store.ts`와 같은 방식).
 * 화면은 항상 이 로컬 값을 읽고, 로그인돼 있으면 `remote-records.ts`가 서버에도 써요.
 *
 * snapshot: 서버 렌더링 중 `undefined`, 그 외 항상 묶음(비어 있을 수 있음).
 */
export const RECORDS_STORAGE_KEY = "mililog:records:v1";

type Listener = () => void;

let memory: MililogRecords = EMPTY_RECORDS;
let cache: MililogRecords | undefined;
const listeners = new Set<Listener>();

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** 저장된 JSON을 묶음으로. 모양이 이상한 테이블은 비워요. */
export function parseStoredRecords(raw: unknown): MililogRecords {
  if (!raw || typeof raw !== "object") return EMPTY_RECORDS;
  const r = raw as Record<string, unknown>;
  const list = <T>(v: unknown): T[] =>
    Array.isArray(v) ? (v.filter((x) => x && typeof x === "object" && typeof (x as { id?: unknown }).id === "string") as T[]) : [];
  return {
    calendarEvents: list(r.calendarEvents),
    leaves: list(r.leaves),
    meritPoints: list(r.meritPoints),
    duties: list(r.duties),
    promotionExams: list(r.promotionExams),
  };
}

function read(): MililogRecords {
  const s = storage();
  if (!s) return memory;
  try {
    const raw = s.getItem(RECORDS_STORAGE_KEY);
    return raw ? parseStoredRecords(JSON.parse(raw)) : EMPTY_RECORDS;
  } catch {
    return memory;
  }
}

function emit() {
  for (const l of listeners) l();
}

function onStorage(e: StorageEvent) {
  if (e.key !== RECORDS_STORAGE_KEY) return;
  cache = read();
  emit();
}

export const recordsStore = {
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    if (listeners.size === 1 && typeof window !== "undefined") window.addEventListener("storage", onStorage);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0 && typeof window !== "undefined") window.removeEventListener("storage", onStorage);
    };
  },

  getSnapshot(): MililogRecords {
    if (cache === undefined) cache = read();
    return cache;
  },

  getServerSnapshot(): MililogRecords | undefined {
    return undefined;
  },

  set(records: MililogRecords): void {
    memory = records;
    cache = records;
    persist(RECORDS_STORAGE_KEY, records);
    emit();
  },

  apply(changes: RecordChanges): MililogRecords {
    const next = applyChanges(recordsStore.getSnapshot(), changes);
    recordsStore.set(next);
    return next;
  },
};
