/**
 * Compare & Analyze service (application layer).
 *
 * Assembles comparable series from the active mode's repository — product
 * histories, FX/gold rates and economic indicators — and applies the
 * domain normalization (base = 100) OUTSIDE presentation components.
 * The UI receives ready-to-render series.
 */
import { useEffect, useState } from "react";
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
  const [state, setState] = useState<CompareState>({
    series: [],
    source: null,
    loading: true,
    error: null,
  });

  useEffect(() => {
    if (selections.length === 0) {
      setState({ series: [], source: null, loading: false, error: null });
      return;
    }
    const repository = getRepository(mode);
    let cancelled = false;
    setState((prev) => ({ ...prev, loading: true, error: null }));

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
        if (cancelled) return;
        const distinctSources = [
          ...new Set(rawSeries.map((s) => s.source)),
        ];
        const badgeSource =
          distinctSources.length === 1 ? distinctSources[0] : null;
        const sliced = rawSeries.map((s) => ({
          label: s.label,
          points: sliceLastDays(s.points, periodDays),
        }));
        const finalSeries = normalize
          ? normalizeBase100(sliced)
          : sliced.map((s) => ({ label: s.label, points: s.points }));
        setState({
          series: finalSeries.map((s, i) => ({
            ...s,
            color: COMPARE_COLORS[i % COMPARE_COLORS.length],
          })),
          source: badgeSource,
          loading: false,
          error: null,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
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
