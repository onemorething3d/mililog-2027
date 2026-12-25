import { expect, test, type Page } from "@playwright/test";
import {
  PRECACHED,
  appNav,
  bootOnline,
  cachedPaths,
  loginForm,
  pendingCount,
  setStoredSessionExpiry,
  storedMeritReasons,
  syncMeta,
  waitForSynced,
} from "./support/app";
import { AUTH_STORAGE_KEY, FakeSupabase, USER_ID, meritRow } from "./support/fake-supabase";

const OFFLINE_BANNER = /오프라인 · 이 기기에 저장해요/;
const OFFLINE_PENDING_BANNER = /오프라인 · 이 기기에 저장했어요/;

function nav(page: Page, name: string) {
  return page.getByRole("navigation").first().getByRole("link", { name, exact: true });
}

function merits(page: Page) {
  return page.getByRole("list", { name: "상벌점 내역" });
}

test.describe("온라인 첫 방문", () => {
  test("서비스 워커를 등록하고 화면·파일·매니페스트·아이콘을 미리 받아 두고 세션을 저장해요", async ({ page, context }) => {
    const fake = await bootOnline(page, context);

    const scope = await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.scriptURL);
    expect(new URL(scope!).pathname).toBe("/sw.js");

    const paths = await cachedPaths(page);
    expect(paths).toEqual(expect.arrayContaining(PRECACHED));
    // 첫 방문은 워커가 제어하기 전이라 화면 HTML에서 찾은 JS·CSS도 미리 받아야 해요.
    expect(paths.filter((p) => p.startsWith("/_next/static/") && p.endsWith(".js")).length).toBeGreaterThan(3);
    expect(paths.some((p) => p.startsWith("/_next/static/") && p.endsWith(".css"))).toBe(true);

    const session = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null"), AUTH_STORAGE_KEY);
    expect(session?.user?.id).toBe(USER_ID);
    expect(session?.refresh_token).toBeTruthy();
    expect((await syncMeta(page))?.userId).toBe(USER_ID);
    expect(fake.requests.some((r) => r.startsWith("GET /rest/v1/service_profiles"))).toBe(true);
  });
});

test.describe("오프라인 시작·이동", () => {
  test("오프라인 새로고침·새 탭·화면 이동이 캐시로 열려요", async ({ page, context }) => {
    await bootOnline(page, context);
    await context.setOffline(true);

    await page.reload();
    await expect(appNav(page)).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: OFFLINE_BANNER })).toBeVisible();

    for (const [name, path] of [["출타", "/leave"], ["상벌점", "/merit"], ["근무", "/duty"], ["진급평가", "/exams"], ["캘린더", "/calendar"], ["홈", "/"]] as const) {
      await nav(page, name).click();
      await expect(page).toHaveURL(path);
      await expect(appNav(page)).toBeVisible();
    }

    // 주소창으로 직접 들어가기(브라우저 이동)와 콜드 스타트(새 탭)
    await page.goto("/settings");
    await expect(appNav(page)).toBeVisible();
    const cold = await context.newPage();
    await cold.goto("/merit");
    await expect(appNav(cold)).toBeVisible();
    await expect(loginForm(cold)).toHaveCount(0);
  });

  test("1시간 넘게 지난 토큰도 오프라인에서 로그인 화면으로 튕기지 않아요", async ({ page, context }) => {
    await bootOnline(page, context);
    await setStoredSessionExpiry(page, -2 * 3600);
    await context.setOffline(true);

    await page.reload();
    await expect(appNav(page)).toBeVisible();
    await expect(loginForm(page)).toHaveCount(0);
    await nav(page, "출타").click();
    await expect(page).toHaveURL("/leave");
    // 토큰 갱신 재시도(최대 30초)가 끝난 뒤에도 그대로예요.
    await page.waitForTimeout(32_000);
    await expect(appNav(page)).toBeVisible();
    await expect(loginForm(page)).toHaveCount(0);
    expect(await page.evaluate((key) => localStorage.getItem(key), AUTH_STORAGE_KEY)).not.toBeNull();

    // 다시 연결되면 토큰을 갱신하고 저절로 동기화해요.
    const before = (await syncMeta(page))?.lastSyncedAt;
    await context.setOffline(false);
    await expect.poll(async () => (await syncMeta(page))?.lastSyncedAt, { timeout: 30_000 }).not.toBe(before);
    const session = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null"), AUTH_STORAGE_KEY);
    expect(session.expires_at * 1000).toBeGreaterThan(Date.now());
  });

  test("온라인인데 토큰 갱신이 네트워크 오류로 실패해도 앱을 열고, 갱신이 되면 동기화해요", async ({ page, context }) => {
    const fake = await bootOnline(page, context);
    await setStoredSessionExpiry(page, -2 * 3600);
    fake.refreshFails = true;

    await page.reload();
    await expect(appNav(page)).toBeVisible();
    await expect.poll(() => fake.refreshCalls).toBeGreaterThan(0);
    // supabase-js가 갱신을 몇 번 다시 시도한 뒤(약 30초) 로그아웃이 아니라 "동기화 지연"으로 보여 줘요.
    const delayed = page.getByRole("status").filter({ hasText: "동기화 지연" });
    await expect(delayed).toBeVisible({ timeout: 45_000 });
    await expect(loginForm(page)).toHaveCount(0);
    await expect(appNav(page)).toBeVisible();

    fake.refreshFails = false;
    const before = (await syncMeta(page))?.lastSyncedAt;
    await delayed.getByRole("button", { name: "지금 동기화" }).click();
    await expect.poll(async () => (await syncMeta(page))?.lastSyncedAt, { timeout: 30_000 }).not.toBe(before);
    await expect(delayed).toHaveCount(0);
    await expect(loginForm(page)).toHaveCount(0);
  });
});

test.describe("오프라인 편집과 자동 동기화", () => {
  test("오프라인에서 추가·수정·삭제한 기록이 새로고침 뒤에도 남고, 다시 연결되면 순서대로 올라가요", async ({ page, context }) => {
    const fake = new FakeSupabase();
    fake.table("merit_points").push(
      meritRow("10000000-0000-4000-8000-000000000001", 3, "분대 우수"),
      meritRow("10000000-0000-4000-8000-000000000002", 2, "지울 상점"),
    );
    await bootOnline(page, context, fake);
    await nav(page, "상벌점").click();
    await expect(merits(page).getByText("분대 우수")).toBeVisible();
    const mutationsBefore = fake.mutations.length;

    await context.setOffline(true);
    const requestsWhileOffline = fake.requests.length;

    // 추가
    await page.getByRole("button", { name: "기록", exact: true }).click();
    await page.getByPlaceholder("예: 5").fill("4");
    await page.getByPlaceholder("예: 분대 우수").fill("오프라인 추가");
    await page.getByRole("dialog").getByRole("button", { name: /저장|기록/ }).last().click();
    await expect(merits(page).getByText("오프라인 추가")).toBeVisible();

    // 수정
    await page.getByRole("button", { name: "분대 우수 수정" }).click();
    await page.getByPlaceholder("예: 5").fill("7");
    await page.getByRole("dialog").getByRole("button", { name: /저장|수정/ }).last().click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // 삭제
    await page.getByRole("button", { name: "지울 상점 삭제" }).click();
    await page.getByRole("alertdialog").getByRole("button").last().click();
    await expect(merits(page).getByText("지울 상점")).toHaveCount(0);

    await expect(page.getByRole("status").filter({ hasText: OFFLINE_PENDING_BANNER })).toBeVisible();
    expect(pendingCount(await syncMeta(page))).toBe(3);

    // 오프라인 새로고침 뒤에도 이 기기에 남아 있어요.
    await page.reload();
    await expect(merits(page).getByText("오프라인 추가")).toBeVisible();
    await expect(merits(page).getByText("지울 상점")).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: OFFLINE_PENDING_BANNER })).toBeVisible();
    expect(await storedMeritReasons(page)).toEqual({ "분대 우수": 7, "오프라인 추가": 4 });
    const meta = await syncMeta(page);
    expect(meta?.pendingUpserts.meritPoints).toHaveLength(2);
    expect(meta?.pendingRemovals.meritPoints).toEqual(["10000000-0000-4000-8000-000000000002"]);
    // 오프라인 동안 서버로 나간 요청이 없어요.
    expect(fake.requests.length).toBe(requestsWhileOffline);
    expect(fake.mutations.length).toBe(mutationsBefore);

    // 다시 연결되면 자동으로 동기화해요(버튼을 누르지 않아요).
    await context.setOffline(false);
    await waitForSynced(page);
    await expect(page.getByRole("status")).toHaveCount(0);

    const pushed = fake.mutations.slice(mutationsBefore);
    expect(pushed).toEqual([
      { method: "DELETE", table: "merit_points", ids: ["10000000-0000-4000-8000-000000000002"] },
      { method: "UPSERT", table: "merit_points", ids: expect.arrayContaining(["10000000-0000-4000-8000-000000000001"]) },
    ]);
    expect(pushed[1].ids).toHaveLength(2);
    const server = Object.fromEntries(fake.table("merit_points").map((r) => [r.reason as string, r.points]));
    expect(server).toEqual({ "분대 우수": 7, "오프라인 추가": 4 });
    expect(fake.table("merit_points").every((r) => r.user_id === USER_ID)).toBe(true);

    // 동기화 뒤 새로고침해도 그대로예요.
    await page.reload();
    await expect(merits(page).getByText("오프라인 추가")).toBeVisible();
    expect(await storedMeritReasons(page)).toEqual({ "분대 우수": 7, "오프라인 추가": 4 });
  });

  test("오프라인에서 저장하고 앱을 닫았다가 온라인에서 다시 열면 시작할 때 올라가요", async ({ page, context }) => {
    const fake = await bootOnline(page, context);
    await nav(page, "상벌점").click();
    await context.setOffline(true);
    await page.getByRole("button", { name: "기록", exact: true }).click();
    await page.getByPlaceholder("예: 5").fill("5");
    await page.getByPlaceholder("예: 분대 우수").fill("닫기 전 추가");
    await page.getByRole("dialog").getByRole("button", { name: /저장|기록/ }).last().click();
    await expect(page.getByRole("status").filter({ hasText: OFFLINE_PENDING_BANNER })).toBeVisible();
    await page.close();

    await context.setOffline(false);
    const reopened = await context.newPage();
    await reopened.goto("/merit");
    await expect(merits(reopened).getByText("닫기 전 추가")).toBeVisible();
    await waitForSynced(reopened);
    expect(fake.table("merit_points").map((r) => r.reason)).toEqual(["닫기 전 추가"]);
  });
});
