import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EMPTY_RECORDS, type MililogRecords } from "@/lib/calendar/records";
import type { Leave } from "@/lib/domain/types";
import { createServiceSettings } from "@/lib/military";
import { DEFAULT_PREFS } from "@/lib/storage/prefs-store";
import { LeaveView } from "../LeavePage";

let n = 0;
const leave = (over: Partial<Leave>): Leave => ({
  id: `l-${++n}`,
  userId: "local",
  createdAt: "2026-06-01T00:00:00.000Z",
  updatedAt: "2026-06-01T00:00:00.000Z",
  type: "outing",
  status: "used",
  direction: "used",
  days: null,
  hours: 4,
  startDate: "2026-06-10",
  endDate: "2026-06-10",
  meritConversionId: null,
  reason: null,
  memo: null,
  ...over,
});

/** 태그를 뺀 글자만 (잔여 `1/1회`처럼 여러 span으로 나뉜 글자를 이어서 봐요) */
const text = (html: string) => html.replace(/<[^>]+>/g, "");

function render(records: MililogRecords) {
  return renderToStaticMarkup(
    createElement(LeaveView, {
      records,
      prefs: DEFAULT_PREFS,
      today: "2026-06-15",
      settings: createServiceSettings("2026-01-01"),
    }),
  );
}

describe("LeaveView", () => {
  it("이번 달 외출에서 포상을 제외하고 정기·평일에 잔여 문구를 표시해요", () => {
    const html = render({
      ...EMPTY_RECORDS,
      leaves: [
        leave({ subType: "reward", startDate: "2026-06-05", hours: 6 }),
        leave({ subType: "weekday", startDate: "2026-06-10", hours: 4 }),
      ],
    });

    const outingMatch = html.match(/data-testid="outing-quota"[\s\S]*?<\/section>/);
    expect(outingMatch).not.toBeNull();
    const outingHtml = outingMatch![0];

    expect(outingHtml).toContain("정기 (토·일)");
    expect(text(outingHtml)).toContain("잔여1/1회");
    expect(outingHtml).toContain("평일");
    expect(text(outingHtml)).toContain("잔여1/2회");
    expect(outingHtml).toContain('data-slot="fraction-total"');
    expect(outingHtml).not.toContain("포상");
    expect(outingHtml).not.toContain("한도 없음");

    // 출타 기록 목록/필터에는 포상외출이 그대로 표시돼요.
    expect(html).toContain("포상외출");
  });

  it("정기외박 잔여 문구를 명확히 표시하고 불필요한 설명글을 보여주지 않아요", () => {
    const html = render({
      ...EMPTY_RECORDS,
      leaves: [
        leave({
          type: "overnight",
          subType: "regular",
          days: 1,
          hours: null,
          startDate: "2026-06-06",
          endDate: "2026-06-07",
        }),
      ],
    });

    expect(html).toContain("정기외박 · 분기");
    expect(text(html)).toContain("0/1회");
    expect(text(html)).toContain("잔여0/1회");

    expect(html).not.toContain("휴가·외박·외출 잔여와 기록을 관리해요");
    expect(html).not.toContain("휴가와 외박을 붙여 쓸 수 있어요");
    expect(html).not.toContain("위로·포상·청원처럼 기본 외에 받은 휴가와, 받을 계획인 휴가");
    expect(html).not.toContain("휴가 · 연가·위로·포상·외박");
  });

  it("계획 부여와 상점 전환 포상휴가가 있어도 불필요한 설명 문구를 표시하지 않아요", () => {
    const html = render({
      ...EMPTY_RECORDS,
      leaves: [
        leave({
          type: "reward",
          direction: "granted",
          status: "approved",
          days: 5,
          hours: null,
          meritConversionId: "mc-1",
          reason: "상점 전환",
        }),
        leave({
          type: "consolation",
          subType: "unit",
          direction: "granted",
          status: "planned",
          days: 6,
          hours: null,
          reason: "근무지 위로",
        }),
      ],
    });

    expect(html).not.toContain("계획 · 예상 잔여에만 반영");
    expect(html).not.toContain("상점 전환분이에요");
    expect(html).not.toContain("휴가 · 연가·위로·포상·외박");
    expect(html).toContain("계획");
  });

  it("붙여쓴 연속 출타를 하나의 연결 블록으로 묶어 표시해요", () => {
    const html = render({
      ...EMPTY_RECORDS,
      leaves: [
        leave({ type: "annual", startDate: "2026-07-01", endDate: "2026-07-03", days: 3, hours: null, reason: "연가" }),
        leave({ type: "reward", startDate: "2026-07-04", endDate: "2026-07-05", days: 2, hours: null, reason: "포상" }),
        leave({ type: "annual", startDate: "2026-08-10", endDate: "2026-08-11", days: 2, hours: null, reason: "단독 휴가" }),
      ],
    });

    const chainMatch = html.match(/data-testid="leave-chain"[\s\S]*?<\/ul><\/div><\/li>/);
    expect(chainMatch).not.toBeNull();
    const chainHtml = chainMatch![0];
    expect(chainHtml).not.toContain("붙여쓴 출타");
    expect(chainHtml).toContain("2건 연속");
    expect(chainHtml).toContain("총 5일");
    expect(chainHtml).toContain("연가");
    expect(chainHtml).toContain("포상");
    expect(chainHtml).not.toContain("단독 휴가");
  });

  it("외출은 휴가 앞뒤에 붙어 있어도 연속 출타로 묶지 않아요", () => {
    const html = render({
      ...EMPTY_RECORDS,
      leaves: [
        leave({ subType: "regular", startDate: "2026-07-04", endDate: "2026-07-04", reason: "주말 외출" }),
        leave({ type: "annual", startDate: "2026-07-05", endDate: "2026-07-07", days: 3, hours: null, reason: "연가" }),
        leave({ subType: "weekday", startDate: "2026-07-08", endDate: "2026-07-08", reason: "평일 외출" }),
        leave({ subType: "reward", startDate: "2026-08-01", endDate: "2026-08-01", reason: "포상 외출1" }),
        leave({ subType: "reward", startDate: "2026-08-02", endDate: "2026-08-02", reason: "포상 외출2" }),
      ],
    });

    expect(html).not.toContain('data-testid="leave-chain"');
    expect(html).not.toContain("건 연속");
    expect(html).not.toContain("붙여씀");
  });

  it("휴가 사이에 외출이 있어도 휴가끼리만 붙여쓰기로 묶어요", () => {
    const html = render({
      ...EMPTY_RECORDS,
      leaves: [
        leave({ type: "annual", startDate: "2026-07-01", endDate: "2026-07-03", days: 3, hours: null, reason: "연가" }),
        leave({ subType: "weekday", startDate: "2026-07-03", endDate: "2026-07-03", reason: "끼인 외출" }),
        leave({ type: "reward", startDate: "2026-07-04", endDate: "2026-07-05", days: 2, hours: null, reason: "포상" }),
      ],
    });

    const chainMatch = html.match(/data-testid="leave-chain"[\s\S]*?<\/ul><\/div><\/li>/);
    expect(chainMatch).not.toBeNull();
    const chainHtml = chainMatch![0];
    expect(chainHtml).toContain("2건 연속");
    expect(chainHtml).toContain("총 5일");
    expect(chainHtml).not.toContain("끼인 외출");
  });

  it("부여 항목(위로휴가 3일)에서 2일을 사용하면 부여 목록에 잔여 1일을 표시해요", () => {
    const html = render({
      ...EMPTY_RECORDS,
      leaves: [
        leave({
          id: "g-con",
          type: "consolation",
          subType: "unit",
          direction: "granted",
          status: "approved",
          days: 3,
          hours: null,
          reason: "3월 1차 위로휴가",
        }),
        leave({
          id: "u-con",
          type: "consolation",
          direction: "used",
          status: "approved",
          days: 2,
          hours: null,
          startDate: "2026-06-20",
          endDate: "2026-06-21",
          grantId: "g-con",
          reason: "위로휴가 사용",
        }),
      ],
    });

    expect(html).toContain("3월 1차 위로휴가");
    expect(html).toContain("사용 2일");
    // 잔여는 분수(잔여 1/3일)로만 보여 주고, 같은 숫자를 회색 글로 또 적지 않아요.
    expect(html).toMatch(/잔여<\/span><span>1<\/span><span[^>]*>\/3/);
    expect(html).not.toContain("총 3일");
  });
});

describe("LeaveView 월별 휴가 계획", () => {
  it("이번 달 이후 계획을 달별로 보여주고 출타 기록 목록에는 넣지 않아요", () => {
    const plan = (over: Partial<Leave>) =>
      leave({ type: "annual", status: "planned", days: 2, hours: null, startDate: null, endDate: null, boardMonth: "2026-06", ...over });
    const html = render({
      ...EMPTY_RECORDS,
      leaves: [plan({}), plan({ type: "consolation", days: 3, boardMonth: "2026-08", memo: "여름" }), plan({ boardMonth: "2026-04" })],
    });
    expect(html).toContain('data-testid="month-plans"');
    const plans = html.slice(html.indexOf('data-testid="month-plans"'));
    expect(plans).toContain("2026년 6월");
    expect(plans).toContain("이번 달");
    expect(plans).toContain("2026년 8월");
    expect(plans).toContain("위로휴가");
    expect(plans).toContain("여름");
    expect(html).toContain("지난 계획 1개월");
    expect(html).toContain("사용 계획 2");
    expect(html).toContain("아직 기록이 없어요.");
  });

  it("휴가 계획이 잔여를 넘으면 초과 일수를 표시하고, 같은 달 계획은 이어 보여요", () => {
    const plan = (id: string, month: string, days: number) =>
      leave({ id, type: "annual", subType: null, status: "planned", direction: "used", days, hours: null, startDate: null, endDate: null, boardMonth: month });
    const html = render({ ...EMPTY_RECORDS, leaves: [plan("p1", "2026-07", 20), plan("p2", "2026-08", 10)] });
    expect(html).toContain('data-testid="plan-overflow"');
    expect(html).toContain("6일 초과");
    expect(html).toContain("이 계획에서 6일이 잔여를 넘어요");
    expect(html).toContain("휴가 계획");
    expect(html).not.toContain("월별 휴가 계획");
    expect(html).toContain("휴가 추가");
    // 휴가 계획은 처음에 접혀 있어요
    expect(html).toMatch(/aria-expanded="false"[^>]*>[\s\S]{0,200}휴가 계획/);
  });

  it("계획이 잔여 안이면 초과 표시가 없어요", () => {
    const html = render({
      ...EMPTY_RECORDS,
      leaves: [leave({ id: "p1", type: "annual", subType: null, status: "planned", days: 3, hours: null, startDate: null, endDate: null, boardMonth: "2026-07" })],
    });
    expect(html).not.toContain('data-testid="plan-overflow"');
    expect(html).not.toContain("초과");
  });

  it("같은 달 계획 여럿은 붙여 보이고, 출타 기록은 휴가 탭이 먼저 골라져 있어요", () => {
    const plan = (id: string, days: number, type: Leave["type"]) =>
      leave({ id, type, subType: type === "overnight" ? "regular" : null, status: "planned", days, hours: null, startDate: null, endDate: null, boardMonth: "2026-07" });
    const html = render({
      ...EMPTY_RECORDS,
      leaves: [
        plan("p1", 3, "annual"),
        plan("p2", 2, "consolation"),
        leave({ id: "o1", startDate: "2026-06-10" }),
        leave({ id: "v1", type: "annual", days: 2, hours: null, startDate: "2026-06-01", endDate: "2026-06-02" }),
      ],
    });
    expect(html).toContain('data-testid="plan-chain"');
    expect(text(html)).toContain("2건 붙여 쓰기 · 총 5일");
    const tabs = html.match(/aria-label="출타 대분류별 보기"[\s\S]*?<\/div>/)![0];
    expect(tabs.indexOf("전체")).toBeLessThan(tabs.indexOf("휴가"));
    expect(tabs.indexOf("휴가")).toBeLessThan(tabs.indexOf("외출"));
    expect(tabs).toMatch(/aria-pressed="true"[^>]*>휴가/);
  });
});
