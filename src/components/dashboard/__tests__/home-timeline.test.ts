import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EMPTY_RECORDS } from "@/lib/calendar/records";
import type { Leave } from "@/lib/domain/types";
import { HomeTimeline } from "../HomeTimeline";

const leave: Leave = {
  id: "l1",
  userId: "local",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  type: "annual",
  status: "approved",
  direction: "used",
  days: 3,
  hours: null,
  startDate: "2026-12-20",
  endDate: "2026-12-22",
  meritConversionId: null,
  reason: null,
  memo: null,
};

describe("HomeTimeline", () => {
  it("한 줄(캔버스)과 화면 읽기용 일정·이정표 목록, 가까운 일정을 그려요", () => {
    const html = renderToStaticMarkup(
      createElement(HomeTimeline, {
        records: { ...EMPTY_RECORDS, leaves: [leave] },
        milestones: [{ kind: "discharge", label: "전역", date: "2027-03-01", daysFromToday: 79, status: "upcoming" }],
        today: "2026-12-12",
      }),
    );
    expect(html).toContain('data-testid="home-timeline"');
    // 줄·일정은 캔버스 한 장에 그려요 (일정마다 움직이는 DOM 없음)
    expect(html).toContain('data-testid="timeline-canvas"');
    expect(html).not.toContain("tl-pos");
    expect(html).not.toContain("tl-bar");
    // 키보드·화면 읽기용 일정 단추
    expect(html).toContain('class="tl-node"');
    expect(html).toMatch(/<button[^>]*class="tl-node"[^>]*>휴가 연가휴가, 12\. 20\. \(일\) – 12\. 22\. \(화\) · 3일, D-8<\/button>/);
    expect(html).toContain("연가휴가");
    expect(html).toContain("D-8");
    expect(html).toContain("가까운 일정");
    expect(html).toContain(">전역<");
  });

  it("일정이 없으면 추가 안내를 보여요", () => {
    const html = renderToStaticMarkup(createElement(HomeTimeline, { records: EMPTY_RECORDS, milestones: [], today: "2026-12-12" }));
    expect(html).toContain("앞으로 잡힌 일정이 없어요");
  });

  it("확대·축소 단추 없이 '오늘'·'전체'만 두고, 군더더기 '타임라인' 제목은 없어요", () => {
    const html = renderToStaticMarkup(
      createElement(HomeTimeline, {
        records: { ...EMPTY_RECORDS, leaves: [leave] },
        milestones: [],
        today: "2026-12-12",
        service: { enlistmentDate: "2026-03-02", dischargeDate: "2027-09-01", progressPercent: 50.4 },
      }),
    );
    expect(html).toMatch(/>오늘<\/button><button[^>]*>전체<\/button>/);
    expect(html).not.toContain('aria-label="축소');
    expect(html).not.toContain('aria-label="확대');
    expect(html).not.toContain(">타임라인<");
  });
});
