import { describe, expect, it } from "vitest";
import { SWIPE_MIN_DISTANCE, swipeMonthDelta } from "../swipe";

describe("swipeMonthDelta", () => {
  it("왼쪽으로 밀면 다음 달", () => {
    expect(swipeMonthDelta(-80, 5)).toBe(1);
  });
  it("오른쪽으로 밀면 이전 달", () => {
    expect(swipeMonthDelta(80, -5)).toBe(-1);
  });
  it("임계치보다 짧으면 넘기지 않아요", () => {
    expect(swipeMonthDelta(-(SWIPE_MIN_DISTANCE - 1), 0)).toBe(0);
    expect(swipeMonthDelta(SWIPE_MIN_DISTANCE, 0)).toBe(-1);
  });
  it("세로 이동이 크면(스크롤) 넘기지 않아요", () => {
    expect(swipeMonthDelta(-60, 50)).toBe(0);
    expect(swipeMonthDelta(70, -200)).toBe(0);
  });
  it("대각선은 가로가 충분히 우세할 때만", () => {
    expect(swipeMonthDelta(-90, 59)).toBe(1);
    expect(swipeMonthDelta(-90, 61)).toBe(0);
  });
  it("탭(이동 없음)과 잘못된 값은 0", () => {
    expect(swipeMonthDelta(0, 0)).toBe(0);
    expect(swipeMonthDelta(Number.NaN, 0)).toBe(0);
  });
  it("임계치를 바꿀 수 있어요", () => {
    expect(swipeMonthDelta(-30, 0, 20)).toBe(1);
  });
});
