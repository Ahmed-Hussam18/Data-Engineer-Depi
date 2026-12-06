/**
 * Compare & Analyze page (presentation only).
 *
 * Select up to 4 series (products, FX/gold rates, economic indicators),
 * choose a period and optionally normalize to base = 100 (the normalization
 * itself happens in the domain/application layer, never here).
 */
import { useEffect, useMemo, useState } from "react";
import { useDataMode } from "../../application/DataModeContext";
import {
  deriveFxOptions,
  MAX_COMPARE_SERIES,
  pruneUnavailableSelections,
  useCompareSeries,
  type CompareSelection,
} from "../../application/compareService";
import { useFxGoldDaily, useIndicators, useLatestPrices } from "../../application/usePlatformData";
import { formatDate } from "../../domain/format";
import { LineChart } from "../components/LineChart";
import { ModeSwitch } from "../components/ModeSwitch";
import { ErrorState, LoadingState } from "../components/ui";

const PERIODS = [
  { label: "1M", days: 30 },
  { label: "3M", days: 90 },
  { label: "6M", days: 183 },
  { label: "1Y", days: 365 },
  { label: "Max", days: 36500 },
] as const;

export function ComparePage() {
  const { mode } = useDataMode();
  const latestPrices = useLatestPrices();
  const indicators = useIndicators();
  const fxGold = useFxGoldDaily();
  const [selections, setSelections] = useState<CompareSelection[]>([]);
  const [periodDays, setPeriodDays] = useState(90);
  const [normalize, setNormalize] = useState(true);

  const comparison = useCompareSeries(selections, periodDays, normalize);

  // FX/gold options derive STRICTLY from the rows the active repository
  // returned (live API response in Live Mode, demo dataset in Demo Mode —
  // never mixed). Options are disabled while loading or on API errors.
  const fxOptions = useMemo(
    () => deriveFxOptions(fxGold.data ?? []),
    [fxGold.data],
  );
  const fxUnavailableMessage = fxGold.loading
    ? "Loading FX & gold series…"
    : fxGold.error
      ? `FX & gold series are unavailable: ${fxGold.error}`
      : fxOptions.length === 0
        ? "No FX/gold series available yet."
        : null;

  // A series that disappears from the repository response (e.g. after a
  // mode switch) must not linger as a selected-but-unbacked option: prune
  // stale FX selections once the data has settled.
  useEffect(() => {
    if (fxGold.loading || fxGold.error !== null) return;
    setSelections((prev) => {
      const pruned = pruneUnavailableSelections(prev, fxOptions);
      return pruned.length === prev.length ? prev : pruned;
    });
  }, [fxGold.loading, fxGold.error, fxOptions]);

  const toggle = (selection: CompareSelection) => {
    setSelections((prev) => {
      const exists = prev.some((s) => JSON.stringify(s) === JSON.stringify(selection));
      if (exists) {
        return prev.filter((s) => JSON.stringify(s) !== JSON.stringify(selection));
      }
      if (prev.length >= MAX_COMPARE_SERIES) return prev;
      return [...prev, selection];
    });
  };

  const isSelected = (selection: CompareSelection) =>
    selections.some((s) => JSON.stringify(s) === JSON.stringify(selection));

  const disabledReason =
    selections.length >= MAX_COMPARE_SERIES
      ? `Maximum ${MAX_COMPARE_SERIES} series`
      : null;

  const productOptions = useMemo(
    () =>
      (latestPrices.data ?? []).map((p) => {
        const selection: CompareSelection = {
          kind: "product",
          id: p.product_id,
          label: p.product_name,
        };
        return { selection, name: p.product_name, key: p.product_id };
      }),
    [latestPrices.data],
  );

  const indicatorOptions = useMemo(
    () =>
      (indicators.data ?? []).map((s) => {
        const selection: CompareSelection = {
          kind: "indicator",
          seriesKey: `${s.source}|${s.indicator_code}|${s.country}`,
          label: s.indicator_name ?? s.indicator_code,
        };
        return {
          selection,
          name: s.indicator_name ?? s.indicator_code,
          frequency: s.data_frequency,
          key: selection.seriesKey,
        };
      }),
    [indicators.data],
  );

  const lastPoint =
    comparison.series.length > 0
      ? comparison.series[0].points[comparison.series[0].points.length - 1]
      : undefined;

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Compare &amp; Analyze</h1>
          <p>
            Compare up to {MAX_COMPARE_SERIES} series over a shared period.
            Normalization sets each series to base = 100 at its first value.
          </p>
        </div>
        <ModeSwitch />
      </div>

      {mode === "demo" && (
        <div className="mode-banner">
          <strong>Demo Mode.</strong> Series values are simulated sample data
          for the presentation — not live market data.
        </div>
      )}

      <div className="compare-grid">
        <div className="card picker-group" aria-label="Series picker">
          <h3>Products ({productOptions.length})</h3>
          <div className="picker-list">
            {productOptions.map(({ selection, name, key }) => (
              <label key={`p-${key}`} className="picker-option">
                <input
                  type="checkbox"
                  checked={isSelected(selection)}
                  disabled={disabledReason !== null && !isSelected(selection)}
                  onChange={() => toggle(selection)}
                />
                {name}
              </label>
            ))}
          </div>

          <h3>Economic indicators</h3>
          <div className="picker-list">
            {indicatorOptions.map(({ selection, name, frequency, key }) => (
              <label key={key} className="picker-option">
                <input
                  type="checkbox"
                  checked={isSelected(selection)}
                  disabled={disabledReason !== null && !isSelected(selection)}
                  onChange={() => toggle(selection)}
                />
                {name}{" "}
                <span className="badge badge--muted">{frequency}</span>
              </label>
            ))}
          </div>

          <h3>FX &amp; gold</h3>
          {fxUnavailableMessage !== null ? (
            <small style={{ color: "var(--ink-400)" }}>
              {fxUnavailableMessage}
            </small>
          ) : (
            <div className="picker-list">
              {fxOptions.map((selection) => (
                <label key={selection.label} className="picker-option">
                  <input
                    type="checkbox"
                    checked={isSelected(selection)}
                    disabled={
                      (disabledReason !== null && !isSelected(selection))
                    }
                    onChange={() => toggle(selection)}
                  />
                  {selection.label}
                </label>
              ))}
            </div>
          )}
        </div>

        <div className="card" aria-label="Comparison chart">
          <div className="card__header">
            <span className="card__title">
              {normalize ? "Normalized (base = 100)" : "Raw values"}
            </span>
            <div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
              <button
                type="button"
                className={`mode-switch__option ${normalize ? "is-active" : ""}`}
                style={{ background: normalize ? "var(--surface-muted)" : "transparent" }}
                onClick={() => setNormalize((v) => !v)}
                aria-pressed={normalize}
              >
                Base 100
              </button>
              <div className="period-picker" role="group" aria-label="Comparison period">
                {PERIODS.map(({ label, days }) => (
                  <button
                    key={label}
                    type="button"
                    className={periodDays === days ? "is-active" : ""}
                    onClick={() => setPeriodDays(days)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {comparison.loading ? (
            <LoadingState />
          ) : comparison.error ? (
            <ErrorState message={comparison.error} />
          ) : comparison.series.length === 0 ? (
            <span className="state-block">
              Select at least one series to compare.
            </span>
          ) : (
            <>
              <LineChart
                series={comparison.series.map((s) => ({
                  label: s.label,
                  color: s.color,
                  points: s.points,
                }))}
                height={280}
                formatY={(v) => v.toFixed(1)}
              />
              <div className="chart-legend">
                {comparison.series.map((s) => (
                  <span key={s.label}>
                    <i style={{ background: s.color }} />
                    {s.label}
                  </span>
                ))}
              </div>
              <small style={{ color: "var(--ink-400)", marginTop: "0.5rem", display: "block" }}>
                Period ends {formatDate(lastPoint?.date ?? null)}. Missing
                observations render as gaps (N/A), never as zero.
              </small>
            </>
          )}
        </div>
      </div>
    </>
  );
}
