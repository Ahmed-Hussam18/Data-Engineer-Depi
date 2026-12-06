/**
 * Overview page — rebuilt to match the approved reference screenshot
 * (design-reference/overview-reference.png):
 * six compact KPI tiles, a large "Economic Trends" card with three
 * normalized series, and a two-column bottom section (Commodity Prices
 * table + Data Sources list).
 *
 * Presentation only: every value comes from the application hooks / real
 * repository data. Unavailable values render as an honest N/A or empty
 * state — nothing is hardcoded from the reference mock, and missing
 * observations stay gaps (never fabricated).
 */
import { useMemo, useState } from "react";
import { Link } from "react-router";
import {
  useBasketIndex,
  useFxGoldDaily,
  useIndicators,
  useLatestPrices,
  usePipelineSources,
} from "../../application/usePlatformData";
import type { FxGoldPoint } from "../../domain/models";
import {
  normalizeBase100,
  pctChangeOver,
  sliceLastDays,
  type SeriesPoint,
} from "../../domain/calculations";
import {
  formatDate,
  formatRelativeTime,
  formatValue,
} from "../../domain/format";
import { LineChart } from "../components/LineChart";
import { runStateBadgeClass, RUN_STATE_DESCRIPTIONS } from "../components/runStateBadge";
import { DataSourceBadge, ErrorState, KpiCard, LoadingState } from "../components/ui";
import { useDataMode } from "../../application/DataModeContext";

/** Latest observation of an FX/gold series by rate_date (robust to row order). */
function latestByDate(series: FxGoldPoint[]): FxGoldPoint | null {
  let latest: FxGoldPoint | null = null;
  for (const point of series) {
    if (latest === null || point.rate_date > latest.rate_date) latest = point;
  }
  return latest;
}

/** Latest non-null observation of an indicator series. */
function latestObservation(series: {
  observations: { value: number | string | null; period_date: string }[];
}): { value: number; date: string } | null {
  const withValue = series.observations.filter((o) => o.value !== null);
  const latest = withValue[withValue.length - 1];
  if (!latest) return null;
  const numeric = Number(latest.value);
  return Number.isFinite(numeric) ? { value: numeric, date: latest.period_date } : null;
}

/** One decimal, no sign — how the reference shows percentage KPIs ("25.4%"). */
function formatPctValue(value: number | null): string {
  return value === null || !Number.isFinite(value) ? "N/A" : `${value.toFixed(1)}%`;
}

/** "1 kg" → "kg", "500 g" → "g" — mechanical unit label for "34.50 / kg". */
function unitLabel(unit: string): string {
  return unit.replace(/^\s*\d+\s*/, "").trim() || unit;
}

/** Honest state badge shared by all data-driven KPI tiles. */
function TileState({
  loading,
  error,
  emptyMessage,
}: {
  loading: boolean;
  error: string | null;
  emptyMessage: string;
}) {
  if (loading) return <span className="badge badge--muted">Loading…</span>;
  if (error !== null)
    return (
      <span className="badge badge--err" title={error}>
        API error
      </span>
    );
  return <span className="badge badge--muted">{emptyMessage}</span>;
}

export function OverviewPage() {
  const { mode } = useDataMode();
  const basket = useBasketIndex();
  const fxGold = useFxGoldDaily();
  const indicators = useIndicators();
  const pipeline = usePipelineSources();
  const prices = useLatestPrices();
  const [trendsView, setTrendsView] = useState<"trend" | "empty">("trend");

  // ---- basket index -------------------------------------------------------
  const indexPoints = useMemo(
    () =>
      (basket.data ?? []).map((row) => ({
        date: row.index_date,
        value: row.index_value,
      })),
    [basket.data],
  );
  const latestIndex = useMemo(() => {
    const rows = basket.data ?? [];
    for (let i = rows.length - 1; i >= 0; i--) {
      const row = rows[i];
      if (row.index_value !== null) {
        return {
          point: { date: row.index_date, value: row.index_value },
          meta: row,
        };
      }
    }
    return null;
  }, [basket.data]);

  // ---- FX / gold ----------------------------------------------------------
  const usdSeries = useMemo(
    () => (fxGold.data ?? []).filter((p) => p.code === "USD" && p.kind === "currency"),
    [fxGold.data],
  );
  const gold21Series = useMemo(
    () =>
      (fxGold.data ?? []).filter((p) => p.code === "XAU" && p.kind === "gold" && p.karat === 21),
    [fxGold.data],
  );
  const latestUsd = latestByDate(usdSeries);
  const usdChange = pctChangeOver(
    usdSeries.slice(-31).map((p) => ({ date: p.rate_date, value: p.rate })),
  );
  const latestGold = latestByDate(gold21Series);

  // ---- indicators (codes verified against the real API: see docs) ---------
  const cbeYoy = useMemo(() => {
    const series = (indicators.data ?? []).find((s) => s.indicator_code === "CPI_URBAN_YOY");
    return series ? latestObservation(series) : null;
  }, [indicators.data]);

  const cbeIndexSeries = useMemo(
    () => (indicators.data ?? []).find((s) => s.indicator_code === "CPI_URBAN_INDEX") ?? null,
    [indicators.data],
  );

  const wbCpi = useMemo(() => {
    const series = (indicators.data ?? []).find(
      (s) => s.indicator_code === "FP.CPI.TOTL.ZG",
    );
    return series ? latestObservation(series) : null;
  }, [indicators.data]);

  // ---- pipeline -----------------------------------------------------------
  const pipelineRows = useMemo(() => pipeline.data ?? [], [pipeline.data]);
  const latestRun = useMemo(() => {
    let latest: { startedAt: string; run: (typeof pipelineRows)[number] } | null =
      null;
    for (const row of pipelineRows) {
      if (!row.started_at) continue;
      if (latest === null || row.started_at > latest.startedAt) {
        latest = { startedAt: row.started_at, run: row };
      }
    }
    return latest;
  }, [pipelineRows]);
  const allOperational =
    pipelineRows.length > 0 && pipelineRows.every((row) => row.run_state === "success");
  const activeFeeds = pipelineRows.filter((row) => row.run_state !== "never_run").length;

  // ---- commodity prices table --------------------------------------------
  const priceRows = useMemo(() => (prices.data ?? []).slice(0, 5), [prices.data]);
  const trackedTotal = prices.data?.length ?? 0;

  // ---- Economic Trends (normalized series, mixed periods allowed) --------
  // Slice each series to the shown window FIRST, then normalize (base = 100
  // at the window's first observation) — normalizing over the full history
  // would distort the axis, exactly like the reference shows 80–120.
  const trendSeries = useMemo(() => {
    const basketPoints: SeriesPoint[] = sliceLastDays(indexPoints, 365);
    const cpiPoints: SeriesPoint[] = sliceLastDays(
      (cbeIndexSeries?.observations ?? []).map((o) => ({
        date: o.period_date,
        value: o.value === null ? null : Number(o.value),
      })),
      365,
    );
    const usdPoints: SeriesPoint[] = sliceLastDays(
      usdSeries.map((p) => ({ date: p.rate_date, value: p.rate })),
      365,
    );
    return normalizeBase100([
      { label: "Food Basket Index", points: basketPoints },
      { label: "CBE CPI", points: cpiPoints },
      { label: "USD / EGP", points: usdPoints },
    ])
      .map((s) => ({
        label: s.label,
        color:
          s.label === "CBE CPI"
            ? "var(--viz-2)"
            : s.label === "USD / EGP"
              ? "var(--viz-3)"
              : "var(--viz-1)",
        points: s.points.filter((p) => p.value !== null),
      }))
      .filter((s) => s.points.length > 0);
  }, [indexPoints, cbeIndexSeries, usdSeries]);

  const trendRange = useMemo(() => {
    const dates = trendSeries.flatMap((s) => s.points.map((p) => p.date)).sort();
    return dates.length > 0 ? { first: dates[0], last: dates[dates.length - 1] } : null;
  }, [trendSeries]);

  return (
    <div className="overview">
      <header className="page-header">
        <div>
          <h1>Overview</h1>
          <p>Key economic indicators and market insights for Egypt</p>
        </div>
        <DataSourceBadge source={basket.source ?? fxGold.source} />
      </header>

      {mode === "demo" && (
        <div className="mode-banner">
          <strong>Demo Mode.</strong> All values on this page are simulated
          sample data for the graduation presentation — not live market data.
        </div>
      )}

      {/* ------------------------------ KPI row ------------------------------ */}
      <section aria-label="Key performance indicators" className="kpi-grid kpi-grid--six">
        <KpiCard
          label="USD / EGP"
          value={latestUsd ? formatValue(latestUsd.rate) : "N/A"}
          delta={latestUsd !== null ? usdChange : null}
          sub="EGP per USD"
          footerLines={
            latestUsd
              ? ["Source: fx_gold", formatDate(latestUsd.rate_date)]
              : ["Source: fx_gold"]
          }
        >
          {(fxGold.loading || fxGold.error !== null || latestUsd === null) && (
            <TileState
              loading={fxGold.loading}
              error={fxGold.error}
              emptyMessage="No FX data yet"
            />
          )}
        </KpiCard>

        <KpiCard
          label="Gold 21K"
          value={latestGold ? formatValue(latestGold.rate) : "N/A"}
          sub="EGP per gram"
          footerLines={
            latestGold
              ? ["Source: fx_gold", formatDate(latestGold.rate_date)]
              : ["Source: fx_gold"]
          }
        >
          {(fxGold.loading || fxGold.error !== null || latestGold === null) && (
            <TileState
              loading={fxGold.loading}
              error={fxGold.error}
              emptyMessage="No gold data yet"
            />
          )}
        </KpiCard>

        <KpiCard
          label="CBE CPI YoY"
          value={cbeYoy ? formatPctValue(cbeYoy.value) : "N/A"}
          subChip="Monthly"
          footerLines={
            cbeYoy ? ["CBE / CAPMAS", formatDate(cbeYoy.date)] : ["CBE / CAPMAS"]
          }
        >
          {(indicators.loading || indicators.error !== null || cbeYoy === null) && (
            <TileState
              loading={indicators.loading}
              error={indicators.error}
              emptyMessage="No CBE data yet"
            />
          )}
        </KpiCard>

        <KpiCard
          label="World Bank CPI"
          value={wbCpi ? formatPctValue(wbCpi.value) : "N/A"}
          subChip="Annual"
          footerLines={wbCpi ? ["World Bank", `Year: ${wbCpi.date.slice(0, 4)}`] : ["World Bank"]}
        >
          {(indicators.loading || indicators.error !== null || wbCpi === null) && (
            <TileState
              loading={indicators.loading}
              error={indicators.error}
              emptyMessage="No World Bank data yet"
            />
          )}
        </KpiCard>

        <KpiCard
          label="Food Basket Index"
          value={latestIndex ? formatValue(latestIndex.point.value) : "N/A"}
          description={
            latestIndex
              ? `Product index of ${latestIndex.meta.products_count} products, not official CPI`
              : undefined
          }
          footerLines={
            latestIndex
              ? [
                  `Base = 100 · ${formatDate(latestIndex.meta.base_date)}`,
                  formatDate(latestIndex.point.date),
                ]
              : ["Base = 100"]
          }
        >
          {(basket.loading || basket.error !== null || latestIndex === null) && (
            <TileState
              loading={basket.loading}
              error={basket.error}
              emptyMessage="No index data yet"
            />
          )}
        </KpiCard>

        <KpiCard
          label="Pipeline Update"
          dot={allOperational}
          value={
            pipeline.loading
              ? "…"
              : latestRun
                ? formatRelativeTime(latestRun.startedAt)
                : "N/A"
          }
          sub={latestRun ? formatDate(latestRun.startedAt.slice(0, 10)) : undefined}
          footerLines={[
            "Status",
            latestRun
              ? latestRun.run.run_state.charAt(0).toUpperCase() +
                latestRun.run.run_state.slice(1)
              : "No runs yet",
          ]}
        >
          {(pipeline.loading || pipeline.error !== null || !latestRun) && (
            <TileState
              loading={pipeline.loading}
              error={pipeline.error}
              emptyMessage="No pipeline runs yet"
            />
          )}
        </KpiCard>
      </section>

      {/* --------------------------- Economic Trends --------------------------- */}
      <section className="card trends-card" aria-label="Economic trends">
        <div className="card__header">
          <div>
            <div className="card__title">Economic Trends</div>
            <div className="prices-card__note">Normalized indicators (base = 100)</div>
          </div>
          <div className="trends-legend">
            {trendsView === "trend" &&
              trendSeries.map((s) => (
                <span key={s.label}>
                  <i style={{ background: s.color }} />
                  {s.label}
                </span>
              ))}
            <span className="period-picker" role="group" aria-label="Trends view">
              <button
                type="button"
                className={trendsView === "trend" ? "is-active" : ""}
                onClick={() => setTrendsView("trend")}
                aria-pressed={trendsView === "trend"}
              >
                Trend
              </button>
              <button
                type="button"
                className={trendsView === "empty" ? "is-active" : ""}
                onClick={() => setTrendsView("empty")}
                aria-pressed={trendsView === "empty"}
              >
                Empty state
              </button>
            </span>
          </div>
        </div>

        {trendsView === "empty" ? (
          <span className="state-block">
            No observations available for the selected period. Missing data is
            shown as a gap — never as an invented value.
          </span>
        ) : trendSeries.length === 0 ? (
          basket.loading || fxGold.loading || indicators.loading ? (
            <LoadingState />
          ) : (
            <span className="state-block">
              No trend data available yet — the chart appears once series data
              arrives.
            </span>
          )
        ) : (
          <LineChart
            series={trendSeries}
            height={300}
            formatY={(v) => v.toFixed(0)}
            xLabelFormat={(date) =>
              new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
                month: "short",
                timeZone: "UTC",
              })
            }
          />
        )}

        <div className="trends-footer">
          {trendRange
            ? `Sources: Metro Markets / CBE / CAPMAS, fx_gold · Period shown: ${formatDate(
                trendRange.first,
              )} – ${formatDate(trendRange.last)}`
            : "Sources: Metro Markets / CBE / CAPMAS, fx_gold"}
        </div>
      </section>

      {/* ------------------------- bottom two columns ------------------------- */}
      <section className="overview-bottom">
        <div className="card prices-card" aria-label="Commodity prices">
          <div className="card__header">
            <div>
              <div className="card__title">Commodity Prices</div>
              <div className="prices-card__note">
                5 sample items from the {trackedTotal}-product basket (Metro
                Markets)
              </div>
            </div>
            <span className="card__hint">Currency: EGP</span>
          </div>

          {prices.loading ? (
            <LoadingState />
          ) : prices.error ? (
            <ErrorState message={prices.error} />
          ) : priceRows.length === 0 ? (
            <span className="state-block">No tracked prices available yet.</span>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">Product</th>
                    <th scope="col">Category</th>
                    <th scope="col" className="num">
                      Package price (EGP)
                    </th>
                    <th scope="col" className="num">
                      Price per unit
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {priceRows.map((row) => (
                    <tr key={row.product_id}>
                      <td data-label="Product">{row.product_name}</td>
                      <td data-label="Category">{row.category}</td>
                      <td data-label="Package price (EGP)" className="num">
                        {row.price === null ? (
                          <span className="badge badge--muted">No recent price</span>
                        ) : (
                          formatValue(row.price)
                        )}
                      </td>
                      <td data-label="Price per unit" className="num">
                        {row.unit_price === null
                          ? "N/A"
                          : `${formatValue(row.unit_price)} / ${unitLabel(row.unit)}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="prices-card__footer">
            <Link to="/prices" className="prices-card__link">
              View all prices <span aria-hidden="true">→</span>
            </Link>
            <span className="card__hint">
              Showing {priceRows.length} of {trackedTotal} tracked items
            </span>
          </div>
        </div>

        <div className="card sources-card" aria-label="Data sources">
          <div className="card__header">
            <div>
              <div className="card__title">Data Sources</div>
              <div className="prices-card__note">
                Ingestion cadence &amp; latest verified runs
              </div>
            </div>
          </div>

          {pipeline.loading ? (
            <LoadingState />
          ) : pipeline.error ? (
            <ErrorState message={pipeline.error} />
          ) : pipelineRows.length === 0 ? (
            <span className="state-block">No data sources configured yet.</span>
          ) : (
            <div className="table-wrap">
              <table className="data-table sources-table">
                <thead>
                  <tr>
                    <th scope="col">Source</th>
                    <th scope="col" className="num">
                      Frequency
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pipelineRows.map((row) => (
                    <tr key={row.source}>
                      <td data-label="Source">
                        <span className="sources__name">
                          <i
                            className={`status-dot ${runStateBadgeClass(row.run_state)}`}
                            title={
                              RUN_STATE_DESCRIPTIONS[row.run_state] ??
                              "Unrecognized run state reported by the backend"
                            }
                          />
                          {row.display_name}
                        </span>
                        <span className="sources__lastrun">
                          Last run:{" "}
                          {row.started_at
                            ? formatDate(row.started_at.slice(0, 10))
                            : "N/A"}
                        </span>
                      </td>
                      <td data-label="Frequency" className="num">
                        <span className="badge badge--muted">
                          {row.ingestion_frequency ?? "N/A"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="sources-card__footer">
            <span className="card__hint">
              {activeFeeds} active {activeFeeds === 1 ? "feed" : "feeds"}
            </span>
            <span
              className={`sources-card__summary ${
                allOperational ? "" : "is-muted"
              }`}
            >
              {pipeline.loading
                ? "Checking…"
                : pipeline.error
                  ? "Pipeline status unavailable"
                  : allOperational
                    ? "All pipelines operational"
                    : "Pipelines need attention"}
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}
