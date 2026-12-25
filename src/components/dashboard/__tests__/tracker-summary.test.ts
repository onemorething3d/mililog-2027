import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EMPTY_RECORDS, type MililogRecords } from "@/lib/calendar/records";
import type { Duty, Leave } from "@/lib/domain/types";
import { createServiceSettings } from "@/lib/military";
import { DEFAULT_PREFS } from "@/lib/storage/prefs-store";
import { TrackerSummary } from "../TrackerSummary";

let n = 0;
const leave = (over: Partial<Leave>): Leave => ({
  id: `l-${++n}`,
  userId: "local",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  type: "annual",
  status: "used",
  direction: "used",
  days: 1,
  hours: null,
  startDate: "2026-05-01",
  endDate: "2026-05-01",
  meritConversionId: null,
  reason: null,
  memo: null,
  ...over,
});

function render(records: MililogRecords) {
  return renderToStaticMarkup(
    createElement(TrackerSummary, { records, prefs: DEFAULT_PREFS, settings: createServiceSettings("2026-01-01"), today: "2026-06-15" }),
  );
}

const tile = (html: string, label: string) => {
  const m = html.match(
    new RegExp(`<p[^>]*>${label}</p><p[^>]*>(.*?)</p>(?:<p[^>]*>(.*?)</p>)?`),
  );
  return { value: m?.[1].replace(/<[^>]+>/g, ""), sub: m?.[2] };
};

describe("홈 TrackerSummary 2x2", () => {
  it("다음휴가 / 총 휴가일 / 상점 / 근무 순서로 보여줘요", () => {
    const html = render(EMPTY_RECORDS);
    const order = ["다음휴가", "총 휴가일", "상점", "이달 근무"].map((l) =>
      html.indexOf(`>${l}</p>`),
    );
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).not.toContain("잔여 휴가");
    expect(html).not.toContain("상·벌점");
    expect(html).not.toContain("초과근무");
    expect(tile(html, "다음휴가")).toEqual({ value: "-", sub: "예정 없음" });
  });

  it("다음휴가는 D-N과 시작일·일수를 한 줄로 보여줘요", () => {
    const html = render({
      ...EMPTY_RECORDS,
      leaves: [
        leave({
          type: "annual",
          days: 3,
          status: "approved",
          startDate: "2026-06-20",
          endDate: "2026-06-22",
        }),
      ],
    });
    expect(tile(html, "다음휴가")).toEqual({
      value: "D-5",
      sub: "6. 20. (토) · 3일",
    });
  });

  it("다음휴가가 외박이면 1박 2일을 2일로 보여줘요", () => {
    const html = render({
      ...EMPTY_RECORDS,
      leaves: [
        leave({
          type: "overnight",
          days: 1,
          status: "approved",
          startDate: "2026-06-20",
          endDate: "2026-06-21",
        }),
      ],
    });
    expect(tile(html, "다음휴가")).toEqual({
      value: "D-5",
      sub: "6. 20. (토) · 2일",
    });
  });

  it("총 휴가일은 전역까지 외박을 포함해요", () => {
    const html = render({
      ...EMPTY_RECORDS,
      leaves: [
        leave({
          type: "overnight",
          days: 1,
          startDate: "2026-05-16",
          endDate: "2026-05-17",
        }),
      ],
    });
    // 휴가: 연가 기본 + 신병위로 기본, 외박(1박 2일 = 2일): 기록 1회(Q2) 2일 + Q3·Q4·2027Q1·Q2 예상 4회 × 2일 = 10일
    const vacation =
      DEFAULT_PREFS.annualLeaveDays + DEFAULT_PREFS.recruitConsolationDays;
    expect(tile(html, "총 휴가일")).toEqual({
      value: `${vacation + 10}일`,
      sub: `휴가 ${vacation}일 · 외박 10일`,
    });
    expect(tile(html, "총 휴가일").sub).not.toMatch(/\d박/);
  });

  it("상점은 누적 상점, 근무는 이번 달 당직·식기 횟수예요", () => {
    const merit = (id: string, kind: "earn" | "deduct", points: number) => ({
      id,
      userId: "local",
      createdAt: "",
      updatedAt: "",
      kind,
      points,
      occurredOn: "2026-06-01",
      boardMonth: null,
      boardRound: null,
      expiresOn: null,
      reason: null,
      convertedLeaveDays: null,
      memo: null,
    });
    const duty = (id: string, kind: Duty["kind"], startAt: string) =>
      ({
        id,
        userId: "local",
        createdAt: "",
        updatedAt: "",
        kind,
        title: "",
        startAt,
        endAt: null,
        minutes: null,
        location: null,
        memo: null,
      }) as Duty;
    const html = render({
      ...EMPTY_RECORDS,
      meritPoints: [
        merit("m1", "earn", 8),
        merit("m2", "earn", 4),
        merit("m3", "deduct", -5),
      ],
      duties: [
        duty("d1", "duty", "2026-06-02T09:00:00+09:00"),
        duty("d2", "mess_duty", "2026-06-03T09:00:00+09:00"),
        duty("d3", "mess_duty", "2026-06-04T09:00:00+09:00"),
        duty("d4", "duty", "2026-05-04T09:00:00+09:00"),
        duty("d5", "overtime", "2026-06-05T18:00:00+09:00"),
      ],
    });
    expect(tile(html, "상점")).toEqual({ value: "12점", sub: undefined });
    expect(tile(html, "이달 근무")).toEqual({
      value: "3회",
      sub: "당직 1 · 식기 2",
    });
  });
});
