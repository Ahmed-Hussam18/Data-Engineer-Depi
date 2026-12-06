/**
 * Tests for the relative-time helper used by the Overview "Pipeline Update"
 * KPI (added with the reference-design rebuild).
 */
import { describe, expect, it } from "vitest";
import { formatRelativeTime } from "../../src/domain/format";

const NOW = new Date("2026-12-04T12:00:00Z");

describe("formatRelativeTime", () => {
  it("formats minutes, hours and days as compact relative labels", () => {
    expect(formatRelativeTime("2026-12-04T11:58:00Z", NOW)).toBe("2m ago");
    expect(formatRelativeTime("2026-12-04T10:00:00Z", NOW)).toBe("2h ago");
    expect(formatRelativeTime("2026-12-02T12:00:00Z", NOW)).toBe("2d ago");
  });

  it("returns 'just now' for very recent timestamps and future drift", () => {
    expect(formatRelativeTime("2026-12-04T11:59:40Z", NOW)).toBe("just now");
    // a slightly future timestamp (clock skew) is never shown as negative
    expect(formatRelativeTime("2026-12-04T12:00:30Z", NOW)).toBe("just now");
  });

  it("falls back to the absolute date beyond one week", () => {
    expect(formatRelativeTime("2026-11-20T12:00:00Z", NOW)).toBe("20 Nov 2026");
  });

  it("returns N/A for missing or unparseable input", () => {
    expect(formatRelativeTime(null, NOW)).toBe("N/A");
    expect(formatRelativeTime(undefined, NOW)).toBe("N/A");
    expect(formatRelativeTime("not-a-date", NOW)).toBe("N/A");
  });
});
