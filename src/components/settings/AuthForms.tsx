"use client";

import { Eye, EyeOff } from "lucide-react";
import { useId, useState, type FormEvent, type ReactNode } from "react";
import { SegmentedTabs } from "@/components/common/ui";
import { btnPrimary, btnSecondary } from "@/components/tracker/shared";
import { Input } from "@/components/ui/input";
import { requestPasswordReset, signInWithPassword, signUp, type AuthResult } from "@/lib/supabase/auth";
import { normalizeServiceNumber, resolveLoginId } from "@/lib/supabase/service-number";

type Mode = "login" | "signup" | "reset";
type Notice = { tone: "ok" | "error"; text: string } | null;

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const NAME_MAX = 20;
export const PASSWORD_MIN = 6;
export const PASSWORD_MAX = 72;

export function validName(name: string): boolean {
  const n = name.trim();
  return n.length >= 1 && n.length <= NAME_MAX;
}

/** 로그인 화면(AuthGate)과 설정 화면이 같이 쓰는 계정 폼: 로그인 · 가입 · 비밀번호 찾기 */
export function SignInForm({ intro = true }: { intro?: boolean }) {
  const [mode, setMode] = useState<Mode>("login");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [loginId, setLoginId] = useState("");

  const run = async (fn: () => Promise<AuthResult>) => {
    setBusy(true);
    setNotice(null);
    try {
      const r = await fn();
      setNotice(r.ok ? (r.message ? { tone: "ok", text: r.message } : null) : { tone: "error", text: r.error });
      return r.ok;
    } catch (e) {
      setNotice({ tone: "error", text: e instanceof Error ? e.message : "알 수 없는 오류예요." });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const switchTo = (m: Mode) => {
    setMode(m);
    setNotice(null);
  };

  return (
    <div>
      {intro && (
        <p className="-mt-2 mb-4 text-[13px] leading-relaxed text-muted-foreground">
          로그인하면 복무 설정·기본 연가 일수·모든 기록이 다른 기기와 맞춰져요.
        </p>
      )}
      {mode !== "reset" && (
        <SegmentedTabs
          label="로그인 또는 가입"
          className="mb-4"
          value={mode}
          onChange={switchTo}
          items={[
            { value: "login", label: "로그인" },
            { value: "signup", label: "처음이에요 (가입)" },
          ]}
        />
      )}

      {mode === "login" && <LoginForm loginId={loginId} setLoginId={setLoginId} busy={busy} run={run} onForgot={() => switchTo("reset")} />}
      {mode === "signup" && <SignUpForm busy={busy} run={run} />}
      {mode === "reset" && <ResetForm loginId={loginId} setLoginId={setLoginId} busy={busy} run={run} onBack={() => switchTo("login")} />}

      <p role="status" className={`mt-2 text-sm break-words ${notice?.tone === "error" ? "text-destructive" : "text-primary"}`}>
        {notice?.text ?? ""}
      </p>
    </div>
  );
}

type Run = (fn: () => Promise<AuthResult>) => Promise<boolean>;

function LoginForm({
  loginId,
  setLoginId,
  busy,
  run,
  onForgot,
}: {
  loginId: string;
  setLoginId: (v: string) => void;
  busy: boolean;
  run: Run;
  onForgot: () => void;
}) {
  const [password, setPassword] = useState("");
  const ready = Boolean(resolveLoginId(loginId)) && password.length > 0;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) void run(() => signInWithPassword(loginId, password));
  };
  return (
    <form onSubmit={submit} aria-label="군번과 비밀번호로 로그인" className="space-y-3">
      <LoginIdField value={loginId} onChange={setLoginId} />
      <PasswordField value={password} onChange={setPassword} autoComplete="current-password" />
      <button type="submit" disabled={!ready || busy} className={`${btnPrimary} w-full`}>
        {busy ? "확인 중…" : "로그인"}
      </button>
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>예전 이메일 계정은 이메일을 넣어도 돼요.</span>
        <button type="button" onClick={onForgot} className="shrink-0 font-semibold text-primary underline-offset-2 hover:underline">
          비밀번호 찾기
        </button>
      </div>
    </form>
  );
}

function SignUpForm({ busy, run }: { busy: boolean; run: Run }) {
  const [serviceNumber, setServiceNumber] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const snOk = normalizeServiceNumber(serviceNumber) !== null;
  const emailOk = EMAIL_RE.test(email.trim());
  const ready = snOk && validName(name) && emailOk && password.length >= PASSWORD_MIN;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!ready) return;
    void run(() => signUp({ serviceNumber, name: name.trim(), email: email.trim(), password }));
  };
  return (
    <form onSubmit={submit} aria-label="군번으로 가입" className="space-y-3">
      <Field label="군번" error={serviceNumber.trim() && !snOk ? "숫자 7~12자리로 넣어 주세요. (예: 25-12345678)" : null}>
        {(a11y) => (
          <Input
            {...a11y}
            value={serviceNumber}
            onChange={(e) => setServiceNumber(e.target.value)}
            autoComplete="username"
            inputMode="numeric"
            placeholder="25-12345678"
            className="mt-1.5"
          />
        )}
      </Field>
      <Field label="이름">
        {(a11y) => (
          <Input {...a11y} value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={NAME_MAX} placeholder="홍길동" className="mt-1.5" />
        )}
      </Field>
      <Field
        label="이메일 (비밀번호 찾기용)"
        hint="인증 메일은 보내지 않아요. 비밀번호를 잊었을 때만 이 주소로 재설정 메일을 보내요."
        error={email.trim() && !emailOk ? "이메일 형식을 확인해 주세요." : null}
      >
        {(a11y) => (
          <Input
            {...a11y}
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            inputMode="email"
            placeholder="name@example.com"
            className="mt-1.5"
          />
        )}
      </Field>
      <PasswordField value={password} onChange={setPassword} autoComplete="new-password" hint={`${PASSWORD_MIN}자 이상`} />
      <button type="submit" disabled={!ready || busy} className={`${btnPrimary} w-full`}>
        {busy ? "가입하는 중…" : "가입하고 시작하기"}
      </button>
    </form>
  );
}

function ResetForm({
  loginId,
  setLoginId,
  busy,
  run,
  onBack,
}: {
  loginId: string;
  setLoginId: (v: string) => void;
  busy: boolean;
  run: Run;
  onBack: () => void;
}) {
  const [sent, setSent] = useState(false);
  const ready = Boolean(resolveLoginId(loginId));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (ready && (await run(() => requestPasswordReset(loginId)))) setSent(true);
  };
  return (
    <form onSubmit={submit} aria-label="비밀번호 찾기" className="space-y-3">
      <div>
        <p className="text-[15px] font-bold">비밀번호 찾기</p>
        <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">
          군번(또는 이메일)을 넣으면 가입할 때 등록한 이메일로 재설정 링크를 보내요. 링크를 누르면 새 비밀번호를 정할 수 있어요.
        </p>
      </div>
      <LoginIdField value={loginId} onChange={setLoginId} />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={btnSecondary} onClick={onBack}>
          로그인으로
        </button>
        <button type="submit" disabled={!ready || busy} className={`${btnPrimary} disabled:opacity-40`}>
          {busy ? "보내는 중…" : sent ? "다시 보내기" : "재설정 메일 받기"}
        </button>
      </div>
    </form>
  );
}

/** 입력칸에 붙일 접근성 속성: 안내·오류 문구 연결(aria-describedby)과 오류 표시(aria-invalid) */
type FieldA11y = { "aria-describedby"?: string; "aria-invalid"?: true };

function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  children: (a11y: FieldA11y) => ReactNode;
}) {
  const id = useId();
  const messageId = `${id}-msg`;
  const message = error || hint;
  return (
    <label className="block">
      <span className="text-[13px] font-semibold text-muted-foreground">{label}</span>
      {children({ ...(message ? { "aria-describedby": messageId } : {}), ...(error ? { "aria-invalid": true } : {}) })}
      {message && (
        <span id={messageId} className={`mt-1 block text-xs ${error ? "text-destructive" : "text-muted-foreground"}`}>
          {message}
        </span>
      )}
    </label>
  );
}

function LoginIdField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const invalid = value.trim() !== "" && !resolveLoginId(value);
  return (
    <Field label="군번 (또는 이메일)" error={invalid ? "군번(숫자 7~12자리) 또는 이메일 형식으로 넣어 주세요." : null}>
      {(a11y) => (
        <Input
          {...a11y}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="25-12345678"
          className="mt-1.5"
        />
      )}
    </Field>
  );
}

export function PasswordField({
  value,
  onChange,
  autoComplete,
  label = "비밀번호",
  hint,
}: {
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
  label?: string;
  hint?: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <Field label={label} hint={hint}>
      {(a11y) => (
        <span className="relative mt-1.5 block">
          <Input
            {...a11y}
            type={visible ? "text" : "password"}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            autoComplete={autoComplete}
            autoCapitalize="none"
            spellCheck={false}
            maxLength={PASSWORD_MAX}
            className="pr-11"
          />
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? "비밀번호 숨기기" : "비밀번호 보기"}
            aria-pressed={visible}
            className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-xl text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            {visible ? <EyeOff className="size-4.5" aria-hidden="true" /> : <Eye className="size-4.5" aria-hidden="true" />}
          </button>
        </span>
      )}
    </Field>
  );
}
