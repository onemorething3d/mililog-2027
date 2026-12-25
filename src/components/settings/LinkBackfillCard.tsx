"use client";

import { useMemo, useState } from "react";
import { Link2 } from "lucide-react";
import { Card, CardTitle, formatKoreanDate } from "@/components/common/ui";
import { Badge, btnPrimary } from "@/components/tracker/shared";
import { Input } from "@/components/ui/input";
import { applyLinkBackfill, defaultBackfillSince, planLinkBackfill } from "@/lib/calendar/link-backfill";
import { newId } from "@/lib/calendar/records";
import { useRecords, useServiceSettings, useToday } from "@/lib/hooks/use-service";
import { currentUserId, saveRecordChanges } from "@/lib/storage/remote-records";

/**
 * 설정 화면: 기준일 이후의 캘린더 일정과 출타·근무·시험 기록을 서로 연결해요.
 * 연결된 뒤에는 어느 쪽에서 고치거나 지워도 다른 쪽이 따라와요.
 */
export function LinkBackfillCard() {
  const records = useRecords();
  const settings = useServiceSettings();
  const today = useToday();
  const [since, setSince] = useState<string | null>(null);
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string>("");

  const sinceDate = since ?? (today ? defaultBackfillSince(today) : null);
  const plan = useMemo(() => (records && sinceDate ? planLinkBackfill(records, sinceDate) : null), [records, sinceDate]);
  if (!records || !today || !plan || !sinceDate) return null;

  const selected = plan.items.filter((i) => !unchecked.has(i.key));
  const toggle = (key: string) =>
    setUnchecked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const apply = async () => {
    if (selected.length === 0) return;
    setBusy(true);
    const changes = applyLinkBackfill(records, selected, {
      since: sinceDate,
      userId: await currentUserId(),
      settings: settings ?? null,
      today,
      now: new Date().toISOString(),
      newId,
    });
    await saveRecordChanges(changes);
    setBusy(false);
    setUnchecked(new Set());
    setNotice(`${selected.length}개를 연결했어요.`);
  };

  return (
    <Card>
      <CardTitle
        icon={<Link2 />}
        help={
          <ul className="list-disc space-y-1 pl-4">
            <li>기준일 이후의 캘린더 일정 중 출타·근무(당직·식기·출장·초과근무)·진급시험 일정을 기록으로 만들고, 캘린더에 없는 기록은 일정으로 만들어 서로 연결해요.</li>
            <li>당직으로 잘못 들어간 식기 기록도 식기로 바로잡아요.</li>
            <li>연결된 뒤에는 어느 쪽에서 고치거나 지워도 같이 바뀌어요.</li>
          </ul>
        }
        action={plan.items.length > 0 ? <Badge tone="primary">{plan.items.length}개</Badge> : undefined}
      >
        캘린더 ↔ 기록 연결 정리
      </CardTitle>
      <label className="block">
        <span className="text-[13px] font-semibold text-muted-foreground">기준일</span>
        <Input
          type="date"
          value={sinceDate}
          max={today}
          onChange={(e) => {
            setSince(e.target.value || null);
            setUnchecked(new Set());
            setNotice("");
          }}
          className="mt-1.5"
        />
      </label>
      {plan.items.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">모두 연결돼 있어요</p>
      ) : (
        <>
          <ul className="mt-3 max-h-80 divide-y divide-border overflow-y-auto border-y border-border" aria-label="연결할 항목">
            {plan.items.map((item) => (
              <li key={item.key}>
                <label className="flex items-center gap-3 px-3 py-2.5 text-sm">
                  <input type="checkbox" checked={!unchecked.has(item.key)} onChange={() => toggle(item.key)} className="size-4 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{item.title || "(제목 없음)"}</span>
                    <span className="tabular block text-xs text-muted-foreground">
                      {formatKoreanDate(item.date)} ·{" "}
                      {item.direction === "to_record"
                        ? `일정 → ${item.label} 기록`
                        : item.direction === "fix_kind"
                          ? `근무 종류 바로잡기: ${item.label}`
                          : `${item.label} → 캘린더 일정`}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => void apply()} disabled={busy || selected.length === 0} className={`${btnPrimary} mt-3 w-full`}>
            {busy ? "연결 중…" : `${selected.length}개 연결하기`}
          </button>
        </>
      )}
      {plan.skippedRecurring > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">반복 일정 {plan.skippedRecurring}개는 기록 하나로 바꿀 수 없어 건너뛰었어요.</p>
      )}
      <p role="status" className="mt-2 text-sm text-primary">
        {notice}
      </p>
    </Card>
  );
}
