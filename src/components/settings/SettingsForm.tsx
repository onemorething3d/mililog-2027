"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { CalendarCheck2, ChevronRight, Eye, Zap } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardTitle, Column, PageColumns, PageHeader, Skeleton, formatKoreanDate } from "@/components/common/ui";
import { useServiceSettings } from "@/lib/hooks/use-service";
import {
  DEFAULT_RANK_MONTHS,
  DEFAULT_SERVICE_MONTHS,
  MAX_EARLY_PROMOTION_MONTHS,
  PROMOTION_RANKS,
  buildPromotionSchedule,
  createServiceSettings,
  dischargeDate,
  rankLabel,
  validateServiceSettings,
  type PromotionRank,
  type ServiceSettings,
} from "@/lib/military";
import { saveSettings } from "@/lib/storage/remote-sync";
import { settingsStore } from "@/lib/storage/settings-store";
import { EarlyPromotionCard } from "./EarlyPromotionCard";
import { AccountCard } from "./AccountCard";
import { BackupCard } from "./BackupCard";
import { CalendarFeedCard } from "./CalendarFeedCard";
import { CalendarPrefsCard } from "./CalendarPrefsCard";
import { LeaveDefaultsCard } from "./LeaveDefaultsCard";
import { LinkBackfillCard } from "./LinkBackfillCard";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { confirmDialog } from "@/components/common/confirm";

export function SettingsPage() {
  const settings = useServiceSettings();
  if (settings === undefined) return <Skeleton className="h-96" />;
  // 저장된 값이 바뀌면 폼을 새로 만들어요.
  return (
    <PageColumns>
      <Column>
        <SettingsForm key={JSON.stringify(settings)} initial={settings} />
        {settings && <EarlyPromotionCard settings={settings} />}
        <h2 className="pt-6 text-[22px] leading-none font-bold tracking-[-0.05em]">휴가</h2>
        <LeaveDefaultsCard />
      </Column>
      <Column>
        <h2 className="pt-6 text-[22px] leading-none font-bold tracking-[-0.05em] lg:pt-[1.6rem]">달력</h2>
        <CalendarPrefsCard />
        <LinkBackfillCard />
        <h2 className="pt-6 text-[22px] leading-none font-bold tracking-[-0.05em]">계정 · 데이터</h2>
        <AccountCard />
        <BackupCard />
        <CalendarFeedCard />
      </Column>
    </PageColumns>
  );
}

interface FormState {
  enlistmentDate: string;
  serviceMonths: string;
  rankMonths: {
    private: string;
    private_first_class: string;
    corporal: string;
  };
  early: Record<PromotionRank, string>;
  custom: Record<PromotionRank, string>;
}

function toForm(s: ServiceSettings | null): FormState {
  const rm = s?.rankMonths ?? DEFAULT_RANK_MONTHS;
  return {
    enlistmentDate: s?.enlistmentDate ?? "",
    serviceMonths: String(s?.serviceMonths ?? DEFAULT_SERVICE_MONTHS),
    rankMonths: {
      private: String(rm.private),
      private_first_class: String(rm.private_first_class),
      corporal: String(rm.corporal),
    },
    early: Object.fromEntries(PROMOTION_RANKS.map((r) => [r, String(s?.earlyPromotion[r] ?? 0)])) as Record<PromotionRank, string>,
    custom: Object.fromEntries(PROMOTION_RANKS.map((r) => [r, s?.customPromotionDates[r] ?? ""])) as Record<PromotionRank, string>,
  };
}

function fromForm(f: FormState): ServiceSettings {
  const early: ServiceSettings["earlyPromotion"] = {};
  const custom: ServiceSettings["customPromotionDates"] = {};
  for (const r of PROMOTION_RANKS) {
    const m = Number(f.early[r]);
    if (m > 0) early[r] = m;
    if (f.custom[r]) custom[r] = f.custom[r];
  }
  return createServiceSettings(f.enlistmentDate, {
    serviceMonths: Number(f.serviceMonths),
    rankMonths: {
      private: Number(f.rankMonths.private),
      private_first_class: Number(f.rankMonths.private_first_class),
      corporal: Number(f.rankMonths.corporal),
    },
    earlyPromotion: early,
    customPromotionDates: custom,
  });
}

function SettingsForm({ initial }: { initial: ServiceSettings | null }) {
  const router = useRouter();
  const [form, setForm] = useState<FormState>(() => toForm(initial));
  const [saving, setSaving] = useState(false);
  const candidate = useMemo(() => fromForm(form), [form]);
  const validation = useMemo(() => validateServiceSettings(candidate), [candidate]);
  const preview = useMemo(() => {
    if (!validation.ok) return null;
    return {
      discharge: dischargeDate(candidate.enlistmentDate, candidate.serviceMonths),
      schedule: buildPromotionSchedule(candidate),
    };
  }, [candidate, validation.ok]);

  const update = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));

  return (
    <form
      className="space-y-10"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!validation.ok) return;
        setSaving(true);
        await saveSettings(candidate);
        setSaving(false);
        router.push("/");
      }}
    >
      <PageHeader title="복무 설정" />

      <Card>
        <CardTitle icon={<CalendarCheck2 />} help="육군은 18개월이에요. 전역일은 조기진급과 상관없이 이 기간으로 계산해요.">
          기본
        </CardTitle>
        <div className="grid grid-cols-[1fr_7rem] gap-3">
          <label className="block">
            <span className="text-[13px] font-semibold text-muted-foreground">입대일</span>
            <Input type="date" required value={form.enlistmentDate} onChange={(e) => update({ enlistmentDate: e.target.value })} className="mt-1.5" />
          </label>
          <label className="block">
            <span className="text-[13px] font-semibold text-muted-foreground">복무기간</span>
            <div className="relative">
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={60}
                value={form.serviceMonths}
                onChange={(e) => update({ serviceMonths: e.target.value })}
                className="mt-1.5 pr-10"
              />
              <span className="pointer-events-none absolute top-1/2 right-3 mt-0.5 -translate-y-1/2 text-sm text-muted-foreground">개월</span>
            </div>
          </label>
        </div>
      </Card>

      <Card>
        <CardTitle
          icon={<Zap />}
          help={
            <ul className="list-disc space-y-1 pl-4">
              <li>실제로 조기진급했다면 계급별로 단축 개월을 고르세요(진급 평가 화면의 ‘조기진급 완료’ 체크와 같은 값이에요).</li>
              <li>진급일이 정해졌다면 날짜를 직접 넣으면 그게 우선이에요.</li>
            </ul>
          }
        >
          조기진급 (진급단축)
        </CardTitle>
        <div className="space-y-3">
          {PROMOTION_RANKS.map((rank) => (
            <div key={rank} className="grid grid-cols-[3rem_1fr_1fr] items-end gap-2">
              <span className="pb-3 text-[15px] font-bold">{rankLabel(rank)}</span>
              <label className="block">
                <span className="text-[12px] font-semibold text-muted-foreground">단축</span>
                <NativeSelect
                  value={form.early[rank]}
                  onChange={(e) => update({ early: { ...form.early, [rank]: e.target.value } })}
                  className="mt-1.5"
                >
                  {Array.from({ length: MAX_EARLY_PROMOTION_MONTHS + 1 }, (_, m) => (
                    <NativeSelectOption key={m} value={m}>
                      {m === 0 ? "없음" : `${m}개월`}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>
              <label className="block">
                <span className="text-[12px] font-semibold text-muted-foreground">직접 지정</span>
                <Input
                  type="date"
                  value={form.custom[rank]}
                  onChange={(e) =>
                    update({
                      custom: { ...form.custom, [rank]: e.target.value },
                    })
                  }
                  className="mt-1.5 px-2 text-sm"
                />
              </label>
            </div>
          ))}
        </div>
      </Card>

      <details className="group border-y border-border py-4">
        <summary className="flex cursor-pointer items-center gap-2 text-[15px] font-bold tracking-[-0.02em]">
          <ChevronRight size={17} aria-hidden="true" className="text-faint transition-transform group-open:rotate-90" />
          계급별 기본 기간 (고급)
        </summary>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {(["private", "private_first_class", "corporal"] as const).map((r) => (
            <label key={r} className="block">
              <span className="text-[12px] font-semibold text-muted-foreground">{rankLabel(r)}(개월)</span>
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                value={form.rankMonths[r]}
                onChange={(e) =>
                  update({
                    rankMonths: { ...form.rankMonths, [r]: e.target.value },
                  })
                }
                className="mt-1.5"
              />
            </label>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">기본 이병 2 · 일병 6 · 상병 6개월 · 병장은 전역까지</p>
      </details>

      <Card>
        <CardTitle icon={<Eye />}>미리보기</CardTitle>
        {preview ? (
          <>
            <ul className="tabular divide-y divide-border border-y border-border text-sm">
              {preview.schedule.entries.map((e) => (
                <li key={e.rank} className="flex justify-between py-2.5">
                  <span>{rankLabel(e.rank)} 진급</span>
                  <span className={e.source === "standard" ? "" : "font-semibold text-highlight"}>{formatKoreanDate(e.date)}</span>
                </li>
              ))}
              <li className="flex justify-between py-2.5 font-bold">
                <span>전역</span>
                <span>{formatKoreanDate(preview.discharge)}</span>
              </li>
            </ul>
            {preview.schedule.warnings.length > 0 && (
              <ul className="mt-2 list-disc pl-5 text-xs text-destructive">
                {preview.schedule.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <ul className="list-disc pl-5 text-sm text-destructive">
            {(form.enlistmentDate ? validation.errors : ["입대일을 넣어 주세요."]).map((err) => (
              <li key={err}>{err}</li>
            ))}
          </ul>
        )}
      </Card>

      <button type="submit" disabled={!validation.ok || saving} className={buttonVariants({ size: "lg", className: "w-full" })}>
        {saving ? "저장 중…" : "저장"}
      </button>
      {initial && (
        <button
          type="button"
          onClick={async () => {
            if (await confirmDialog("이 기기에 저장된 복무 설정을 지울까요?")) {
              settingsStore.set(null);
              router.push("/");
            }
          }}
          className={buttonVariants({
            variant: "ghost",
            className: "-mt-6 w-full text-destructive hover:bg-transparent hover:text-destructive hover:underline",
          })}
        >
          이 기기의 설정 지우기
        </button>
      )}
    </form>
  );
}
