import { defineConfig, devices } from "@playwright/test";
import { FAKE_SUPABASE_ANON_KEY, FAKE_SUPABASE_URL } from "./e2e/support/fake-supabase";

/**
 * 실제 브라우저 E2E (오프라인·서비스 워커·자동 동기화).
 * 프로덕션 빌드(`next build` → `next start`)를 `.next-e2e`에 따로 만들고, Supabase는 가짜 주소로 빌드해
 * 테스트가 `context.route`로 받아요(실제 서버에 아무것도 보내지 않아요).
 * `E2E_SKIP_BUILD=1`이면 이미 있는 `.next-e2e` 빌드로 서버만 띄워요.
 */
const PORT = Number(process.env.E2E_PORT ?? 3107);
const BASE_URL = `http://localhost:${PORT}`;
const env = {
  NEXT_DIST_DIR: ".next-e2e",
  NEXT_PUBLIC_SUPABASE_URL: FAKE_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: FAKE_SUPABASE_ANON_KEY,
  NEXT_PUBLIC_BUILD_ID: "e2e",
  NEXT_TELEMETRY_DISABLED: "1",
};
const start = `npx next start -p ${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    baseURL: BASE_URL,
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    serviceWorkers: "allow",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium" }],
  webServer: {
    command: process.env.E2E_SKIP_BUILD ? start : `npx next build && ${start}`,
    url: `${BASE_URL}/manifest.webmanifest`,
    env,
    timeout: 300_000,
    reuseExistingServer: false,
    stdout: "ignore",
    stderr: "pipe",
  },
});
