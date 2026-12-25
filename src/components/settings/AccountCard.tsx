"use client";

import { useState, type FormEvent } from "react";
import { ChevronRight, Cloud } from "lucide-react";
import { Card, CardTitle, Skeleton } from "@/components/common/ui";
import { Badge, btnPrimary, btnSecondary } from "@/components/tracker/shared";
import { useSyncMeta, useSyncStatus } from "@/lib/hooks/use-service";
import type { SyncState } from "@/lib/storage/remote-sync";
import { syncNow } from "@/lib/storage/sync";
import { signOut, updateAccount, updatePassword, useAuth, type AuthState } from "@/lib/supabase/auth";
import { Input } from "@/components/ui/input";
import { buttonVariants } from "@/components/ui/button";
import { confirmDialog } from "@/components/common/confirm";
import { EMAIL_RE, NAME_MAX, PASSWORD_MIN, PasswordField, SignInForm, validName } from "./AuthForms";

export { SignInForm };

const btnSmall = buttonVariants({ variant: "outline", size: "sm" });

const dateTimeFmt = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "numeric",
  day: "numeric",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function formatSyncTime(iso: string | null | undefined): string {
  if (!iso) return "아직 안 했어요";
  const t = new Date(iso);
  return Number.isNaN(t.getTime()) ? "아직 안 했어요" : dateTimeFmt.format(t);
}

const STATE_TEXT: Record<SyncState, string> = {
  "local-only": "로컬 전용",
  "signed-out": "로그인 필요",
  synced: "동기화됨",
  error: "동기화 실패",
  pending: "동기화 중",
};

/** 설정 화면: 클라우드 계정(로그인·로그아웃)과 동기화 상태 */
export function AccountCard() {
  const auth = useAuth();
  return (
    <Card>
      <div id="account" className="scroll-mt-20" />
      <CardTitle icon={<Cloud />} action={auth.status === "unconfigured" ? <Badge>로컬 전용</Badge> : undefined}>
        클라우드 동기화
      </CardTitle>
      {auth.status === "unconfigured" && <LocalOnlyNotice />}
      {auth.status === "loading" && <Skeleton className="h-24" />}
      {auth.status === "signed-out" && <SignInForm />}
      {auth.status === "signed-in" && <SignedIn auth={auth} />}
    </Card>
  );
}

function LocalOnlyNotice() {
  return (
    <div data-testid="local-only-notice">
      <p className="text-[13.5px]">
        <b>이 기기에만</b> 저장 중 · 아래에서 <b>백업</b>해 두세요
      </p>
      <details className="group mt-4 border-y border-border py-3 text-[13px] leading-relaxed text-muted-foreground">
        <summary className="flex cursor-pointer items-center gap-1.5 font-semibold text-foreground">
          <ChevronRight size={15} aria-hidden="true" className="transition-transform group-open:rotate-90" />
          클라우드 동기화 켜는 법 (관리자)
        </summary>
        <ol className="mt-2 list-decimal space-y-1 pl-4">
          <li>Supabase 프로젝트에 `supabase/migrations`의 0001~0003 SQL을 차례로 적용</li>
          <li>Authentication에서 Email 켜고 Confirm email 끄기, 배포 환경변수에 <code className="break-all">SUPABASE_SERVICE_ROLE_KEY</code> 넣기(군번 가입·로그인)</li>
          <li>
            배포 환경변수에 <code className="break-all">NEXT_PUBLIC_SUPABASE_URL</code>,{" "}
            <code className="break-all">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> 넣고 다시 빌드
          </li>
        </ol>
      </details>
    </div>
  );
}

function SignedIn({ auth }: { auth: Extract<AuthState, { status: "signed-in" }> }) {
  const meta = useSyncMeta();
  const status = useSyncStatus();
  const [busy, setBusy] = useState(false);
  const state = status.state;

  return (
    <div data-testid="signed-in">
      <dl className="space-y-1.5 text-sm">
        <div className="flex items-center justify-between gap-2">
          <dt className="shrink-0 text-muted-foreground">이름</dt>
          <dd className="min-w-0 truncate font-medium">{auth.name ?? "아직 없어요"}</dd>
        </div>
        {auth.serviceNumber && (
          <div className="flex items-center justify-between gap-2">
            <dt className="shrink-0 text-muted-foreground">군번</dt>
            <dd className="tabular font-medium">{auth.serviceNumber}</dd>
          </div>
        )}
        <div className="flex items-center justify-between gap-2">
          <dt className="shrink-0 text-muted-foreground">{auth.serviceNumber ? "비밀번호 찾기 메일" : "이메일"}</dt>
          <dd className="min-w-0 truncate font-medium">{auth.recoveryEmail ?? <span className="text-destructive">등록 안 됨</span>}</dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="shrink-0 text-muted-foreground">마지막 동기화</dt>
          <dd className="tabular">{formatSyncTime(meta?.lastSyncedAt)}</dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="shrink-0 text-muted-foreground">상태</dt>
          <dd>
            {status.running ? (
              <Badge>맞추는 중…</Badge>
            ) : state ? (
              <Badge tone={state === "error" ? "destructive" : state === "synced" ? "success" : "muted"}>{STATE_TEXT[state]}</Badge>
            ) : (
              <Badge>대기</Badge>
            )}
          </dd>
        </div>
      </dl>
      {state === "error" && status.message && <p className="mt-2 break-words text-xs text-destructive">{status.message}</p>}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button type="button" disabled={status.running} onClick={() => void syncNow()} className={`${btnPrimary} disabled:opacity-40`}>
          {status.running ? "동기화 중…" : "지금 동기화"}
        </button>
        <button
          type="button"
          disabled={busy}
          className={`${btnSecondary} disabled:opacity-40`}
          onClick={async () => {
            if (!(await confirmDialog("로그아웃할까요?\n이 기기 데이터는 그대로 남고, 같은 계정으로 다시 로그인하면 이어서 맞춰요."))) return;
            setBusy(true);
            await signOut().catch(() => undefined);
            setBusy(false);
          }}
        >
          로그아웃
        </button>
      </div>
      <AccountEditor auth={auth} />
      <p className="mt-2 text-xs text-faint">앱을 열 때 자동 동기화 · 다른 계정으로 로그인하면 이 기기 데이터가 바뀌어요</p>
    </div>
  );
}

type Editing = "name" | "email" | "password" | null;

/** 이름 · 비밀번호 찾기용 이메일 · 비밀번호 바꾸기 */
function AccountEditor({ auth }: { auth: Extract<AuthState, { status: "signed-in" }> }) {
  const [editing, setEditing] = useState<Editing>(!auth.name ? "name" : auth.serviceNumber && !auth.recoveryEmail ? "email" : null);
  const [value, setValue] = useState(auth.name ?? "");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const open = (kind: Editing) => {
    setEditing(kind);
    setNotice(null);
    setValue(kind === "name" ? (auth.name ?? "") : kind === "email" ? (auth.recoveryEmail ?? "") : "");
  };
  const valid = editing === "name" ? validName(value) : editing === "email" ? EMAIL_RE.test(value.trim()) : value.length >= PASSWORD_MIN;

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing || !valid) return;
    setBusy(true);
    setNotice(null);
    const r =
      editing === "password"
        ? await updatePassword(value)
        : await updateAccount(editing === "name" ? { name: value.trim() } : { email: value.trim() });
    setBusy(false);
    if (r.ok) {
      setEditing(null);
      setNotice({ tone: "ok", text: r.message ?? "저장했어요." });
    } else {
      setNotice({ tone: "error", text: r.error });
    }
  };

  const label = editing === "name" ? "이름" : editing === "email" ? "비밀번호 찾기용 이메일" : "새 비밀번호";
  return (
    <div className="mt-3 border-l-2 border-border pl-3">
      {editing ? (
        <form onSubmit={save} aria-label={`${label} 바꾸기`} className="space-y-2">
          {editing === "password" ? (
            <PasswordField value={value} onChange={setValue} autoComplete="new-password" label={label} hint={`${PASSWORD_MIN}자 이상`} />
          ) : (
            <label className="block">
              <span className="text-[13px] font-semibold text-muted-foreground">{label}</span>
              <Input
                type={editing === "email" ? "email" : "text"}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                maxLength={editing === "name" ? NAME_MAX : undefined}
                autoComplete={editing === "email" ? "email" : "name"}
                placeholder={editing === "email" ? "name@example.com" : "홍길동"}
                className="mt-1.5"
              />
              {editing === "name" && !auth.name && <span className="mt-1 block text-xs text-muted-foreground">이름을 넣으면 홈 화면에 보여요.</span>}
              {editing === "email" && (
                <span className="mt-1 block text-xs text-muted-foreground">비밀번호를 잊었을 때만 이 주소로 재설정 메일을 보내요.</span>
              )}
            </label>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={btnSecondary} onClick={() => open(null)}>
              취소
            </button>
            <button type="submit" disabled={!valid || busy} className={`${btnPrimary} disabled:opacity-40`}>
              {busy ? "저장 중…" : "저장"}
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btnSmall} onClick={() => open("name")}>
            이름 바꾸기
          </button>
          {auth.serviceNumber && (
            <button type="button" className={btnSmall} onClick={() => open("email")}>
              {auth.recoveryEmail ? "이메일 바꾸기" : "이메일 등록"}
            </button>
          )}
          <button type="button" className={btnSmall} onClick={() => open("password")}>
            비밀번호 바꾸기
          </button>
        </div>
      )}
      {notice && (
        <p role="status" className={`mt-2 text-xs break-words ${notice.tone === "error" ? "text-destructive" : "text-primary"}`}>
          {notice.text}
        </p>
      )}
    </div>
  );
}
