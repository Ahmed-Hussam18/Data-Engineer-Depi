/**
 * Economic Indicators page (presentation only) — CBE CPI series and the
 * World Bank annual series as time-series charts.
 *
 * Contract notes:
 * - observation values arrive as Decimal JSON strings in Live Mode and are
 *   converted with Number() in the domain layer (decimalToNumber).
 * - Documented source gaps (2007-09..2008-06, 2009-09..2010-06) arrive as
 *   null observations and are rendered as chart gaps / "N/A", never as 0.
 */
import { useCallback, useMemo, useState } from "react";
import { useIndicators } from "../../application/usePlatformData";
import { decimalToNumber, sliceLastDays } from "../../domain/calculations";
import { formatDate, formatPct } from "../../domain/format";
import { BarChart } from "../components/BarChart";
import { LineChart } from "../components/LineChart";
import { ModeSwitch } from "../components/ModeSwitch";
import { ErrorState, LoadingState } from "../components/ui";

const MONTH_PERIODS = [
  { label: "1Y", months: 12 },
  { label: "5Y", months: 60 },
  { label: "Max", months: 12 * 30 },
] as const;

function lastNMonths<T>(rows: T[], n: number): T[] {
  return rows.slice(Math.max(rows.length - n, 0));
}

export function IndicatorsPage() {
  const indicators = useIndicators();
  const [cbePeriodMonths, setCbePeriodMonths] = useState(60);

  const seriesList = useMemo(() => indicators.data ?? [], [indicators.data]);

  const cbeYoY = useMemo(
    () => seriesList.find((s) => s.indicator_code === "CPI_URBAN_YOY"),
    [seriesList],
  );
  const cbeIndex = useMemo(
    () => seriesList.find((s) => s.indicator_code === "CPI_URBAN_INDEX"),
    [seriesList],
  );
  const wbSeries = useMemo(
    () => seriesList.find((s) => s.indicator_code === "FP.CPI.TOTL.ZG"),
    [seriesList],
  );

  const toPoints = useCallback(
    (series: (typeof seriesList)[number] | undefined) =>
      (series?.observations ?? []).map((o) => ({
        date: o.period_date,
        value: decimalToNumber(o.value),
      })),
    [],
  );

  const yoyPoints = useMemo(() => toPoints(cbeYoY), [cbeYoY, toPoints]);
  const indexPoints = useMemo(() => toPoints(cbeIndex), [cbeIndex, toPoints]);
  const wbPoints = useMemo(() => toPoints(wbSeries), [wbSeries, toPoints]);

  const latestYoY = [...yoyPoints].reverse().find((p) => p.value !== null) ?? null;

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Economic Indicators</h1>
          <p>Consumer price index and inflation series for Egypt.</p>
        </div>
        <ModeSwitch />
      </div>

      <div className="page-header" style={{ justifyContent: "flex-start" }}>
        <div className="period-picker" role="group" aria-label="CBE period">
          {MONTH_PERIODS.map(({ label, months }) => (
            <button
              key={label}
              type="button"
              className={cbePeriodMonths === months ? "is-active" : ""}
              onClick={() => setCbePeriodMonths(months)}
            >
              {label}
            </button>
          ))}
        </div>
        {latestYoY?.value !== null && latestYoY && (
          <span className="badge badge--info">
            Latest urban inflation: {formatPct(latestYoY.value)} (
            {formatDate(latestYoY.date)})
          </span>
        )}
      </div>

      {indicators.loading ? (
        <LoadingState />
      ) : indicators.error ? (
        <ErrorState message={indicators.error} />
      ) : seriesList.length === 0 ? (
        <span className="state-block">No indicator data available yet.</span>
      ) : (
        <>
          <section className="card" aria-label="Urban headline inflation">
            <div className="card__header">
              <span className="card__title">
                {cbeYoY?.indicator_name ?? "Urban Headline Inflation (YoY %)"}
              </span>
              <span className="card__hint">
                {cbeYoY?.source ?? "official_file"} · monthly ·{" "}
                {cbeYoY?.unit ?? "percent"}
              </span>
            </div>
            <LineChart
              height={250}
              series={[
                {
                  label: "Inflation YoY %",
                  color: "var(--viz-1)",
                  points: lastNMonths(yoyPoints, cbePeriodMonths),
                },
              ]}
              formatY={(v) => `${v.toFixed(0)}%`}
            />
            <small style={{ color: "var(--ink-400)" }}>
              Gaps are months the CBE never published (documented source gaps) —
              shown as N/A, not zero.
            </small>
          </section>

          <section className="card" aria-label="Urban consumer price index">
            <div className="card__header">
              <span className="card__title">
                {cbeIndex?.indicator_name ?? "Urban Consumer Price Index"}
              </span>
              <span className="card__hint">
                {cbeIndex?.source ?? "official_file"} · monthly ·{" "}
                {cbeIndex?.unit ?? "index points"}
              </span>
            </div>
            <LineChart
              height={250}
              series={[
                {
                  label: "CPI (2018 = 100)",
                  color: "var(--viz-4)",
                  points: lastNMonths(indexPoints, cbePeriodMonths),
                },
              ]}
              formatY={(v) => v.toFixed(0)}
            />
          </section>

          <section className="card" aria-label="World Bank annual inflation">
            <div className="card__header">
              <span className="card__title">
                {wbSeries?.indicator_name ?? "Inflation, consumer prices (annual %)"}
              </span>
              <span className="card__hint">
                {wbSeries?.source ?? "world_bank"} · annual ·{" "}
                {wbSeries?.unit ?? "percent"}
              </span>
            </div>
            <BarChart
              points={sliceLastDays(wbPoints, 365 * 30)}
              color="var(--viz-2)"
              formatY={(v) => `${v.toFixed(0)}%`}
              formatLabel={(d) => d.slice(0, 4)}
            />
          </section>
        </>
      )}
    </>
  );
}
