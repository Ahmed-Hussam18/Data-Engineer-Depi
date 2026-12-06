/**
 * Phase 5 regression tests for the Compare service's pure state assembly:
 * base-100 normalization, raw mode, period slicing, gap preservation,
 * single-source badge computation, and the reset (loading) state used by
 * useCompareSeries so previous results are never retained while a new
 * request (or a mode switch) is running.
 */
import { describe, expect, it } from "vitest";
import {
  assembleCompareSeries,
  resetCompareState,
} from "../../src/application/compareService";
import type { SeriesPoint } from "../../src/domain/calculations";

function points(values: Array<[string, number | null]>): SeriesPoint[] {
  return values.map(([date, value]) => ({ date, value }));
}

describe("resetCompareState", () => {
  it("returns a clean loading state with no retained series or source", () => {
    expect(resetCompareState()).toEqual({
      series: [],
      source: null,
      loading: true,
      error: null,
    });
  });
});

describe("assembleCompareSeries", () => {
  it("normalizes each series to base = 100 on its own first observation", () => {
    const { series } = assembleCompareSeries(
      [
        {
          label: "A",
          source: "demo",
          points: points([
            ["2026-01-01", 50],
            ["2026-01-02", 55],
            ["2026-01-03", null], // gap must survive normalization
            ["2026-01-04", 60],
          ]),
        },
      ],
      365,
      true,
    );

    expect(series[0].points[0].value).toBe(100);
    expect(series[0].points[1].value).toBeCloseTo(110, 10);
    expect(series[0].points[2].value).toBeNull(); // missing stays a gap
    expect(series[0].points[3].value).toBeCloseTo(120, 10);
  });

  it("keeps raw values untouched when normalization is off", () => {
    const { series } = assembleCompareSeries(
      [
        {
          label: "A",
          source: "primary",
          points: points([
            ["2026-01-01", 50],
            ["2026-01-02", 55],
          ]),
        },
      ],
      365,
      false,
    );

    expect(series[0].points.map((p) => p.value)).toEqual([50, 55]);
  });

  it("slices each series to the requested period", () => {
    const { series } = assembleCompareSeries(
      [
        {
          label: "A",
          source: "demo",
          points: points([
            ["2026-01-01", 1],
            ["2026-02-01", 2],
            ["2026-03-01", 3],
            ["2026-04-01", 4],
          ]),
        },
      ],
      30, // roughly the last month
      false,
    );

    // only the last observation falls inside the last 30 days
    expect(series[0].points.map((p) => p.date)).toEqual(["2026-04-01"]);
  });

  it("labels the source only when every selection shares one source", () => {
    const same = assembleCompareSeries(
      [
        { label: "A", source: "demo", points: [] },
        { label: "B", source: "demo", points: [] },
      ],
      365,
      false,
    );
    expect(same.source).toBe("demo");

    const mixed = assembleCompareSeries(
      [
        { label: "A", source: "demo", points: [] },
        { label: "B", source: "primary", points: [] },
      ],
      365,
      false,
    );
    // mixed sources are never presented as one label
    expect(mixed.source).toBeNull();
  });

  it("assigns deterministic colors and preserves labels", () => {
    const { series } = assembleCompareSeries(
      [
        { label: "A", source: "demo", points: [] },
        { label: "B", source: "demo", points: [] },
        { label: "C", source: "demo", points: [] },
      ],
      365,
      false,
    );

    expect(series.map((s) => s.label)).toEqual(["A", "B", "C"]);
    expect(new Set(series.map((s) => s.color)).size).toBe(3);
  });
});
