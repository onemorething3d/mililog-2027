/**
 * 로컬 ↔ 서버 병합 규칙 (순수 함수, 테스트 대상).
 *
 * 기록(출타·상점·근무·시험·일정)
 * - 양쪽에 다 있으면 `updatedAt`이 늦은 쪽. 로컬이 늦으면 서버에 올려요.
 * - 서버에만 있으면 다른 기기에서 만든 것 → 받아요.
 * - 로컬에만 있으면
 *   - 이 기기가 이 계정과 한 번도 맞춘 적 없거나(처음 로그인) 마지막 동기화 뒤에 바뀐 것 → 새로 만든 것 → 올려요.
 *   - 그 전 것 → 다른 기기에서 지운 것 → 이 기기에서도 지워요.
 * - `pendingRemovals`(오프라인 중 지운 것)는 양쪽에서 지워요.
 *
 * 복무 프로필(설정 + 기본 연가 일수): 서버 행 `updated_at`과 이 기기의 `profileUpdatedAt` 중 늦은 쪽.
 *
 * 다른 계정(`foreign`): 이 기기 데이터가 다른 계정 것이면 섞지 않고 서버 것으로 바꿔요.
 * `prefer-local`(백업 복원 직후): 로컬이 정답 → 서버를 로컬과 똑같이 만들어요.
 */
import { EMPTY_RECORDS, type MililogRecords, type RecordTable } from "@/lib/calendar/records";
import type { UUID } from "@/lib/domain/types";
import type { ServiceSettings } from "@/lib/military";
import { DEFAULT_PREFS, type MililogPrefs } from "./prefs-store";
import { emptyRemovals } from "./sync-meta";

export type SyncMode = "merge" | "prefer-local";

export interface MergeContext {
  /** 지금 로그인한 계정 */
  userId: string;
  /** 이 기기 데이터가 마지막으로 맞춰진 계정 (없으면 null) */
  lastUserId: string | null;
  lastSyncedAt: string | null;
  mode: SyncMode;
  pendingUpserts?: Record<RecordTable, UUID[]>;
  profilePending?: boolean;
}

/** 이 기기 데이터가 다른 계정 것인지 */
export function isForeign(ctx: Pick<MergeContext, "userId" | "lastUserId">): boolean {
  return ctx.lastUserId !== null && ctx.lastUserId !== ctx.userId;
}

/** ISO 시각 → ms. 없거나 이상하면 -Infinity */
export function timeOf(iso: string | null | undefined): number {
  if (!iso) return Number.NEGATIVE_INFINITY;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? Number.NEGATIVE_INFINITY : t;
}

// 프로필 ------------------------------------------------------------------------

export interface LocalProfile {
  settings: ServiceSettings | null;
  prefs: MililogPrefs;
  updatedAt: string | null;
}

export interface RemoteProfile {
  settings: ServiceSettings | null;
  /** 컬럼이 없으면(마이그레이션 전) null */
  prefs: MililogPrefs | null;
  updatedAt: string | null;
}

export interface ProfileMerge {
  settings: ServiceSettings | null;
  prefs: MililogPrefs;
  /** 로컬 값을 서버에 올려야 하면 true */
  push: boolean;
}

export function mergeProfile(local: LocalProfile, remote: RemoteProfile | null, ctx: MergeContext): ProfileMerge {
  const keepLocal: ProfileMerge = { settings: local.settings, prefs: local.prefs, push: local.settings !== null };
  const takeRemote = (r: RemoteProfile): ProfileMerge => ({ settings: r.settings, prefs: r.prefs ?? local.prefs, push: false });

  if (isForeign(ctx) && ctx.mode !== "prefer-local") {
    return { settings: remote?.settings ?? null, prefs: remote?.prefs ?? DEFAULT_PREFS, push: false };
  }
  if (ctx.profilePending && local.settings) return keepLocal;
  // 서버에 쓸 만한 프로필이 없으면 로컬 것을 올려요.
  if (!remote || !remote.settings) return keepLocal;
  if (ctx.mode === "prefer-local") return local.settings ? keepLocal : takeRemote(remote);
  if (isForeign(ctx) || !local.settings) return takeRemote(remote);
  return timeOf(local.updatedAt) > timeOf(remote.updatedAt) ? keepLocal : takeRemote(remote);
}

// 기록 --------------------------------------------------------------------------

export interface RecordsMerge {
  /** 이 기기에 둘 기록 */
  records: MililogRecords;
  /** 서버에 upsert할 기록 (user_id는 지금 계정으로 바꿔 둠) */
  upload: MililogRecords;
  /** 서버에서 지울 id */
  removeRemote: Record<RecordTable, UUID[]>;
}

const TABLES = Object.keys(EMPTY_RECORDS) as RecordTable[];

interface AnyRecord {
  id: UUID;
  userId?: string;
  updatedAt?: string;
}

export function mergeRecords(
  local: MililogRecords,
  remote: MililogRecords,
  ctx: MergeContext,
  pendingRemovals: Record<RecordTable, UUID[]> = emptyRemovals(),
): RecordsMerge {
  const records = {} as Record<RecordTable, AnyRecord[]>;
  const upload = {} as Record<RecordTable, AnyRecord[]>;
  const removeRemote = emptyRemovals();
  const own = (r: AnyRecord): AnyRecord => (r.userId === ctx.userId ? r : { ...r, userId: ctx.userId });

  const foreign = isForeign(ctx);
  const linked = ctx.lastUserId === ctx.userId;
  const since = linked ? timeOf(ctx.lastSyncedAt) : Number.NEGATIVE_INFINITY;

  for (const table of TABLES) {
    const localRows = local[table] as AnyRecord[];
    const remoteRows = remote[table] as AnyRecord[];

    if (ctx.mode === "prefer-local") {
      const keep = localRows.map(own);
      const ids = new Set(keep.map((r) => r.id));
      records[table] = keep;
      upload[table] = keep;
      removeRemote[table] = remoteRows.filter((r) => !ids.has(r.id)).map((r) => r.id);
      continue;
    }
    if (foreign) {
      records[table] = remoteRows;
      upload[table] = [];
      continue;
    }

    const dirty = new Set(ctx.pendingUpserts?.[table]);
    const pending = new Set(pendingRemovals[table]);
    const remoteById = new Map(remoteRows.map((r) => [r.id, r]));
    const out: AnyRecord[] = [];
    const up: AnyRecord[] = [];
    const seen = new Set<UUID>();

    for (const l of localRows) {
      if (pending.has(l.id)) continue;
      seen.add(l.id);
      const r = remoteById.get(l.id);
      if (dirty.has(l.id)) {
        out.push(own(l));
        up.push(own(l));
      } else if (r) {
        if (timeOf(l.updatedAt) > timeOf(r.updatedAt)) {
          out.push(own(l));
          up.push(own(l));
        } else {
          out.push(r);
        }
      } else if (!linked || timeOf(l.updatedAt) > since) {
        out.push(own(l));
        up.push(own(l));
      }
      // 그 밖: 다른 기기에서 지운 기록 → 버려요.
    }
    for (const r of remoteRows) {
      if (seen.has(r.id)) continue;
      if (pending.has(r.id)) {
        removeRemote[table].push(r.id);
        continue;
      }
      out.push(r);
    }
    records[table] = out;
    upload[table] = up;
  }

  return {
    records: records as unknown as MililogRecords,
    upload: upload as unknown as MililogRecords,
    removeRemote,
  };
}
