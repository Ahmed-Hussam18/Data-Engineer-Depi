import { describe, expect, it } from "vitest";
import {
  addDays,
  decimalToNumber,
  hasRecentPrice,
  isUsableValue,
  mean,
  normalizeBase100,
  pctChangeOver,
  sliceLastDays,
} from "../../src/domain/calculations";

describe("normalizeBase100", () => {
  it("sets the first non-null value to 100", () => {
    const [result] = normalizeBase100([
      {
        label: "s",
        points: [
          { date: "2026-01-01", value: null },
          { date: "2026-01-02", value: 50 },
          { date: "2026-01-03", value: 75 },
        ],
      },
    ]);
    expect(result.points[0].value).toBeNull();
    expect(result.points[1].value).toBe(100);
    expect(result.points[2].value).toBe(150);
  });

  it("keeps a legitimate zero base as unusable rather than Infinity", () => {
    const [result] = normalizeBase100([
      {
        label: "s",
        points: [
          { date: "2026-01-01", value: 0 },
          { date: "2026-01-02", value: 5 },
        ],
      },
    ]);
    expect(result.points.every((p) => p.value === null)).toBe(true);
  });

  it("returns all-null points for a series without observations", () => {
    const [result] = normalizeBase100([
      { label: "s", points: [{ date: "2026-01-01", value: null }] },
    ]);
    expect(result.points[0].value).toBeNull();
  });
});

describe("sliceLastDays", () => {
  it("keeps only the trailing window", () => {
    const points = [
      { date: "2026-01-01", value: 1 },
      { date: "2026-01-02", value: 2 },
      { date: "2026-01-03", value: 3 },
    ];
    expect(sliceLastDays(points, 2)).toEqual([
      { date: "2026-01-02", value: 2 },
      { date: "2026-01-03", value: 3 },
    ]);
  });
});

describe("pctChangeOver", () => {
  it("returns null with fewer than two observations (never 0)", () => {
    expect(pctChangeOver([{ date: "2026-01-01", value: 5 }])).toBeNull();
    expect(pctChangeOver([])).toBeNull();
  });

  it("skips null gaps and uses first/last non-null values", () => {
    expect(
      pctChangeOver([
        { date: "2026-01-01", value: 100 },
        { date: "2026-01-02", value: null },
        { date: "2026-01-03", value: 110 },
      ]),
    ).toBeCloseTo(10);
  });
});

describe("missing-value rules", () => {
  it("treats 0 as a usable value", () => {
    expect(isUsableValue(0)).toBe(true);
    expect(isUsableValue(null)).toBe(false);
  });

  it("converts backend Decimal strings with Number()", () => {
    expect(decimalToNumber("61.3")).toBeCloseTo(61.3);
    expect(decimalToNumber(null)).toBeNull();
  });

  it("formats a legitimate zero as 0 and missing as N/A", async () => {
    const { formatValue } = await import("../../src/domain/format");
    expect(formatValue(0)).toBe("0.00");
    expect(formatValue(null)).toBe("N/A");
  });
});

describe("hasRecentPrice", () => {
  it("is true within the window and false beyond it", () => {
    expect(hasRecentPrice("2026-12-01", "2026-12-04")).toBe(true);
    expect(hasRecentPrice("2026-11-20", "2026-12-04")).toBe(false);
    expect(hasRecentPrice(null, "2026-12-04")).toBe(false);
  });
});

describe("addDays / mean", () => {
  it("crosses months safely (UTC)", () => {
    expect(addDays("2026-01-01", -5)).toBe("2025-12-27");
  });

  it("averages only non-null values", () => {
    expect(mean([2, null, 4])).toBe(3);
    expect(mean([null, null])).toBeNull();
  });
});
