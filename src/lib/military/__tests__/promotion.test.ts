import { describe, expect, it } from "vitest";
import {
  buildPromotionSchedule,
  cumulativeMonthsUntil,
  promotionCountStart,
  rankOn,
  simulateEarlyPromotion,
  standardPromotionDate,
} from "../promotion";
import { createServiceSettings, validateServiceSettings } from "../settings";

// 15일 입대라 그 달은 빼고 2026-01부터 세요 → 일병 03-01, 상병 09-01, 병장 2027-03-01
const ENLIST = "2025-12-15";
const dates = (s: ReturnType<typeof buildPromotionSchedule>) => s.entries.map((e) => e.date);

describe("standard promotion schedule (육군 18개월: 2·6·6·4)", () => {
  const settings = createServiceSettings(ENLIST);

  it("uses cumulative months 2/8/14", () => {
    expect(cumulativeMonthsUntil("private_first_class", settings)).toBe(2);
    expect(cumulativeMonthsUntil("corporal", settings)).toBe(8);
    expect(cumulativeMonthsUntil("sergeant", settings)).toBe(14);
  });

  it("promotes on the 1st of the month, not counting a partial enlistment month", () => {
    expect(standardPromotionDate("private_first_class", settings)).toBe("2026-03-01");
    expect(standardPromotionDate("corporal", settings)).toBe("2026-09-01");
    expect(standardPromotionDate("sergeant", settings)).toBe("2027-03-01");
  });

  it("matches the real user (2026-02-02 입대 → 일병 5월, 상병 11월)", () => {
    expect(promotionCountStart("2026-02-02")).toBe("2026-03-01");
    expect(dates(buildPromotionSchedule(createServiceSettings("2026-02-02")))).toEqual([
      "2026-05-01",
      "2026-11-01",
      "2027-05-01",
    ]);
  });

  it("counts the enlistment month only when enlisted on the 1st", () => {
    expect(promotionCountStart("2026-02-01")).toBe("2026-02-01");
    expect(dates(buildPromotionSchedule(createServiceSettings("2026-02-01")))).toEqual([
      "2026-04-01",
      "2026-10-01",
      "2027-04-01",
    ]);
    expect(dates(buildPromotionSchedule(createServiceSettings("2026-01-31")))).toEqual([
      "2026-04-01",
      "2026-10-01",
      "2027-04-01",
    ]);
  });

  it("rolls over the year", () => {
    expect(dates(buildPromotionSchedule(createServiceSettings("2026-12-08")))).toEqual([
      "2027-03-01",
      "2027-09-01",
      "2028-03-01",
    ]);
  });

  it("marks every entry as standard with no warnings", () => {
    const schedule = buildPromotionSchedule(settings);
    expect(schedule.warnings).toEqual([]);
    for (const e of schedule.entries) {
      expect(e.source).toBe("standard");
      expect(e.daysEarlier).toBe(0);
      expect(e.date).toBe(e.standardDate);
    }
  });

  it("supports custom rank lengths", () => {
    const s = createServiceSettings(ENLIST, { serviceMonths: 21, rankMonths: { private: 3, private_first_class: 7, corporal: 7 } });
    expect(dates(buildPromotionSchedule(s))).toEqual(["2026-04-01", "2026-11-01", "2027-06-01"]);
  });
});

describe("조기진급 (진급단축)", () => {
  it("shortens corporal by 1 month and sergeant by 2 months independently", () => {
    const s = createServiceSettings(ENLIST, { earlyPromotion: { corporal: 1, sergeant: 2 } });
    const schedule = buildPromotionSchedule(s);
    expect(dates(schedule)).toEqual(["2026-03-01", "2026-08-01", "2027-01-01"]);
    const [pfc, cpl, sgt] = schedule.entries;
    expect(pfc.source).toBe("standard");
    expect(cpl).toMatchObject({ source: "early", monthsShortened: 1, daysEarlier: 31 });
    expect(sgt).toMatchObject({ source: "early", monthsShortened: 2, daysEarlier: 59 });
    expect(schedule.warnings).toEqual([]);
  });

  it("does not cascade: shortening corporal keeps the standard sergeant date", () => {
    const s = createServiceSettings(ENLIST, { earlyPromotion: { corporal: 2 } });
    expect(dates(buildPromotionSchedule(s))).toEqual(["2026-03-01", "2026-07-01", "2027-03-01"]);
  });

  it("clamps shortening to 0..2 months", () => {
    const s = createServiceSettings(ENLIST, { earlyPromotion: { sergeant: 5, corporal: -3 } });
    const [, cpl, sgt] = buildPromotionSchedule(s).entries;
    expect(cpl.date).toBe("2026-09-01");
    expect(sgt.monthsShortened).toBe(2);
    expect(sgt.date).toBe("2027-01-01");
  });

  it("keeps at least one month in the previous rank and warns", () => {
    // 이병은 2개월뿐이라 일병을 2개월 줄이면 세기 시작한 달 1일이 돼요 → 1개월만 적용
    const s = createServiceSettings(ENLIST, { earlyPromotion: { private_first_class: 2 } });
    const schedule = buildPromotionSchedule(s);
    expect(schedule.entries[0]).toMatchObject({ date: "2026-02-01", monthsShortened: 1, source: "early" });
    expect(schedule.warnings).toHaveLength(1);
    expect(schedule.warnings[0]).toContain("1개월만");
  });

  it("limits shortening when ranks are only one month long", () => {
    const s = createServiceSettings(ENLIST, {
      rankMonths: { private: 2, private_first_class: 1, corporal: 6 },
      earlyPromotion: { corporal: 2 },
    });
    const [pfc, cpl] = buildPromotionSchedule(s).entries;
    expect(pfc.date).toBe("2026-03-01");
    // 일병 최소 1개월 → 상병은 2026-04-01 보다 빠를 수 없어요 (기본도 04-01)
    expect(cpl).toMatchObject({ date: "2026-04-01", monthsShortened: 0, source: "standard" });
  });
});

describe("직접 지정 진급일", () => {
  it("uses a custom date over the computed one", () => {
    const s = createServiceSettings(ENLIST, {
      earlyPromotion: { sergeant: 1 },
      customPromotionDates: { sergeant: "2027-02-15" },
    });
    const sgt = buildPromotionSchedule(s).entries[2];
    expect(sgt).toMatchObject({ date: "2027-02-15", source: "custom", monthsShortened: 0, daysEarlier: 14 });
  });

  it("allows a custom date later than standard (진급 누락)", () => {
    const s = createServiceSettings(ENLIST, { customPromotionDates: { corporal: "2026-10-01" } });
    const cpl = buildPromotionSchedule(s).entries[1];
    expect(cpl.daysEarlier).toBe(-30);
  });

  it("ignores a custom date that is not after the previous promotion", () => {
    const s = createServiceSettings(ENLIST, { customPromotionDates: { corporal: "2026-02-15" } });
    const schedule = buildPromotionSchedule(s);
    expect(schedule.entries[1]).toMatchObject({ date: "2026-09-01", source: "standard" });
    expect(schedule.warnings[0]).toContain("무시");
  });

  it("pushes later ranks after a delayed custom promotion", () => {
    const s = createServiceSettings(ENLIST, { customPromotionDates: { private_first_class: "2026-10-01" } });
    const schedule = buildPromotionSchedule(s);
    expect(dates(schedule)).toEqual(["2026-10-01", "2026-11-01", "2027-03-01"]);
    expect(schedule.warnings).toHaveLength(1);
  });
});

describe("rankOn", () => {
  const s = createServiceSettings(ENLIST);
  it("returns the rank held on a date", () => {
    expect(rankOn("2025-12-15", s)).toEqual({ rank: "private", since: "2025-12-15" });
    expect(rankOn("2026-02-28", s).rank).toBe("private");
    expect(rankOn("2026-03-01", s)).toEqual({ rank: "private_first_class", since: "2026-03-01" });
    expect(rankOn("2026-12-10", s).rank).toBe("corporal");
    expect(rankOn("2027-06-14", s).rank).toBe("sergeant");
  });
});

describe("simulateEarlyPromotion", () => {
  it("builds a 3x3 matrix of corporal/sergeant shortening", () => {
    const scenarios = simulateEarlyPromotion(createServiceSettings(ENLIST, { customPromotionDates: { sergeant: "2027-02-10" } }));
    expect(scenarios).toHaveLength(9);
    expect(scenarios[0]).toMatchObject({ label: "기본", sergeantDaysEarlier: 0 });
    const best = scenarios.find((s) => s.earlyPromotion.corporal === 2 && s.earlyPromotion.sergeant === 2)!;
    expect(best.label).toBe("상병 -2개월 · 병장 -2개월");
    expect(best.sergeantDaysEarlier).toBe(59);
    expect(dates(best.schedule)).toEqual(["2026-03-01", "2026-07-01", "2027-01-01"]);
  });
});

describe("validateServiceSettings", () => {
  it("accepts defaults", () => {
    expect(validateServiceSettings(createServiceSettings(ENLIST)).ok).toBe(true);
  });

  it("rejects bad input", () => {
    const result = validateServiceSettings(
      createServiceSettings("2026-02-30", {
        serviceMonths: 10,
        rankMonths: { private: 0, private_first_class: 6, corporal: 6 },
        earlyPromotion: { sergeant: 3 },
        customPromotionDates: { corporal: "nope" },
      }),
    );
    expect(result.ok).toBe(false);
    expect(result.errors).toHaveLength(5);
  });
});
