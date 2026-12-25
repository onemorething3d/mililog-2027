import { describe, expect, it } from "vitest";
import { computeServiceStatus, dischargeDate, formatDDay, hobongOn } from "../service";
import { createServiceSettings } from "../settings";

// 실제 사용자: 2026-02-02 입대 → 일병 2026-05-01, 상병 2026-11-01, 병장 2027-05-01, 전역 2027-08-01
const ENLIST = "2026-02-02";

describe("dischargeDate (전역일)", () => {
  it("is the day before the same date 18 months later", () => {
    expect(dischargeDate("2026-01-15", 18)).toBe("2027-07-14");
    expect(dischargeDate("2026-01-01", 18)).toBe("2027-06-30");
    expect(dischargeDate("2026-12-08", 18)).toBe("2028-06-07");
  });

  it("ends on the last day of the month when the same date does not exist", () => {
    expect(dischargeDate("2025-08-31", 18)).toBe("2027-02-28");
    expect(dischargeDate("2025-08-29", 18)).toBe("2027-02-28");
    expect(dischargeDate("2026-08-31", 18)).toBe("2028-02-29"); // 2028 윤년
    expect(dischargeDate("2026-08-29", 18)).toBe("2028-02-28");
  });

  it("respects a custom service length", () => {
    expect(dischargeDate("2026-01-15", 21)).toBe("2027-10-14");
    expect(dischargeDate("2026-01-15", 20)).toBe("2027-09-14");
  });

  it("is not affected by early promotion", () => {
    const s = createServiceSettings(ENLIST, { earlyPromotion: { corporal: 2, sergeant: 2 } });
    expect(computeServiceStatus(s, "2026-06-01").dischargeDate).toBe("2027-08-01");
  });
});

describe("formatDDay", () => {
  it("formats remaining days", () => {
    expect(formatDDay(216)).toBe("D-216");
    expect(formatDDay(0)).toBe("D-Day");
    expect(formatDDay(-3)).toBe("D+3");
  });
});

describe("hobongOn", () => {
  it("starts at 1 in the promotion month and increases on each 1st", () => {
    expect(hobongOn("2026-09-01", "2026-09-01")).toBe(1);
    expect(hobongOn("2026-09-30", "2026-09-01")).toBe(1);
    expect(hobongOn("2026-10-01", "2026-09-01")).toBe(2);
    expect(hobongOn("2027-02-28", "2026-09-01")).toBe(6);
  });

  it("counts the enlistment month as 이병 1호봉", () => {
    expect(hobongOn("2026-01-31", "2026-01-15")).toBe(1);
    expect(hobongOn("2026-02-01", "2026-01-15")).toBe(2);
  });

  it("never goes below 1", () => {
    expect(hobongOn("2025-12-01", "2026-01-15")).toBe(1);
  });
});

describe("computeServiceStatus", () => {
  const settings = createServiceSettings(ENLIST);

  it("computes a mid-service status (2026-12-10 → 상병 2호봉)", () => {
    const s = computeServiceStatus(settings, "2026-12-10");
    expect(s.phase).toBe("serving");
    expect(s.dischargeDate).toBe("2027-08-01");
    expect(s.totalDays).toBe(546);
    expect(s.daysServed).toBe(312);
    expect(s.daysRemaining).toBe(234);
    expect(s.dDay).toBe("D-234");
    expect(s.progressPercent).toBe(57.14);
    expect(s.rank).toBe("corporal");
    expect(s.rankSince).toBe("2026-11-01");
    expect(s.rankDisplay).toBe("상병 2호봉");
    expect(s.nextPromotion).toMatchObject({ rank: "sergeant", date: "2027-05-01", daysUntil: 142, label: "병장 진급" });
    expect(s.warnings).toEqual([]);
  });

  it("shows 일병 from May and 상병 from November", () => {
    expect(computeServiceStatus(settings, "2026-04-30").rankDisplay).toBe("이병 3호봉");
    expect(computeServiceStatus(settings, "2026-05-01").rankDisplay).toBe("일병 1호봉");
    expect(computeServiceStatus(settings, "2026-10-31").rankDisplay).toBe("일병 6호봉");
    expect(computeServiceStatus(settings, "2026-11-01").rankDisplay).toBe("상병 1호봉");
  });

  it("counts the enlistment day as day 1", () => {
    const s = computeServiceStatus(settings, ENLIST);
    expect(s.daysServed).toBe(1);
    expect(s.rankDisplay).toBe("이병 1호봉");
    expect(s.nextPromotion?.rank).toBe("private_first_class");
  });

  it("reaches 100% on discharge day with D-Day", () => {
    const s = computeServiceStatus(settings, "2027-08-01");
    expect(s.phase).toBe("serving");
    expect(s.progressPercent).toBe(100);
    expect(s.dDay).toBe("D-Day");
    expect(s.rankDisplay).toBe("병장 4호봉");
    expect(s.nextPromotion).toBeNull();
    expect(s.timeline.at(-1)).toMatchObject({ kind: "discharge", status: "current" });
  });

  it("handles before enlistment", () => {
    const s = computeServiceStatus(settings, "2026-01-01");
    expect(s.phase).toBe("before_enlistment");
    expect(s.daysServed).toBe(0);
    expect(s.progressPercent).toBe(0);
    expect(s.rankDisplay).toBe("이병 1호봉");
    expect(s.timeline.map((t) => t.status)).toEqual(["current", "upcoming", "upcoming", "upcoming", "upcoming"]);
  });

  it("handles after discharge", () => {
    const s = computeServiceStatus(settings, "2027-08-07");
    expect(s.phase).toBe("discharged");
    expect(s.dDay).toBe("D+6");
    expect(s.progressPercent).toBe(100);
    expect(s.timeline.every((t) => t.status === "past")).toBe(true);
  });

  it("builds a timeline with the next milestone as current", () => {
    const s = computeServiceStatus(settings, "2026-12-10");
    expect(s.timeline.map((t) => [t.kind, t.date, t.status])).toEqual([
      ["enlistment", "2026-02-02", "past"],
      ["promotion", "2026-05-01", "past"],
      ["promotion", "2026-11-01", "past"],
      ["promotion", "2027-05-01", "current"],
      ["discharge", "2027-08-01", "upcoming"],
    ]);
  });

  it("reflects early promotion in rank and hobong", () => {
    const early = createServiceSettings(ENLIST, { earlyPromotion: { sergeant: 2 } });
    const s = computeServiceStatus(early, "2027-03-10");
    expect(s.rankDisplay).toBe("병장 1호봉");
    const std = computeServiceStatus(settings, "2027-03-10");
    expect(std.rankDisplay).toBe("상병 5호봉");
  });

  it("warns when sergeant promotion falls after discharge", () => {
    const s = computeServiceStatus(
      createServiceSettings(ENLIST, { customPromotionDates: { sergeant: "2027-09-01" } }),
      "2026-12-10",
    );
    expect(s.warnings.some((w) => w.includes("전역일"))).toBe(true);
  });
});
