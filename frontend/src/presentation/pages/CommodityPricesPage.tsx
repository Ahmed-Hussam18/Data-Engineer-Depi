/**
 * Commodity Prices page (presentation only) — the 15-product basket with
 * search/category filters, responsive table (cards on mobile), a selected
 * product's history chart and period stats.
 *
 * Missing-data rules (applied in both modes):
 * - the price of the LATEST observation is displayed whenever that
 *   observation has a valid price (its own observation date is the
 *   "Last observed" date);
 * - if the latest observation has no price, the most recent historical
 *   observation with a valid price is displayed as a "Historical" price
 *   (with that observation's date);
 * - if no valid price exists at all, "—" is shown (never "No recent
 *   price", never 0).
 */
import { useMemo, useState } from "react";
import type { LatestPrice, PriceHistoryPoint } from "../../domain/models";
import {
  useLatestPrices,
  useProductHistory,
} from "../../application/usePlatformData";
import { mean, sliceLastDays } from "../../domain/calculations";
import { formatDate, formatEgp, formatValue } from "../../domain/format";
import { LineChart } from "../components/LineChart";
import { ModeSwitch } from "../components/ModeSwitch";
import { EmptyState, ErrorState, LoadingState } from "../components/ui";

const PERIODS = [
  { label: "30D", days: 30 },
  { label: "90D", days: 90 },
  { label: "1Y", days: 365 },
] as const;

/** Shared column structure for the Commodity Prices table (colgroup +
 * table-layout: fixed — see .data-table--prices in components.css). */
const TABLE_COLGROUP = (
  <>
    <col style={{ width: "26%" }} />
    <col style={{ width: "14%" }} />
    <col style={{ width: "12%" }} />
    <col style={{ width: "12%" }} />
    <col style={{ width: "16%" }} />
    <col style={{ width: "10%" }} />
  </>
);

interface ProductRowProps {
  row: LatestPrice;
  isSelected: boolean;
  onSelect: (productId: string) => void;
}

/**
 * Most recent observation that has a usable price, or null.
 * Pure and order-independent (compares dates), so it behaves identically
 * for Live and Demo history payloads and is directly testable.
 */
export function latestValidObservation(
  history: PriceHistoryPoint[],
): PriceHistoryPoint | null {
  let last: PriceHistoryPoint | null = null;
  for (const point of history) {
    if (point.price === null) continue;
    if (last === null || point.price_date > last.price_date) last = point;
  }
  return last;
}

/**
 * Row for a product whose LATEST observation has a valid price: the price
 * and its observation date are shown as-is (no recency gate — the
 * observation's own date is the "Last observed" date).
 */
export function SimpleProductRow({ row, isSelected, onSelect }: ProductRowProps) {
  return (
    <tr
      className="is-link"
      onClick={() => onSelect(row.product_id)}
      title="Show price history"
    >
      <td data-label="Product">
        <strong>{row.product_name}</strong>
        {isSelected ? (
          <span className="badge badge--info" style={{ marginLeft: "0.4rem" }}>
            selected
          </span>
        ) : null}
      </td>
      <td data-label="Category">{row.category}</td>
      <td data-label="Price" className="num">
        {formatEgp(row.price)}
      </td>
      <td data-label="Unit price" className="num">
        {row.unit_price === null ? "N/A" : formatEgp(row.unit_price)}
      </td>
      <td data-label="Last observed">{formatDate(row.price_date)}</td>
      <td data-label="Source">{row.source}</td>
    </tr>
  );
}

/**
 * Row for a product whose latest observation has NO price: the display
 * falls back to the most recent historical observation that has a valid
 * price (rule 2). That historical price is marked "Historical" and the
 * "Last observed" date is the historical observation's date. If no
 * historical price exists, "—" is shown (never "No recent price").
 *
 * Pure (history passed in) so it renders in tests without a data layer;
 * the container below owns the useProductHistory hook.
 */
export function HistoricalPriceRow({
  row,
  isSelected,
  onSelect,
  history,
  historyLoading = false,
}: ProductRowProps & {
  history: PriceHistoryPoint[];
  historyLoading?: boolean;
}) {
  const last = latestValidObservation(history);
  return (
    <tr
      className="is-link"
      onClick={() => onSelect(row.product_id)}
      title="Show price history"
    >
      <td data-label="Product">
        <strong>{row.product_name}</strong>
        {isSelected ? (
          <span className="badge badge--info" style={{ marginLeft: "0.4rem" }}>
            selected
          </span>
        ) : null}
      </td>
      <td data-label="Category">{row.category}</td>
      <td data-label="Price" className="num">
        {historyLoading ? (
          <span role="status">Loading history…</span>
        ) : last ? (
          <>
            {formatEgp(last.price)}
            <span
              className="badge badge--muted"
              style={{ marginLeft: "0.4rem" }}
              title="Historical price — from the product's most recent observation with a value"
            >
              Historical
            </span>
          </>
        ) : (
          <span title="No valid price available for this product">
            —
          </span>
        )}
      </td>
      <td data-label="Unit price" className="num">
        {historyLoading || !last || last.unit_price === null
          ? "N/A"
          : formatEgp(last.unit_price)}
      </td>
      <td data-label="Last observed">
        {formatDate(last ? last.price_date : row.price_date)}
      </td>
      <td data-label="Source">{row.source}</td>
    </tr>
  );
}

/** Container: fetches the product's history for the active mode. */
function HistoricalPriceRowContainer(props: ProductRowProps) {
  const history = useProductHistory(props.row.product_id);
  return (
    <HistoricalPriceRow
      {...props}
      history={history.data ?? []}
      historyLoading={history.loading}
    />
  );
}

/** Row dispatcher: normal rows when a price exists, historical fallback otherwise. */
function ProductRow(props: ProductRowProps) {
  if (props.row.price !== null) {
    return (
      <SimpleProductRow
        row={props.row}
        isSelected={props.isSelected}
        onSelect={props.onSelect}
      />
    );
  }
  return <HistoricalPriceRowContainer {...props} />;
}

export function CommodityPricesPage() {
  const prices = useLatestPrices();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [periodDays, setPeriodDays] = useState<number>(90);

  const categories = useMemo(
    () =>
      [...new Set((prices.data ?? []).map((p) => p.category))].sort(),
    [prices.data],
  );

  const filtered = useMemo(() => {
    const rows = prices.data ?? [];
    const q = search.trim().toLowerCase();
    return rows
      .filter((p) => category === "all" || p.category === category)
      .filter(
        (p) =>
          q === "" ||
          p.product_name.toLowerCase().includes(q) ||
          p.product_id.includes(q),
      );
  }, [prices.data, search, category]);

  const effectiveSelectedId =
    selectedId ?? (filtered.length > 0 ? filtered[0].product_id : null);
  const history = useProductHistory(effectiveSelectedId ?? "");

  const historyStats = useMemo(() => {
    const rows = history.data ?? [];
    const recent = sliceLastDays(
      rows.map((r) => ({ date: r.price_date, value: r.price })),
      periodDays,
    );
    const values = recent.map((p) => p.value).filter((v) => v !== null) as number[];
    return {
      points: recent,
      latest: values[values.length - 1] ?? null,
      min: values.length ? Math.min(...values) : null,
      max: values.length ? Math.max(...values) : null,
      avg: mean(values),
      first: recent.find((p) => p.value !== null)?.value ?? null,
    };
  }, [history.data, periodDays]);

  const periodChange =
    historyStats.first !== null && historyStats.latest !== null && historyStats.first !== 0
      ? (historyStats.latest / historyStats.first - 1) * 100
      : null;

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Commodity Prices</h1>
          <p>Fixed staple basket — latest prices and per-product history.</p>
        </div>
        <ModeSwitch />
      </div>

      <section className="card" aria-label="Latest prices">
        <div className="card__header">
          <span className="card__title">Latest basket prices</span>
          <span className="card__hint">
            {filtered.length} of {(prices.data ?? []).length} products
          </span>
        </div>
        <div className="controls" style={{ marginBottom: "0.75rem" }}>
          <input
            type="search"
            className="control-input"
            placeholder="Search products…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search products"
          />
          <select
            className="control-select"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            aria-label="Filter by category"
          >
            <option value="all">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        {prices.loading ? (
          <LoadingState />
        ) : prices.error ? (
          <ErrorState message={prices.error} />
        ) : filtered.length === 0 ? (
          <EmptyState message="No products match the current filters." />
        ) : (
          <div className="table-wrap">
            <table className="data-table data-table--prices">
              <colgroup>{TABLE_COLGROUP}</colgroup>
              <thead>
                <tr>
                  <th scope="col">Product</th>
                  <th scope="col">Category</th>
                  <th scope="col" className="num">Price</th>
                  <th scope="col" className="num">Unit price</th>
                  <th scope="col">Last observed</th>
                  <th scope="col">Source</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((row) => (
                  <ProductRow
                    key={`${row.product_id}-${row.source}`}
                    row={row}
                    isSelected={row.product_id === effectiveSelectedId}
                    onSelect={setSelectedId}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="price-grid" aria-label="Product history">
        <div className="card">
          <div className="card__header">
            <span className="card__title">
              {history.data?.[0]?.product_name ?? "Price history"}
            </span>
            <div className="period-picker" role="group" aria-label="History period">
              {PERIODS.map(({ label, days }) => (
                <button
                  key={days}
                  type="button"
                  className={periodDays === days ? "is-active" : ""}
                  onClick={() => setPeriodDays(days)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {history.loading ? (
            <LoadingState />
          ) : history.error ? (
            <ErrorState message={history.error} />
          ) : historyStats.points.length === 0 ? (
            <EmptyState message="No price history available for this product." />
          ) : (
            <LineChart
              series={[
                {
                  label: history.data?.[0]?.product_name ?? "Price",
                  color: "var(--viz-1)",
                  points: historyStats.points,
                },
              ]}
              formatY={(v) => v.toFixed(1)}
            />
          )}
        </div>

        <div className="card" aria-label="Period statistics">
          <div className="card__header">
            <span className="card__title">Period statistics</span>
            <span className="card__hint">over the selected period</span>
          </div>
          <ul className="stat-list">
            <li>
              <span className="stat__label">Latest</span>
              <span className="stat__value">{formatEgp(historyStats.latest)}</span>
            </li>
            <li>
              <span className="stat__label">Period change</span>
              <span className="stat__value">
                {periodChange === null
                  ? "N/A"
                  : `${periodChange >= 0 ? "+" : ""}${periodChange.toFixed(1)}%`}
              </span>
            </li>
            <li>
              <span className="stat__label">Minimum</span>
              <span className="stat__value">{formatEgp(historyStats.min)}</span>
            </li>
            <li>
              <span className="stat__label">Maximum</span>
              <span className="stat__value">{formatEgp(historyStats.max)}</span>
            </li>
            <li>
              <span className="stat__label">Average</span>
              <span className="stat__value">{formatEgp(historyStats.avg)}</span>
            </li>
            <li>
              <span className="stat__label">Unit</span>
              <span className="stat__value">
                {history.data?.[0]?.category ?? "N/A"} ·{" "}
                {prices.data?.find((p) => p.product_id === effectiveSelectedId)?.unit ?? "N/A"} ·{" "}
                {formatValue(history.data?.[0]?.unit_price ?? null)} / unit
              </span>
            </li>
          </ul>
        </div>
      </section>
    </>
  );
}
