import { describe, expect, it } from "vitest";
import { createServiceSettings } from "@/lib/military";
import { parseStoredSettings, profileRowToPrefs, profileRowToSettings, settingsToProfileRow } from "../serialize";
import { recordToRow, rowToRecord } from "../record-rows";
import { parseSyncMeta } from "../sync-meta";

describe("parseStoredSettings", () => {
  it("round-trips settings through JSON", () => {
    const s = createServiceSettings("2026-01-15", {
      earlyPromotion: { corporal: 1 },
      customPromotionDates: { sergeant: "2027-02-01" },
    });
    expect(parseStoredSettings(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });

  it("fills defaults for older/partial data", () => {
    expect(parseStoredSettings({ enlistmentDate: "2026-01-15" })).toEqual(createServiceSettings("2026-01-15"));
  });

  it("drops invalid fields and rejects invalid settings", () => {
    expect(parseStoredSettings(null)).toBeNull();
    expect(parseStoredSettings({ enlistmentDate: "2026-02-31" })).toBeNull();
    expect(parseStoredSettings({ enlistmentDate: "2026-01-15", serviceMonths: 5 })).toBeNull();
    const s = parseStoredSettings({
      enlistmentDate: "2026-01-15",
      earlyPromotion: { corporal: "2", sergeant: 0, unknown: 1 },
      customPromotionDates: { corporal: "bad" },
    });
    expect(s?.earlyPromotion).toEqual({});
    expect(s?.customPromotionDates).toEqual({});
  });
});

describe("Supabase row mapping", () => {
  it("maps settings to a row and back", () => {
    const s = createServiceSettings("2026-01-15", { serviceMonths: 18, earlyPromotion: { sergeant: 2 } });
    const row = settingsToProfileRow("user-1", s);
    expect(row).toMatchObject({ user_id: "user-1", enlistment_date: "2026-01-15", service_months: 18 });
    expect(profileRowToSettings(row)).toEqual(s);
  });

  it("always sends recurrence_exdates as an array for calendarEvents", () => {
    expect(recordToRow("calendarEvents", { id: "e1" }).recurrence_exdates).toEqual([]);
    expect(recordToRow("calendarEvents", { id: "e2", exdates: undefined }).recurrence_exdates).toEqual([]);
    expect(recordToRow("calendarEvents", { id: "e3", exdates: null }).recurrence_exdates).toEqual([]);
    expect(recordToRow("calendarEvents", { id: "e4", exdates: ["2026-05-01T00:00:00Z"] }).recurrence_exdates).toEqual([
      "2026-05-01T00:00:00Z",
    ]);
  });

  it("round-trips leave grantId through memo without sending a grant_id column", () => {
    const row = recordToRow("leaves", { id: "u1", grantId: "g-1", memo: "메모" });
    expect(row).not.toHaveProperty("grant_id");
    expect(rowToRecord("leaves", row)).toMatchObject({ id: "u1", grantId: "g-1", memo: "메모" });
  });
});

describe("service_profiles prefs (0003)", () => {
  const s = createServiceSettings("2026-01-15");

  it("writes annual_leave_days only when prefs are given", () => {
    expect(settingsToProfileRow("u", s)).not.toHaveProperty("annual_leave_days");
    expect(settingsToProfileRow("u", s, { annualLeaveDays: 22.5, recruitConsolationDays: 4, weekStartsOn: 0 }).annual_leave_days).toBe(22.5);
  });

  it("reads numeric strings and treats a missing column as unknown", () => {
    const row = settingsToProfileRow("u", s);
    expect(profileRowToPrefs({ ...row, annual_leave_days: "20.5" })).toEqual({ annualLeaveDays: 20.5, recruitConsolationDays: 4, weekStartsOn: 0 });
    expect(profileRowToPrefs({ ...row, annual_leave_days: 30 })).toEqual({ annualLeaveDays: 30, recruitConsolationDays: 4, weekStartsOn: 0 });
    expect(profileRowToPrefs(row)).toBeNull();
    expect(profileRowToPrefs({ ...row, annual_leave_days: null })).toBeNull();
  });

  it("syncs the week start and falls back to the local value when the column is missing", () => {
    const local = { annualLeaveDays: 24, recruitConsolationDays: 4, weekStartsOn: 1 as const };
    expect(settingsToProfileRow("u", s, local).week_starts_on).toBe(1);
    const row = settingsToProfileRow("u", s);
    expect(profileRowToPrefs({ ...row, annual_leave_days: 24, week_starts_on: 1 })).toEqual({ annualLeaveDays: 24, recruitConsolationDays: 4, weekStartsOn: 1 });
    expect(profileRowToPrefs({ ...row, annual_leave_days: 20 }, local)).toEqual({ annualLeaveDays: 20, recruitConsolationDays: 4, weekStartsOn: 1 });
    expect(profileRowToPrefs({ ...row, annual_leave_days: 20, week_starts_on: 7 }, local)).toEqual({ annualLeaveDays: 20, recruitConsolationDays: 4, weekStartsOn: 1 });
  });
});

describe("parseSyncMeta", () => {
  it("fills defaults and drops junk", () => {
    expect(parseSyncMeta(null)).toMatchObject({ userId: null, lastSyncedAt: null, restorePending: false });
    const m = parseSyncMeta({ userId: "u1", lastSyncedAt: "2026-12-10T00:00:00Z", pendingRemovals: { duties: ["a", 3], leaves: "x" }, restorePending: true });
    expect(m.userId).toBe("u1");
    expect(m.pendingRemovals.duties).toEqual(["a"]);
    expect(m.pendingRemovals.leaves).toEqual([]);
    expect(m.restorePending).toBe(true);
  });
});
