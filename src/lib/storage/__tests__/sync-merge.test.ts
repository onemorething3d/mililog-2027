import { describe, expect, it } from "vitest";
import { EMPTY_RECORDS, type MililogRecords } from "@/lib/calendar/records";
import type { Duty } from "@/lib/domain/types";
import { createServiceSettings } from "@/lib/military";
import { mergeProfile, mergeRecords, timeOf, type MergeContext } from "../sync-merge";
import { emptyRemovals } from "../sync-meta";

const duty = (id: string, updatedAt: string, title = "불침번", userId = "local"): Duty => ({
  id,
  userId,
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt,
  kind: "duty",
  title,
  startAt: "2026-12-01T22:00:00+09:00",
  endAt: null,
  minutes: null,
  location: null,
  memo: null,
});

const recs = (duties: Duty[]): MililogRecords => ({ ...EMPTY_RECORDS, duties });

const ctx = (patch: Partial<MergeContext> = {}): MergeContext => ({
  userId: "u1",
  lastUserId: "u1",
  lastSyncedAt: "2026-12-05T00:00:00.000Z",
  mode: "merge",
  ...patch,
});

describe("timeOf", () => {
  it("compares server and client timestamp formats", () => {
    expect(timeOf("2026-12-05T00:00:00.123456+00:00")).toBeGreaterThan(timeOf("2026-12-05T00:00:00.000Z"));
    expect(timeOf(null)).toBe(Number.NEGATIVE_INFINITY);
    expect(timeOf("nope")).toBe(Number.NEGATIVE_INFINITY);
  });
});

describe("mergeRecords", () => {
  it("first login uploads every local record and keeps remote ones", () => {
    const local = recs([duty("a", "2026-11-01T00:00:00Z")]);
    const remote = recs([duty("b", "2026-11-02T00:00:00Z", "당직", "u1")]);
    const m = mergeRecords(local, remote, ctx({ lastUserId: null, lastSyncedAt: null }));
    expect(m.records.duties.map((d) => d.id)).toEqual(["a", "b"]);
    expect(m.upload.duties.map((d) => d.id)).toEqual(["a"]);
    expect(m.upload.duties[0].userId).toBe("u1");
    expect(m.records.duties[0].userId).toBe("u1");
  });

  it("newer side wins when both have the record", () => {
    const local = recs([duty("a", "2026-12-06T00:00:00Z", "로컬 수정"), duty("b", "2026-12-01T00:00:00Z", "옛 값")]);
    const remote = recs([duty("a", "2026-12-04T00:00:00Z", "서버", "u1"), duty("b", "2026-12-06T00:00:00Z", "서버 수정", "u1")]);
    const m = mergeRecords(local, remote, ctx());
    expect(m.records.duties.map((d) => d.title)).toEqual(["로컬 수정", "서버 수정"]);
    expect(m.upload.duties.map((d) => d.id)).toEqual(["a"]);
  });

  it("drops local-only records older than the last sync (deleted elsewhere) and uploads newer ones", () => {
    const local = recs([duty("old", "2026-12-01T00:00:00Z"), duty("new", "2026-12-06T00:00:00Z")]);
    const m = mergeRecords(local, recs([]), ctx());
    expect(m.records.duties.map((d) => d.id)).toEqual(["new"]);
    expect(m.upload.duties.map((d) => d.id)).toEqual(["new"]);
  });

  it("applies pending removals to the server", () => {
    const remote = recs([duty("gone", "2026-12-01T00:00:00Z", "x", "u1"), duty("keep", "2026-12-01T00:00:00Z", "y", "u1")]);
    const pending = { ...emptyRemovals(), duties: ["gone"] };
    const m = mergeRecords(recs([]), remote, ctx(), pending);
    expect(m.records.duties.map((d) => d.id)).toEqual(["keep"]);
    expect(m.removeRemote.duties).toEqual(["gone"]);
  });

  it("replaces local data with the account's data when the device belonged to another account", () => {
    const local = recs([duty("mine", "2026-12-09T00:00:00Z")]);
    const remote = recs([duty("theirs", "2026-12-01T00:00:00Z", "x", "u1")]);
    const m = mergeRecords(local, remote, ctx({ lastUserId: "other" }));
    expect(m.records.duties.map((d) => d.id)).toEqual(["theirs"]);
    expect(m.upload.duties).toEqual([]);
    expect(m.removeRemote.duties).toEqual([]);
  });

  it("prefer-local (after restore) makes the server match local", () => {
    const local = recs([duty("a", "2026-01-01T00:00:00Z")]);
    const remote = recs([duty("a", "2026-12-09T00:00:00Z", "서버", "u1"), duty("b", "2026-12-09T00:00:00Z", "x", "u1")]);
    const m = mergeRecords(local, remote, ctx({ mode: "prefer-local", lastUserId: "other" }));
    expect(m.records.duties.map((d) => [d.id, d.title])).toEqual([["a", "불침번"]]);
    expect(m.upload.duties.map((d) => d.id)).toEqual(["a"]);
    expect(m.removeRemote.duties).toEqual(["b"]);
  });
});

describe("mergeProfile", () => {
  const a = createServiceSettings("2026-01-15");
  const b = createServiceSettings("2026-03-02");
  const prefs = { annualLeaveDays: 24, recruitConsolationDays: 4, weekStartsOn: 0 as const };

  it("uploads local settings when the server has none", () => {
    expect(mergeProfile({ settings: a, prefs, updatedAt: null }, null, ctx())).toEqual({ settings: a, prefs, push: true });
    expect(mergeProfile({ settings: null, prefs, updatedAt: null }, null, ctx()).push).toBe(false);
  });

  it("takes the server profile (with its annual leave days) when it is newer", () => {
    const m = mergeProfile(
      { settings: a, prefs, updatedAt: "2026-12-01T00:00:00Z" },
      { settings: b, prefs: { annualLeaveDays: 20, recruitConsolationDays: 4, weekStartsOn: 0 as const }, updatedAt: "2026-12-02T00:00:00Z" },
      ctx(),
    );
    expect(m).toEqual({ settings: b, prefs: { annualLeaveDays: 20, recruitConsolationDays: 4, weekStartsOn: 0 as const }, push: false });
  });

  it("keeps local prefs when the server has no annual_leave_days column yet", () => {
    const m = mergeProfile({ settings: null, prefs: { annualLeaveDays: 22, recruitConsolationDays: 4, weekStartsOn: 0 as const }, updatedAt: null }, { settings: b, prefs: null, updatedAt: null }, ctx());
    expect(m.prefs).toEqual({ annualLeaveDays: 22, recruitConsolationDays: 4, weekStartsOn: 0 as const });
    expect(m.settings).toEqual(b);
  });

  it("pushes local changes made after the server's", () => {
    const m = mergeProfile(
      { settings: a, prefs: { annualLeaveDays: 21, recruitConsolationDays: 4, weekStartsOn: 0 as const }, updatedAt: "2026-12-03T00:00:00Z" },
      { settings: b, prefs: { annualLeaveDays: 20, recruitConsolationDays: 4, weekStartsOn: 0 as const }, updatedAt: "2026-12-02T00:00:00Z" },
      ctx(),
    );
    expect(m).toEqual({ settings: a, prefs: { annualLeaveDays: 21, recruitConsolationDays: 4, weekStartsOn: 0 as const }, push: true });
  });

  it("never pushes another account's settings, but restore does", () => {
    const local = { settings: a, prefs, updatedAt: "2026-12-09T00:00:00Z" };
    const remote = { settings: b, prefs: { annualLeaveDays: 24, recruitConsolationDays: 4, weekStartsOn: 0 as const }, updatedAt: "2026-12-01T00:00:00Z" };
    expect(mergeProfile(local, remote, ctx({ lastUserId: "other" })).settings).toEqual(b);
    expect(mergeProfile(local, remote, ctx({ lastUserId: "other", mode: "prefer-local" }))).toEqual({ settings: a, prefs, push: true });
  });
});
