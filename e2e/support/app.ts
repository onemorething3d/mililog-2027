import { expect, type BrowserContext, type Page } from "@playwright/test";
import { AUTH_STORAGE_KEY, FakeSupabase, makeSession } from "./fake-supabase";

export const SYNC_META_KEY = "mililog:sync-meta:v1";
export const RECORDS_KEY = "mililog:records:v1";

/** 서비스 워커가 미리 받아 두는 화면·파일 (`public/sw.js`의 PRECACHE와 같아요) */
export const PRECACHED = ["/", "/calendar", "/calendar/import", "/leave", "/merit", "/duty", "/exams", "/settings", "/manifest.webmanifest", "/icon.svg", "/apple-icon.png", "/icons/icon-192.png"];

/** 앱 화면(로그인 뒤)이 떠 있는지: 왼쪽 메뉴의 "상벌점" 링크 */
export function appNav(page: Page) {
  return page.getByRole("navigation").first().getByRole("link", { name: "상벌점" });
}

export function loginForm(page: Page) {
  return page.getByRole("region", { name: "로그인" });
}

/**
 * 온라인 첫 방문: 가짜 Supabase를 붙이고, 세션을 저장소에 넣고(로그인한 것과 같아요),
 * 첫 동기화와 서비스 워커 설치(프리캐시)가 끝날 때까지 기다려요.
 */
export async function bootOnline(page: Page, context: BrowserContext, fake: FakeSupabase = new FakeSupabase()) {
  await fake.install(context);
  await page.goto("/");
  await expect(loginForm(page)).toBeVisible();
  await page.evaluate(([key, session]) => localStorage.setItem(key as string, JSON.stringify(session)), [AUTH_STORAGE_KEY, makeSession()] as const);
  await page.reload();
  await expect(appNav(page)).toBeVisible();
  await waitForSynced(page);
  await waitForServiceWorker(page);
  return fake;
}

/** 서비스 워커가 활성화돼 이 페이지를 제어하고, 프리캐시가 다 찼을 때까지 */
export async function waitForServiceWorker(page: Page) {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 20_000 }).toBe(true);
  await expect.poll(() => cachedPaths(page), { timeout: 20_000 }).toEqual(expect.arrayContaining(PRECACHED));
}

export async function cachedPaths(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const out: string[] = [];
    for (const name of await caches.keys()) {
      for (const req of await (await caches.open(name)).keys()) out.push(new URL(req.url).pathname);
    }
    return out;
  });
}

export interface StoredSyncMeta {
  userId: string | null;
  lastSyncedAt: string | null;
  pendingUpserts: Record<string, string[]>;
  pendingRemovals: Record<string, string[]>;
  profilePending: boolean;
}

export async function syncMeta(page: Page): Promise<StoredSyncMeta | null> {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  }, SYNC_META_KEY);
}

export function pendingCount(meta: StoredSyncMeta | null): number {
  if (!meta) return 0;
  return [...Object.values(meta.pendingUpserts), ...Object.values(meta.pendingRemovals)].reduce((n, ids) => n + ids.length, 0) + (meta.profilePending ? 1 : 0);
}

/** 마지막 동기화가 끝나 대기 작업이 없을 때까지 */
export async function waitForSynced(page: Page) {
  await expect
    .poll(async () => {
      const meta = await syncMeta(page);
      return Boolean(meta?.lastSyncedAt) && pendingCount(meta) === 0;
    }, { timeout: 30_000 })
    .toBe(true);
}

export async function storedMeritReasons(page: Page): Promise<Record<string, number>> {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    const records = raw ? (JSON.parse(raw) as { meritPoints: { reason: string | null; points: number }[] }) : { meritPoints: [] };
    return Object.fromEntries(records.meritPoints.map((p) => [p.reason ?? "", p.points]));
  }, RECORDS_KEY);
}

/** 저장된 세션의 만료 시각을 바꿔요(초 단위, 음수면 이미 지남). */
export async function setStoredSessionExpiry(page: Page, secondsFromNow: number) {
  await page.evaluate(([key, delta]) => {
    const s = JSON.parse(localStorage.getItem(key as string) ?? "null");
    if (!s) throw new Error("no stored session");
    s.expires_at = Math.floor(Date.now() / 1000) + (delta as number);
    s.expires_in = 0;
    localStorage.setItem(key as string, JSON.stringify(s));
  }, [AUTH_STORAGE_KEY, secondsFromNow] as const);
}
