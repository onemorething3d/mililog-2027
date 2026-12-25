import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EMPTY_RECORDS } from "@/lib/calendar/records";
import { createServiceSettings } from "@/lib/military";
import { EXAM_RANKS } from "@/lib/tracker";
import { ExamsView } from "../ExamsPage";

describe("ExamsView", () => {
  it("진급 대상 계급 탭에 상병과 병장만 표시해요", () => {
    expect(EXAM_RANKS).toEqual(["corporal", "sergeant"]);

    // 입대 직후(이병)여도 일병 진급 탭 없이 상병 진급이 기본 선택돼요.
    const html = renderToStaticMarkup(
      createElement(ExamsView, {
        records: EMPTY_RECORDS,
        settings: createServiceSettings("2026-06-01"),
        today: "2026-06-15",
      }),
    );

    expect(html).toContain("상병 진급");
    expect(html).toContain("병장 진급");
    expect(html).not.toContain("일병 진급");
    expect(html).not.toContain("이병 → 일병은 자동진급이에요.");
    expect(html).toContain("평가 항목");
  });
});
