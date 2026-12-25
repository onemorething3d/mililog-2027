"use client";

import { useEffect, useState } from "react";
import { ChevronRight, Rss } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/common/ui";
import { feedUrl, webcalUrl } from "@/lib/calendar/feed";
import { buildIcs, collectFeedEvents } from "@/lib/calendar/ics-build";
import { recordsStore } from "@/lib/storage/records-store";
import { FeedTokenError, getFeedToken, reissueFeedToken, type FeedTokenInfo } from "@/lib/storage/feed-token";
import { settingsStore } from "@/lib/storage/settings-store";
import { confirmDialog } from "@/components/common/confirm";

/** 설정 화면: .ics 구독 URL 복사·재발급, 파일로 내려받기 */
export function CalendarFeedCard() {
  const [info, setInfo] = useState<FeedTokenInfo | null>(null);
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getFeedToken().then(
      (i) => {
        if (!alive) return;
        setInfo(i);
        setOrigin(window.location.origin);
      },
      (e: unknown) => {
        if (alive) setError(errorText(e));
      },
    );
    return () => {
      alive = false;
    };
  }, []);

  const url = info ? feedUrl(origin, info.token) : "";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // 클립보드 권한이 없으면 입력칸을 선택해 직접 복사하게 해요.
      const input = document.getElementById("calendar-feed-url") as HTMLInputElement | null;
      input?.select();
      return;
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const reissue = async () => {
    if (!(await confirmDialog("구독 주소를 새로 만들까요?\n예전 주소로 구독한 캘린더는 더 이상 갱신되지 않아요."))) return;
    setBusy(true);
    setError(null);
    try {
      setInfo(await reissueFeedToken());
      setOrigin(window.location.origin);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
      setCopied(false);
    }
  };

  const download = () => {
    const ics = buildIcs(collectFeedEvents({ settings: settingsStore.getSnapshot(), records: recordsStore.getSnapshot() }));
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "mililog.ics";
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <Card>
      <div id="calendar-feed" className="scroll-mt-20" />
      <CardTitle
        icon={<Rss />}
        help="진급일·전역일과 출타·근무·시험·개인 일정을 TimeTree나 구글 캘린더에서 구독할 수 있어요. 주소는 비밀번호처럼 다뤄 주세요."
      >
        캘린더 구독 (.ics)
      </CardTitle>
      <label className="block">
        <span className="sr-only">구독 주소</span>
        <input
          id="calendar-feed-url"
          readOnly
          value={url}
          placeholder={error ? "구독 주소 없음" : "불러오는 중…"}
          onFocus={(e) => e.currentTarget.select()}
          className="h-11 w-full rounded-md border border-input bg-transparent px-3.5 font-mono text-[12px] text-muted-foreground focus:outline-none focus:ring-4 focus:ring-ring/40"
        />
      </label>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button type="button" onClick={copy} disabled={!info} className={buttonVariants()}>
          {copied ? "복사했어요" : "주소 복사"}
        </button>
        <a
          href={url ? webcalUrl(url) : undefined}
          aria-disabled={!info}
          tabIndex={info ? undefined : -1}
          className={buttonVariants({ variant: "outline", className: info ? undefined : "pointer-events-none opacity-50" })}
        >
          캘린더 앱에서 열기
        </a>
        <button type="button" onClick={download} className={buttonVariants({ variant: "outline" })}>
          .ics 파일 받기
        </button>
        <button type="button" onClick={reissue} disabled={!info || busy} className={buttonVariants({ variant: "destructive" })}>
          {busy ? "만드는 중…" : "주소 재발급"}
        </button>
      </div>
      <p role="status" className="sr-only">
        {copied ? "구독 주소를 복사했어요" : ""}
      </p>
      {error && (
        <p role="alert" className="mt-2 text-[13px] leading-relaxed text-destructive">
          {error}
        </p>
      )}
      {info?.mode === "local" && (
        <p className="mt-3 text-[12px] leading-relaxed text-faint">
          로컬 모드 · 밖에서 구독하려면 Supabase 연결이 필요해요
        </p>
      )}
      <details className="group mt-4 border-y border-border py-3 text-[13px] leading-relaxed text-muted-foreground">
        <summary className="flex cursor-pointer items-center gap-1.5 font-semibold text-foreground"><ChevronRight size={15} aria-hidden="true" className="transition-transform group-open:rotate-90" />TimeTree·구글 캘린더에 넣는 법</summary>
        <ul className="mt-2 list-disc space-y-1 pl-4">
          <li>TimeTree: 캘린더 추가 → 다른 캘린더 구독(URL) → 주소 붙여넣기</li>
          <li>구글 캘린더(PC): 다른 캘린더 + → URL로 추가 → 주소 붙여넣기</li>
          <li>아이폰: “캘린더 앱에서 열기”를 누르면 구독 창이 떠요</li>
          <li>구독 캘린더는 앱마다 몇 시간 간격으로 갱신돼요.</li>
        </ul>
      </details>
    </Card>
  );
}

function errorText(e: unknown): string {
  return e instanceof FeedTokenError ? e.message : "구독 주소를 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.";
}
