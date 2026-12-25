"use client";

import { useState } from "react";
import { Card, CardTitle } from "@/components/common/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { usePrefs } from "@/lib/hooks/use-service";
import type { MililogPrefs } from "@/lib/storage/prefs-store";
import { savePrefs } from "@/lib/storage/remote-sync";

function num(v: string): number | null {
  if (v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** 기본 휴가 일수(연가·신병위로). 거의 바꾸지 않아서 출타 화면 대신 설정에 둬요. */
export function LeaveDefaultsCard() {
  const prefs = usePrefs();
  if (!prefs) return null;
  return <LeaveDefaultsForm key={`${prefs.annualLeaveDays}-${prefs.recruitConsolationDays}`} prefs={prefs} />;
}

function LeaveDefaultsForm({ prefs }: { prefs: MililogPrefs }) {
  const [base, setBase] = useState(String(prefs.annualLeaveDays));
  const [recruit, setRecruit] = useState(String(prefs.recruitConsolationDays));
  const [saved, setSaved] = useState(false);
  const baseNum = num(base);
  const recruitNum = num(recruit);
  const valid = baseNum !== null && baseNum >= 0 && baseNum <= 365 && recruitNum !== null && recruitNum >= 0 && recruitNum <= 30;
  const dirty = baseNum !== prefs.annualLeaveDays || recruitNum !== prefs.recruitConsolationDays;

  return (
    <div id="leave-defaults" className="scroll-mt-20">
      <Card>
        <CardTitle help="출타 화면의 잔여 계산에 쓰는 기본 일수예요.">기본 휴가 일수</CardTitle>
        <form
          aria-label="기본 휴가 일수"
          className="grid grid-cols-2 gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!valid || baseNum === null || recruitNum === null) return;
            void savePrefs({ ...prefs, annualLeaveDays: baseNum, recruitConsolationDays: recruitNum });
            setSaved(true);
          }}
        >
          <label className="block">
            <span className="eyebrow">기본 연가 (일)</span>
            <Input
              type="number"
              inputMode="decimal"
              min={0}
              max={365}
              step={0.5}
              value={base}
              onChange={(e) => {
                setBase(e.target.value);
                setSaved(false);
              }}
              aria-label="기본 연가 일수"
              className="mt-1.5"
            />
          </label>
          <label className="block">
            <span className="eyebrow">신병위로 (일)</span>
            <Input
              type="number"
              inputMode="decimal"
              min={0}
              max={30}
              step={0.5}
              value={recruit}
              onChange={(e) => {
                setRecruit(e.target.value);
                setSaved(false);
              }}
              aria-label="기본 신병위로 일수"
              className="mt-1.5"
            />
          </label>
          <div className="col-span-2 flex items-center justify-end gap-3">
            {saved && !dirty && <span className="state-pop text-[12.5px] font-semibold text-success">저장했어요</span>}
            <Button type="submit" size="sm" disabled={!valid || !dirty}>
              저장
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
