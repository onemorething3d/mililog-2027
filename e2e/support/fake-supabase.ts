import type { BrowserContext, Route } from "@playwright/test";

/**
 * 테스트용 가짜 Supabase (Auth + PostgREST 일부). E2E 빌드가 이 주소로 굽혀 있고,
 * `context.route`로 요청을 받아 메모리에 행을 두고, 들어온 쓰기 순서를 `mutations`에 남겨요.
 */
export const FAKE_SUPABASE_URL = "https://mililog-e2e.supabase.co";
export const FAKE_SUPABASE_ANON_KEY = "e2e-anon-key";
/** supabase-js 기본 저장 키: `sb-<프로젝트 ref>-auth-token` */
export const AUTH_STORAGE_KEY = "sb-mililog-e2e-auth-token";
export const USER_ID = "00000000-0000-4000-8000-0000000000e2";

const TABLES = ["service_profiles", "calendar_events", "leaves", "merit_points", "duties", "promotion_exams"] as const;
type Table = (typeof TABLES)[number];
type Row = Record<string, unknown> & { id?: string };

export interface Mutation {
  method: "UPSERT" | "DELETE";
  table: string;
  ids: string[];
}

const USER = {
  id: USER_ID,
  aud: "authenticated",
  role: "authenticated",
  email: "e2e@example.com",
  app_metadata: { provider: "email" },
  user_metadata: { name: "테스트" },
  created_at: "2026-01-01T00:00:00Z",
};

function b64url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function accessToken(expiresAt: number): string {
  return `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url({ sub: USER_ID, role: "authenticated", aud: "authenticated", exp: expiresAt })}.sig`;
}

/** `expiresInSec`가 음수면 이미 만료된 세션이에요. */
export function makeSession(expiresInSec = 3600) {
  const expiresAt = Math.floor(Date.now() / 1000) + expiresInSec;
  return {
    access_token: accessToken(expiresAt),
    refresh_token: `refresh-${Date.now()}`,
    token_type: "bearer",
    expires_in: Math.max(expiresInSec, 0),
    expires_at: expiresAt,
    user: USER,
  };
}

export function profileRow(): Row {
  return {
    user_id: USER_ID,
    enlistment_date: "2026-03-02",
    service_months: 18,
    rank_months: { private: 2, private_first_class: 6, corporal: 6 },
    early_promotion: {},
    custom_promotion_dates: {},
    annual_leave_days: 24,
    recruit_consolation_days: 0,
    week_starts_on: 0,
    updated_at: "2026-03-01T00:00:00.000Z",
  };
}

export function meritRow(id: string, points: number, reason: string, updatedAt = "2026-11-01T00:00:00.000Z"): Row {
  return {
    id,
    user_id: USER_ID,
    kind: points >= 0 ? "earn" : "deduct",
    points,
    occurred_on: "2026-11-01",
    board_month: "2026-11",
    board_round: 1,
    expires_on: "2027-05-01",
    reason,
    converted_leave_days: null,
    memo: null,
    planned: false,
    created_at: updatedAt,
    updated_at: updatedAt,
  };
}

export class FakeSupabase {
  rows: Record<Table, Row[]> = Object.fromEntries(TABLES.map((t) => [t, [] as Row[]])) as unknown as Record<Table, Row[]>;
  mutations: Mutation[] = [];
  /** 오프라인에서도 앱이 가짜 서버에 닿으면 안 돼요: 받은 모든 요청 (메서드 + 경로) */
  requests: string[] = [];
  /** true면 토큰 갱신 요청을 네트워크 오류로 끊어요(재시도할 수 있는 실패). */
  refreshFails = false;
  refreshCalls = 0;

  constructor() {
    this.rows.service_profiles.push(profileRow());
  }

  async install(context: BrowserContext): Promise<void> {
    await context.route(`${FAKE_SUPABASE_URL}/**`, (route) => this.handle(route));
  }

  table(name: Table): Row[] {
    return this.rows[name];
  }

  private async handle(route: Route): Promise<void> {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    this.requests.push(`${method} ${url.pathname}`);
    const headers = {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
      "access-control-expose-headers": "content-range",
    };
    const json = (status: number, body: unknown) =>
      route.fulfill({ status, headers: { ...headers, "content-type": "application/json" }, body: body === undefined ? "" : JSON.stringify(body) });

    if (method === "OPTIONS") return route.fulfill({ status: 204, headers });

    if (url.pathname === "/auth/v1/token") {
      this.refreshCalls++;
      if (this.refreshFails) return route.abort("internetdisconnected");
      return json(200, makeSession());
    }
    if (url.pathname === "/auth/v1/user") return json(200, USER);
    if (url.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, headers });

    const match = /^\/rest\/v1\/([a-z_]+)$/.exec(url.pathname);
    const table = match?.[1] as Table | undefined;
    if (!table || !TABLES.includes(table)) return json(404, { message: `unknown ${url.pathname}` });
    const rows = this.rows[table];

    if (method === "GET") {
      const offset = Number(url.searchParams.get("offset") ?? 0);
      const limit = Number(url.searchParams.get("limit") ?? 1000);
      const own = rows.filter((r) => r.user_id === USER_ID).sort((a, b) => String(a.id).localeCompare(String(b.id)));
      return json(200, own.slice(offset, offset + limit));
    }
    if (method === "POST") {
      const body = req.postDataJSON() as Row | Row[];
      const list = Array.isArray(body) ? body : [body];
      for (const row of list) {
        const key = table === "service_profiles" ? "user_id" : "id";
        const i = rows.findIndex((r) => r[key] === row[key]);
        const stored = { ...row, updated_at: row.updated_at ?? new Date().toISOString() };
        if (i >= 0) rows[i] = { ...rows[i], ...stored };
        else rows.push(stored);
      }
      this.mutations.push({ method: "UPSERT", table, ids: list.map((r) => String(r.id ?? r.user_id)) });
      return json(201, undefined);
    }
    if (method === "DELETE") {
      const ids = /^in\.\((.*)\)$/.exec(url.searchParams.get("id") ?? "")?.[1]?.split(",").map((s) => s.replace(/^"|"$/g, "")) ?? [];
      this.rows[table] = rows.filter((r) => !ids.includes(String(r.id)));
      this.mutations.push({ method: "DELETE", table, ids });
      return route.fulfill({ status: 204, headers });
    }
    return json(405, { message: "method not allowed" });
  }
}
