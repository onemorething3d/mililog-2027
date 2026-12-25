import { describe, expect, it } from "vitest";
import { EMPTY_RECORDS } from "@/lib/calendar/records";
import { createServiceSettings } from "@/lib/military";
import { BACKUP_FORMAT, backupFileName, countRecords, createBackup, parseBackup, serializeBackup } from "../backup";

const settings = createServiceSettings("2026-01-15", { earlyPromotion: { corporal: 1 } });
const records = {
  ...EMPTY_RECORDS,
  leaves: [
    {
      id: "l1",
      userId: "local",
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-01T00:00:00Z",
      type: "annual" as const,
      status: "planned" as const,
      direction: "used" as const,
      days: 3,
      hours: null,
      startDate: "2026-12-20",
      endDate: "2026-12-22",
      meritConversionId: null,
      reason: null,
      memo: null,
    },
  ],
};

describe("JSON backup", () => {
  it("round-trips settings, prefs and records", () => {
    const backup = createBackup({ settings, prefs: { annualLeaveDays: 22.5, recruitConsolationDays: 4, weekStartsOn: 0 }, records }, "2026-12-10T00:00:00.000Z");
    const parsed = parseBackup(serializeBackup(backup));
    expect(parsed).toEqual({ ok: true, backup });
    expect(backup.format).toBe(BACKUP_FORMAT);
  });

  it("accepts a backup without settings", () => {
    const parsed = parseBackup(serializeBackup(createBackup({ settings: null, prefs: { annualLeaveDays: 24, recruitConsolationDays: 4, weekStartsOn: 0 }, records: EMPTY_RECORDS })));
    expect(parsed.ok && parsed.backup.settings).toBeNull();
  });

  it("rejects non-JSON, other files, newer versions and broken settings", () => {
    expect(parseBackup("{")).toMatchObject({ ok: false });
    expect(parseBackup(JSON.stringify({ hello: 1 }))).toMatchObject({ ok: false, error: "밀리로그 백업 파일이 아니에요." });
    expect(parseBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 99 }))).toMatchObject({ ok: false });
    expect(parseBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 1, settings: { enlistmentDate: "bad" } }))).toMatchObject({
      ok: false,
    });
  });

  it("cleans up malformed parts", () => {
    const parsed = parseBackup(
      JSON.stringify({ format: BACKUP_FORMAT, version: 1, prefs: { annualLeaveDays: -3 }, records: { leaves: [{ no: "id" }], duties: "x" } }),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.backup.prefs.annualLeaveDays).toBe(24);
    expect(countRecords(parsed.backup.records).total).toBe(0);
  });

  it("names files in Korean time", () => {
    expect(backupFileName(new Date("2026-12-09T15:30:00Z"))).toBe("mililog-backup-20261210-0030.json");
  });

  it("counts records per table", () => {
    expect(countRecords(records)).toMatchObject({ leaves: 1, duties: 0, total: 1 });
  });
});
