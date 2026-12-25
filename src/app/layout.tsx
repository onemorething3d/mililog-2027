import type { Metadata, Viewport } from "next";
import { AppShell } from "@/components/app-shell/AppShell";
import { IntroSplash } from "@/components/app-shell/IntroSplash";
import { INTRO_BOOT_SCRIPT } from "@/components/app-shell/intro-boot";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "밀리로그", template: "%s · 밀리로그" },
  description: "전역일·진급일·출타·상점·근무를 한곳에서 관리하는 병사용 복무 기록장",
  applicationName: "밀리로그",
  appleWebApp: { capable: true, title: "밀리로그", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#faf9f7" },
    { media: "(prefers-color-scheme: dark)", color: "#0d0e12" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // data-intro는 아래 head 스크립트가 그리기 전에 붙여요(세션 1회 인트로). 서버 HTML과 달라지므로 경고를 꺼요.
    <html lang="ko" className="h-full antialiased" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: INTRO_BOOT_SCRIPT }} />
      </head>
      <body className="min-h-full">
        <IntroSplash />
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
