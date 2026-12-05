/**
 * Overview page (presentation only) — KPIs, basket index chart and pipeline
 * health. Data flows through application hooks; loading/error/empty states
 * are handled identically in Live and Demo mode.
 */
import { useMemo } from "react";
import { useBasketIndex, useFxGoldDaily, useIndicators, usePipelineSources } from "../../application/usePlatformData";
import type { FxGoldPoint } from "../../domain/models";
import { pctChangeOver, sliceLastDays } from "../../domain/calculations";
import { formatDate, formatEgp, formatPct, formatValue } from "../../domain/format";
import { LineChart } from "../components/LineChart";
import { runStateBadgeClass, RUN_STATE_DESCRIPTIONS } from "../components/runStateBadge";
import { DataSourceBadge, ErrorState, KpiCard, LoadingState } from "../components/ui";
import { useDataMode } from "../../application/DataModeContext";

const VIZ = ["var(--viz-1)", "var(--viz-3)"];

/** Latest observation of a series by rate_date (robust to row order). */
function latestByDate(series: FxGoldPoint[]): FxGoldPoint | null {
  let latest: FxGoldPoint | null = null;
  for (const point of series) {
    if (latest === null || point.rate_date > latest.rate_date) latest = point;
  }
  return latest;
}

export function OverviewPage() {
  const { mode } = useDataMode();
  const index = useBasketIndex();
  const fxGold = useFxGoldDaily();
  const indicators = useIndicators();
  const pipeline = usePipelineSources();

  const indexPoints = useMemo(
    () =>
      (index.data ?? []).map((row) => ({
        date: row.index_date,
        value: row.index_value,
      })),
    [index.data],
  );

  const latestIndex = useMemo(() => {
    for (let i = indexPoints.length - 1; i >= 0; i--) {
      if (indexPoints[i].value !== null) return indexPoints[i];
    }
    return null;
  }, [indexPoints]);
  const indexChange = pctChangeOver(sliceLastDays(indexPoints, 30));

  const usdSeries = useMemo(
    () =>
      (fxGold.data ?? []).filter(
        (p) => p.code === "USD" && p.kind === "currency",
      ),
    [fxGold.data],
  );
  const goldSeries = useMemo(
    () =>
      (fxGold.data ?? []).filter(
        (p) => p.code === "XAU" && p.kind === "gold" && p.karat === 21,
      ),
    [fxGold.data],
  );
  const latestUsd = latestByDate(usdSeries);
  const usdChange = pctChangeOver(
    usdSeries.slice(-31).map((p) => ({ date: p.rate_date, value: p.rate })),
  );
  const latestGold = latestByDate(goldSeries);

  const inflation = useMemo(() => {
    const series = (indicators.data ?? []).find(
      (s) => s.indicator_code === "CPI_URBAN_YOY",
    );
    if (!series) return null;
    const withValue = series.observations.filter((o) => o.value !== null);
    const latest = withValue[withValue.length - 1];
    if (!latest) return null;
    return {
      value: Number(latest.value),
      date: latest.period_date,
    };
  }, [indicators.data]);

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Overview</h1>
          <p>Egyptian economy at a glance — basket index, FX, gold and pipeline health.</p>
        </div>
        <DataSourceBadge source={index.source} />
      </div>

      {mode === "demo" && (
        <div className="mode-banner">
          <strong>Demo Mode.</strong> All values on this page are simulated
          sample data for the graduation presentation — not live market data.
        </div>
      )}

      <section aria-label="Key performance indicators" className="kpi-grid">
        <KpiCard
          label="Food Basket Index"
          value={latestIndex === null ? "N/A" : formatValue(latestIndex.value)}
          delta={indexChange}
          meta={latestIndex ? `as of ${formatDate(latestIndex.date)}` : "No data"}
        />
        <KpiCard
          label="USD / EGP"
          value={latestUsd ? formatEgp(latestUsd.rate) : "N/A"}
          delta={latestUsd !== null ? usdChange : null}
          meta={latestUsd ? formatDate(latestUsd.rate_date) : undefined}
        >
          {fxGold.loading && <span className="badge badge--muted">Loading…</span>}
          {!fxGold.loading && fxGold.error !== null && (
            <span className="badge badge--err" title={fxGold.error}>
              API error
            </span>
          )}
          {!fxGold.loading && fxGold.error === null && latestUsd === null && (
            <span className="badge badge--muted">No FX data yet</span>
          )}
        </KpiCard>
        <KpiCard
          label="Gold 21k (per gram)"
          value={latestGold ? formatEgp(latestGold.rate) : "N/A"}
          meta={latestGold ? formatDate(latestGold.rate_date) : undefined}
        >
          {fxGold.loading && <span className="badge badge--muted">Loading…</span>}
          {!fxGold.loading && fxGold.error !== null && (
            <span className="badge badge--err" title={fxGold.error}>
              API error
            </span>
          )}
          {!fxGold.loading && fxGold.error === null && latestGold === null && (
            <span className="badge badge--muted">No gold data yet</span>
          )}
        </KpiCard>
        <KpiCard
          label="Urban Inflation (YoY)"
          value={inflation ? formatPct(inflation.value) : "N/A"}
          meta={inflation ? `as of ${formatDate(inflation.date)}` : "No data"}
        />
      </section>

      <section className="card" aria-label="Basket index chart">
        <div className="card__header">
          <span className="card__title">Basket price index — last 90 days</span>
          <span className="card__hint">Base = 100 (computed by the backend)</span>
        </div>
        {index.loading ? (
          <LoadingState />
        ) : index.error ? (
          <ErrorState message={index.error} />
        ) : indexPoints.length === 0 ? (
          <span className="state-block">No basket index data available yet.</span>
        ) : (
          <LineChart
            series={[
              {
                label: "Basket index",
                color: VIZ[0],
                points: sliceLastDays(indexPoints, 90),
              },
            ]}
            formatY={(v) => v.toFixed(1)}
          />
        )}
      </section>

      <section className="card" aria-label="Pipeline health">
        <div className="card__header">
          <span className="card__title">Pipeline sources</span>
          <span className="card__hint">Latest run per source</span>
        </div>
        {pipeline.loading ? (
          <LoadingState />
        ) : pipeline.error ? (
          <ErrorState message={pipeline.error} />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Source</th>
                  <th scope="col">Run state</th>
                  <th scope="col">Last run</th>
                  <th scope="col" className="num">
                    Records
                  </th>
                  <th scope="col">Collection</th>
                </tr>
              </thead>
              <tbody>
                {(pipeline.data ?? []).map((row) => (
                  <tr key={row.source}>
                    <td data-label="Source">{row.display_name}</td>
                    <td data-label="Run state">
                      <span
                        className={`badge ${runStateBadgeClass(row.run_state)}`}
                        title={
                          RUN_STATE_DESCRIPTIONS[row.run_state] ??
                          "Unrecognized run state reported by the backend"
                        }
                      >
                        {row.run_state}
                      </span>
                    </td>
                    <td data-label="Last run">
                      {row.started_at ? formatDate(row.started_at.slice(0, 10)) : "N/A"}
                    </td>
                    <td data-label="Records" className="num">
                      {row.records_count ?? "N/A"}
                    </td>
                    <td data-label="Collection">
                      <span className="badge badge--muted">
                        {row.collection_mode ?? "N/A"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
