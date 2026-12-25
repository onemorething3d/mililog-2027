import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { EMPTY_RECORDS, type MililogRecords } from "@/lib/calendar/records";
import type { Duty } from "@/lib/domain/types";

vi.mock("@/components/common/FormSheet", () => ({
  FormSheet: ({ title, children }: { title: string; children: ReactNode }) =>
    createElement("div", { "data-testid": "form-sheet", "aria-label": title }, children),
}));

import { DutyForm, DutyView } from "../DutyPage";

let n = 0;
const duty = (over: Partial<Duty>): Duty => ({
  id: `d-${++n}`,
  userId: "local",
  createdAt: "2026-06-01T00:00:00.000Z",
  updatedAt: "2026-06-01T00:00:00.000Z",
  kind: "overtime",
  title: "야간 작업",
  startAt: "2026-06-05T18:00:00+09:00",
  endAt: "2026-06-05T19:30:00+09:00",
  minutes: null,
  location: null,
  memo: null,
  ...over,
});

function renderView(records: MililogRecords) {
  return renderToStaticMarkup(createElement(DutyView, { records, today: "2026-06-15" }));
}

describe("DutyView · 초과근무 시간(.x시간) 표기", () => {
  it("초과근무 요약·누적·목록을 분 대신 시간(.x시간)으로 표시해요", () => {
    const html = renderView({
      ...EMPTY_RECORDS,
      duties: [
        duty({ title: "야간 작업", startAt: "2026-06-05T18:00:00+09:00", endAt: "2026-06-05T19:30:00+09:00" }),
        duty({ title: "주말 점검", startAt: "2026-06-07T09:00:00+09:00", endAt: null, minutes: 30 }),
        duty({ title: "5월 야근", startAt: "2026-05-10T18:00:00+09:00", endAt: "2026-05-10T20:00:00+09:00" }),
      ],
    });

    const monthMatch = html.match(/data-testid="duty-month"[\s\S]*?data-testid="duty-total"/);
    expect(monthMatch).not.toBeNull();
    expect(monthMatch![0]).toContain("2");
    expect(monthMatch![0]).toContain("시간");
    expect(monthMatch![0]).toContain("2회");
    expect(monthMatch![0]).not.toContain("분");

    const totalMatch = html.match(/data-testid="duty-total"[\s\S]*?<\/p>/);
    expect(totalMatch).not.toBeNull();
    expect(totalMatch![0]).toContain("초과 4시간");

    expect(html).toContain("1.5시간");
    expect(html).toContain("0.5시간");
    expect(html).not.toContain("1시간 30분");
    expect(html).not.toContain("30분");
  });
});

describe("DutyForm · 초과근무 소수 시간 입력", () => {
  it("초과근무 인정 시간 입력창이 소수 시간(inputMode=decimal, step=0.1)과 기존 분→시간 변환을 지원해요", () => {
    const html = renderToStaticMarkup(
      createElement(DutyForm, {
        records: EMPTY_RECORDS,
        defaultDate: "2026-06-15",
        duty: duty({ minutes: 90, startAt: "2026-06-15T18:00:00+09:00", endAt: "2026-06-15T19:30:00+09:00" }),
        onDone: () => {},
      }),
    );

    expect(html).toContain("인정 시간(시간, 선택)");
    expect(html).toContain('inputMode="decimal"');
    expect(html).toContain('step="0.1"');
    expect(html).toContain('value="1.5"');
    expect(html).toContain("예: 1.5");
    expect(html).not.toContain("인정 시간(분, 선택)");
  });
});
