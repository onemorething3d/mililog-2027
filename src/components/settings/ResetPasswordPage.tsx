"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { KeyRound } from "lucide-react";
import { Card, CardTitle, PageHeader } from "@/components/common/ui";
import { btnPrimary } from "@/components/tracker/shared";
import { updatePassword, useAuth } from "@/lib/supabase/auth";
import { PASSWORD_MIN, PasswordField } from "./AuthForms";

/**
 * 비밀번호 재설정 메일의 링크가 돌아오는 곳(`/reset-password#access_token=…&type=recovery`).
 * Supabase가 링크로 로그인시켜 주므로(앱 입구 AuthGate를 통과) 여기서 새 비밀번호만 정하면 돼요.
 */
export function ResetPasswordPage() {
  const auth = useAuth();
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [done, setDone] = useState(false);
  const mismatch = confirm.length > 0 && confirm !== password;
  const ready = password.length >= PASSWORD_MIN && confirm === password;

  // 저장 뒤 잠깐 안내를 보여 주고 홈으로 가요. 그 전에 화면을 떠나면 이동을 취소해요.
  useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(() => router.replace("/"), 1200);
    return () => window.clearTimeout(timer);
  }, [done, router]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy || done) return;
    setBusy(true);
    setNotice(null);
    const r = await updatePassword(password);
    setBusy(false);
    if (r.ok) {
      setNotice({ tone: "ok", text: "새 비밀번호를 저장했어요. 홈으로 이동할게요." });
      setDone(true);
    } else {
      setNotice({ tone: "error", text: r.error });
    }
  };

  return (
    <div className="mx-auto max-w-md">
      <PageHeader title="새 비밀번호" />
      <Card>
        <CardTitle icon={<KeyRound />}>비밀번호 정하기</CardTitle>
        {auth.status === "signed-in" ? (
          <form onSubmit={submit} aria-label="새 비밀번호 정하기" className="space-y-3">
            <PasswordField value={password} onChange={setPassword} autoComplete="new-password" label="새 비밀번호" hint={`${PASSWORD_MIN}자 이상`} />
            <PasswordField
              value={confirm}
              onChange={setConfirm}
              autoComplete="new-password"
              label="한 번 더"
              hint={mismatch ? "두 비밀번호가 달라요." : undefined}
            />
            <button type="submit" disabled={!ready || busy || done} className={`${btnPrimary} w-full`}>
              {busy ? "저장 중…" : done ? "저장했어요" : "저장"}
            </button>
          </form>
        ) : (
          <p className="text-sm text-muted-foreground">
            링크가 만료됐거나 이미 쓰였어요. 로그인 화면의 <b>비밀번호 찾기</b>에서 메일을 다시 받아 주세요.{" "}
            <Link href="/" className="font-semibold text-primary">
              처음으로
            </Link>
          </p>
        )}
        <p role="status" className={`mt-2 text-sm ${notice?.tone === "error" ? "text-destructive" : "text-primary"}`}>
          {notice?.text ?? ""}
        </p>
      </Card>
    </div>
  );
}
