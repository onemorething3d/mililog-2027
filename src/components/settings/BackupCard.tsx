"use client";

import { useRef, useState } from "react";
import { DatabaseBackup } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardTitle, formatKoreanDate } from "@/components/common/ui";
import { btnPrimary, btnSecondary } from "@/components/tracker/shared";
import { backupFileName, countRecords, parseBackup, type MililogBackup } from "@/lib/storage/backup";
import { exportBackupJson, restoreBackup } from "@/lib/storage/backup-actions";
import { formatSyncTime } from "./AccountCard";

const TABLE_LABELS = {
  calendarEvents: "일정",
  leaves: "출타",
  meritPoints: "상점",
  duties: "근무",
  promotionExams: "진급시험",
} as const;

/** 설정 화면: 이 기기 데이터 전체를 JSON으로 내보내고 가져와요 (클라우드와 상관없이). */
export function BackupCard() {
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<MililogBackup | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const download = () => {
    const blob = new Blob([exportBackupJson()], { type: "application/json;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = backupFileName();
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setNotice({ tone: "ok", text: "백업 파일을 저장했어요." });
  };

  const pick = async (file: File | undefined) => {
    if (!file) return;
    const result = parseBackup(await file.text());
    if (fileRef.current) fileRef.current.value = "";
    if (!result.ok) {
      setPending(null);
      setNotice({ tone: "error", text: result.error });
      return;
    }
    setPending(result.backup);
    setNotice(null);
  };

  const restore = async () => {
    if (!pending) return;
    setBusy(true);
    const state = await restoreBackup(pending);
    setBusy(false);
    setPending(null);
    setNotice(
      state === "error"
        ? { tone: "error", text: "이 기기에는 복원했지만 서버에 올리지 못했어요. 다음 동기화 때 다시 올려요." }
        : { tone: "ok", text: state === "synced" ? "복원하고 서버에도 맞췄어요." : state === "pending" ? "이 기기에 복원했어요. 서버에는 뒤에서 이어서 올려요." : "이 기기에 복원했어요." },
    );
  };

  const counts = pending ? countRecords(pending.records) : null;

  return (
    <Card>
      <CardTitle
        icon={<DatabaseBackup />}
        help="복무 설정, 기본 연가 일수, 일정·출타·상점·근무·시험 기록을 파일 하나로 저장해요. 로그인과 상관없이 언제든 쓸 수 있어요."
      >
        백업 · 복원 (JSON)
      </CardTitle>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={download} className={btnPrimary}>
          백업 파일 받기
        </button>
        <button type="button" onClick={() => fileRef.current?.click()} className={btnSecondary}>
          백업에서 복원
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          aria-label="백업 파일 선택"
          className="sr-only"
          tabIndex={-1}
          onChange={(e) => void pick(e.target.files?.[0])}
        />
      </div>

      {pending && counts && (
        <div className="mt-3 border-l-2 border-destructive py-1 pl-4 text-sm" data-testid="backup-preview">
          <p className="font-semibold">이 백업으로 바꿀까요?</p>
          <dl className="tabular mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px]">
            <dt className="text-muted-foreground">만든 시각</dt>
            <dd>{formatSyncTime(pending.exportedAt)}</dd>
            <dt className="text-muted-foreground">입대일</dt>
            <dd>{pending.settings ? formatKoreanDate(pending.settings.enlistmentDate) : "없음"}</dd>
            <dt className="text-muted-foreground">기본 연가</dt>
            <dd>{pending.prefs.annualLeaveDays}일</dd>
            <dt className="text-muted-foreground">기록</dt>
            <dd>
              {counts.total}건
              {counts.total > 0 && (
                <span className="text-muted-foreground">
                  {` (${(Object.keys(TABLE_LABELS) as (keyof typeof TABLE_LABELS)[])
                    .filter((t) => counts[t] > 0)
                    .map((t) => `${TABLE_LABELS[t]} ${counts[t]}`)
                    .join(" · ")})`}
                </span>
              )}
            </dd>
          </dl>
          <p className="mt-2 text-xs text-destructive">지금 이 기기 데이터는 백업 내용으로 바뀌어요. 로그인돼 있으면 서버도 같이 바뀌어요.</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setPending(null)} className={btnSecondary}>
              취소
            </button>
            <button type="button" onClick={() => void restore()} disabled={busy} className={buttonVariants({ className: "bg-destructive text-white hover:bg-destructive/90" })}>
              {busy ? "복원 중…" : "복원"}
            </button>
          </div>
        </div>
      )}

      <p role="status" className={`mt-2 text-sm ${notice?.tone === "error" ? "text-destructive" : "text-primary"}`}>
        {notice?.text ?? ""}
      </p>
    </Card>
  );
}
