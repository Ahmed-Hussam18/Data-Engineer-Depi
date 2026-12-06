/**
 * Compare & Analyze service (application layer).
 *
 * Assembles comparable series from the active mode's repository — product
 * histories, FX/gold rates and economic indicators — and applies the
 * domain normalization (base = 100) OUTSIDE presentation components.
 * The UI receives ready-to-render series.
 */
import { useEffect, useRef, useState } from "react";
import { normalizeBase100, sliceLastDays, type SeriesPoint } from "../domain/calculations";
import type { DataSourceLabel, FxGoldPoint } from "../domain/models";
import { getRepository } from "./useRepositoryData";
import { useDataMode } from "./DataModeContext";

export type CompareSelection =
  | { kind: "product"; id: string; label: string }
  | { kind: "fx"; code: string; karat: number | null; label: string }
  | { kind: "indicator"; seriesKey: string; label: string };

export interface CompareSeries {
  label: string;
  color: string;
  points: SeriesPoint[];
}

export const COMPARE_COLORS = [
  "var(--viz-1)",
  "var(--viz-3)",
  "var(--viz-4)",
  "var(--viz-5)",
];

export const MAX_COMPARE_SERIES = 4;

/** Preferred currency order; any further codes follow alphabetically. */
const FX_CURRENCY_ORDER = ["USD", "EUR"];

/**
 * Derive the selectable FX/gold options STRICTLY from the rows the active
 * repository returned — a series absent from the response gets no option.
 * Deterministic order: preferred currencies first (then alphabetical), then
 * gold karats descending (24, 21, 18). Works identically for the live API
 * response and the demo dataset; the caller decides which rows to pass, and
 * live and demo rows are never combined.
 */
export function deriveFxOptions(rows: FxGoldPoint[]): CompareSelection[] {
  const currencies = new Set<string>();
  const gold = new Map<string, { code: string; karat: number }>();
  for (const row of rows) {
    if (row.kind === "currency") {
      currencies.add(row.code);
    } else if (row.kind === "gold" && row.karat !== null) {
      gold.set(`${row.code}:${row.karat}`, { code: row.code, karat: row.karat });
    }
  }
  const sortedCurrencies = [
    ...FX_CURRENCY_ORDER.filter((code) => currencies.has(code)),
    ...[...currencies]
      .filter((code) => !FX_CURRENCY_ORDER.includes(code))
      .sort(),
  ];
  const options: CompareSelection[] = sortedCurrencies.map((code) => ({
    kind: "fx",
    code,
    karat: null,
    label: `${code} / EGP`,
  }));
  const karats = [...gold.values()].sort((a, b) => b.karat - a.karat);
  for (const { code, karat } of karats) {
    options.push({
      kind: "fx",
      code,
      karat,
      label: `Gold ${karat}k (EGP/g)`,
    });
  }
  return options;
}

/**
 * Drop FX selections whose series is absent from the currently available
 * options (e.g. after a mode switch), while never touching product or
 * indicator selections. Selections are compared structurally, matching the
 * page's selection handling.
 */
export function pruneUnavailableSelections(
  selections: CompareSelection[],
  available: CompareSelection[],
): CompareSelection[] {
  const keys = new Set(available.map((s) => JSON.stringify(s)));
  return selections.filter(
    (s) => s.kind !== "fx" || keys.has(JSON.stringify(s)),
  );
}

interface CompareState {
  series: CompareSeries[];
  source: DataSourceLabel | null;
  loading: boolean;
  error: string | null;
}

/** State while a comparison request is running: no retained data. */
export function resetCompareState(): CompareState {
  return { series: [], source: null, loading: true, error: null };
}

/**
 * Pure assembly of the final comparison state from the raw per-selection
 * series: slice to the period, normalize (base = 100) when asked, assign
 * deterministic colors, and compute the shared source label (a single value
 * only when every selection came from the same source — never mixing).
 */
export function assembleCompareSeries(
  rawSeries: { label: string; points: SeriesPoint[]; source: DataSourceLabel | null }[],
  periodDays: number,
  normalize: boolean,
): { series: CompareSeries[]; source: DataSourceLabel | null } {
  const distinctSources = [...new Set(rawSeries.map((s) => s.source))];
  const badgeSource = distinctSources.length === 1 ? distinctSources[0] : null;
  const sliced = rawSeries.map((s) => ({
    label: s.label,
    points: sliceLastDays(s.points, periodDays),
  }));
  const finalSeries = normalize
    ? normalizeBase100(sliced)
    : sliced.map((s) => ({ label: s.label, points: s.points }));
  return {
    series: finalSeries.map((s, i) => ({
      ...s,
      color: COMPARE_COLORS[i % COMPARE_COLORS.length],
    })),
    source: badgeSource,
  };
}

/**
 * Fetch the raw series for the current selections from the active
 * repository, slice to the period, and normalize (base = 100) when asked.
 * Live and Demo data never mix: one repository instance serves the whole
 * comparison.
 */
export function useCompareSeries(
  selections: CompareSelection[],
  periodDays: number,
  normalize: boolean,
): CompareState {
  const { mode } = useDataMode();
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const [state, setState] = useState<CompareState>(resetCompareState);

  useEffect(() => {
    if (selections.length === 0) {
      setState({ series: [], source: null, loading: false, error: null });
      return;
    }
    const repository = getRepository(mode);
    const startedMode = mode; // responses are tagged with the starting mode
    let cancelled = false;
    // A new request fully resets the state: series/source from the previous
    // request (or the previous MODE) are never retained while loading.
    setState(resetCompareState());

    const loaders = selections.map(async (selection) => {
      const points: SeriesPoint[] = [];
      let seriesSource: DataSourceLabel | null = null;
      if (selection.kind === "product") {
        const result = await repository.getProductHistory(selection.id);
        seriesSource = result.source;
        for (const row of result.data) {
          points.push({ date: row.price_date, value: row.price });
        }
      } else if (selection.kind === "fx") {
        const result = await repository.getFxGoldDaily();
        seriesSource = result.source;
        for (const row of result.data) {
          if (
            row.code === selection.code &&
            (row.karat ?? null) === (selection.karat ?? null) &&
            row.kind === (selection.karat === null ? "currency" : "gold")
          ) {
            points.push({ date: row.rate_date, value: row.rate });
          }
        }
      } else {
        const result = await repository.getIndicators();
        seriesSource = result.source;
        const series = result.data.find(
          (s) => `${s.source}|${s.indicator_code}|${s.country}` === selection.seriesKey,
        );
        if (series) {
          for (const o of series.observations) {
            const numeric = o.value === null ? null : Number(o.value);
            points.push({
              date: o.period_date,
              value: numeric !== null && Number.isFinite(numeric) ? numeric : null,
            });
          }
        }
      }
      return { label: selection.label, points, source: seriesSource };
    });

    Promise.all(loaders)
      .then((rawSeries) => {
        // stale protection (two independent guards): the effect cleanup
        // cancels outdated runs, AND a response started for another mode is
        // dropped even if cancellation was missed — previous-mode series can
        // never overwrite the currently selected mode's state.
        if (cancelled || startedMode !== modeRef.current) return;
        setState({
          ...assembleCompareSeries(rawSeries, periodDays, normalize),
          loading: false,
          error: null,
        });
      })
      .catch((err: unknown) => {
        if (cancelled || startedMode !== modeRef.current) return;
        const message = err instanceof Error ? err.message : String(err);
        setState({
          series: [],
          source: null,
          loading: false,
          error: message,
        });
      });

    return () => {
      cancelled = true;
    };
  }, [mode, selections, periodDays, normalize]);

  return state;
}
