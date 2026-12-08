/**
 * Commodity Prices display rules.
 *
 * - A valid price on the LATEST observation is always displayed (no hidden
 *   "No recent price" state just because the observation is older than the
 *   recency window).
 * - When the latest observation has no price, the most recent historical
 *   observation with a valid price is shown, marked "Historical", with that
 *   observation's own date.
 * - When no valid price exists, "—" is shown and unit_price is never used
 *   as if it were the package price.
 *
 * Rendered through react-dom/server (node test environment, like the
 * assistant Markdown tests) for the pure row components, plus direct tests
 * of the pure history resolution used by both rows.
 */
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { LatestPrice, PriceHistoryPoint } from "../../src/domain/models";

/* The page-level markup test renders CommodityPricesPage without a DOM:
 * its data hooks and the mode context are stubbed, effects never run in
 * server rendering, so the REAL table markup is produced from fixed rows. */
const LATEST_ROWS: LatestPrice[] = [
  {
    product_id: "4613",
    product_name: "Al-Doha Egyptian White Rice – 1kg",
    category: "Grains",
    unit: "1 kg",
    source: "static_site",
    price_date: "2026-12-04",
    price: 41.99,
    unit_price: 41.99,
  },
  {
    product_id: "6563",
    product_name: "Cook's Iodized Table Salt – 700g",
    category: "Pantry",
    unit: "700 g",
    source: "static_site",
    price_date: "2026-11-24",
    price: null,
    unit_price: 13.57,
  },
];

const HISTORY: PriceHistoryPoint[] = [
  {
    product_id: "6563",
    product_name: "Cook's Iodized Table Salt – 700g",
    category: "Pantry",
    source: "static_site",
    price_date: "2026-11-10",
    price: 12.0,
    unit_price: 17.14,
    pct_change: null,
  },
];

vi.mock("../../src/application/usePlatformData", () => ({
  useLatestPrices: () => ({
    data: LATEST_ROWS,
    source: "demo",
    loading: false,
    error: null,
  }),
  useProductHistory: () => ({
    data: HISTORY,
    source: "demo",
    loading: false,
    error: null,
  }),
}));

vi.mock("../../src/application/DataModeContext", () => ({
  useDataMode: () => ({ mode: "demo", setMode: () => {} }),
}));

import {
  CommodityPricesPage,
  HistoricalPriceRow,
  SimpleProductRow,
  latestValidObservation,
} from "../../src/presentation/pages/CommodityPricesPage";

const latest = (overrides: Partial<LatestPrice> = {}): LatestPrice => ({
  product_id: "6563",
  product_name: "Cook's Iodized Table Salt – 700g",
  category: "Pantry",
  unit: "700 g",
  source: "static_site",
  price_date: "2026-11-24",
  price: 13.57,
  unit_price: 13.57,
  ...overrides,
});

const observation = (
  date: string,
  price: number | null,
  unitPrice: number | null = price,
): PriceHistoryPoint => ({
  product_id: "6563",
  product_name: "Cook's Iodized Table Salt – 700g",
  category: "Pantry",
  source: "static_site",
  price_date: date,
  price,
  unit_price: unitPrice,
  pct_change: null,
});

function renderRow(
  row: LatestPrice,
  history: PriceHistoryPoint[],
  isSelected = false,
): string {
  return renderToStaticMarkup(
    <table>
      <tbody>
        <HistoricalPriceRow
          row={row}
          isSelected={isSelected}
          onSelect={() => {}}
          history={history}
        />
      </tbody>
    </table>,
  );
}

describe("latestValidObservation", () => {
  it("returns the most recent observation with a non-null price", () => {
    const history = [
      observation("2026-11-01", 12.0),
      observation("2026-11-10", null),
      observation("2026-11-20", 13.0),
      observation("2026-11-24", null),
    ];
    expect(latestValidObservation(history)?.price_date).toBe("2026-11-20");
  });

  it("is independent of array order", () => {
    const history = [
      observation("2026-11-20", 13.0),
      observation("2026-11-01", 12.0),
    ];
    expect(latestValidObservation(history)?.price_date).toBe("2026-11-20");
  });

  it("returns null when every observation lacks a price", () => {
    expect(
      latestValidObservation([observation("2026-11-01", null), observation("2026-11-02", null)]),
    ).toBeNull();
  });

  it("keeps a legitimate zero as a valid price", () => {
    expect(latestValidObservation([observation("2026-11-01", 0)])?.price).toBe(0);
  });
});

describe("HistoricalPriceRow", () => {
  it("shows the historical price with its own observation date and a Historical marker", () => {
    const html = renderRow(latest({ price: null }), [
      observation("2026-11-10", 12.5),
      observation("2026-11-20", 13.0),
      observation("2026-11-24", null),
    ]);
    expect(html).toContain("EGP 13.00");
    expect(html).toContain("20 Nov 2026"); // date OF THE DISPLAYED price
    expect(html).not.toContain("24 Nov 2026");
    expect(html).toContain("Historical");
  });

  it("never presents a historical price as the current one", () => {
    const html = renderRow(latest({ price: null }), [observation("2026-11-20", 13.0)]);
    expect(html).toContain("Historical");
  });

  it("shows an em dash with an explanation when no valid price exists", () => {
    const html = renderRow(latest({ price: null }), [
      observation("2026-11-20", null),
      observation("2026-11-24", null),
    ]);
    expect(html).toContain("—");
    expect(html).toContain("No valid price available");
    expect(html).not.toContain("No recent price");
    const priceCell = html.match(/<td[^>]*data-label="Price"[^>]*>(.*?)<\/td>/)?.[1] ?? "";
    expect(priceCell).not.toContain("EGP");
  });

  it("never turns unit_price into the displayed package price", () => {
    // latest has no price but a unit price; no history exists at all
    const html = renderRow(latest({ price: null, unit_price: 13.57 }), []);
    // No valid observation exists, so neither price column gets a stale value.
    expect(html).not.toContain("EGP 13.57");
    expect(html).toContain('data-label="Unit price" class="num">N/A</td>');
    expect(html).toContain("—");
    const priceCell = html.match(/<td[^>]*data-label="Price"[^>]*>(.*?)<\/td>/)?.[1] ?? "";
    expect(priceCell).not.toContain("EGP");
  });

  it("uses the displayed observation's unit price and date together", () => {
    const html = renderRow(latest({ price: null, unit_price: 13.57 }), [
      observation("2026-11-20", 13.0, 18.57),
    ]);
    expect(html).toContain("EGP 13.00");
    expect(html).toContain("EGP 18.57"); // same observation's unit price
    expect(html).toContain("20 Nov 2026");
  });
});

describe("HistoricalPriceRow loading", () => {
  it("shows loading instead of claiming no valid price before history arrives", () => {
    const html = renderToStaticMarkup(
      <table>
        <tbody>
          <HistoricalPriceRow
            row={latest({ price: null, unit_price: 13.57 })}
            isSelected={false}
            onSelect={() => {}}
            history={[]}
            historyLoading
          />
        </tbody>
      </table>,
    );
    expect(html).toContain("Loading history");
    expect(html).not.toContain("No valid price available");
    expect(html).not.toContain("EGP 13.57");
  });
});
describe("SimpleProductRow", () => {
  it("displays a valid latest price even when the observation is older than 7 days", () => {
    // 2025-01-01 is far beyond any recency window: the price must still show.
    const html = renderToStaticMarkup(
      <table>
        <tbody>
          <SimpleProductRow
            row={latest({ price: 13.57, price_date: "2025-01-01" })}
            isSelected={false}
            onSelect={() => {}}
          />
        </tbody>
      </table>,
    );
    expect(html).toContain("EGP 13.57");
    expect(html).toContain("01 Jan 2025"); // the observation's own date
    expect(html).not.toContain("No recent price");
  });
});

describe("Commodity Prices table markup", () => {
  const html = renderToStaticMarkup(<CommodityPricesPage />);

  it("renders one colgroup column per table column", () => {
    const cols = html.match(/<col\b/g) ?? [];
    expect(cols.length).toBe(6);
    const headers = html.match(/<th\b/g) ?? [];
    expect(headers.length).toBe(6);
    // the first body row has one cell per column too
    const firstRow = html.match(/<tbody>(.*?)<\/tr>/s)?.[1] ?? "";
    expect((firstRow.match(/<td\b/g) ?? []).length).toBe(6);
  });

  it("marks the PRICE header and cells with the numeric alignment class", () => {
    expect(html).toMatch(/<th[^>]*class="num"[^>]*>Price<\/th>/);
    expect(html).toMatch(/<td[^>]*data-label="Price"[^>]*class="num"/);
  });

  it("marks the UNIT PRICE header and cells with the numeric alignment class", () => {
    expect(html).toMatch(/<th[^>]*class="num"[^>]*>Unit price<\/th>/);
    expect(html).toMatch(/<td[^>]*data-label="Unit price"[^>]*class="num"/);
  });

  it("keeps PRODUCT and CATEGORY headers and cells non-numeric (left)", () => {
    for (const label of ["Product", "Category"]) {
      expect(html).toMatch(new RegExp(`<th[^>]*>${label}</th>`));
      expect(html).toMatch(new RegExp(`<td[^>]*data-label="${label}"(?![^>]*class="num")`));
    }
  });

  it("keeps LAST OBSERVED and SOURCE headers and cells non-numeric (left)", () => {
    for (const label of ["Last observed", "Source"]) {
      expect(html).toMatch(new RegExp(`<th[^>]*>${label}</th>`));
      expect(html).toMatch(new RegExp(`<td[^>]*data-label="${label}"(?![^>]*class="num")`));
    }
  });

  it("orders body cells exactly like the headers", () => {
    const headers = [...html.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((m) => m[1]);
    const firstRow = html.match(/<tbody>(.*?)<\/tr>/s)?.[1] ?? "";
    const labels = [...firstRow.matchAll(/data-label="([^"]+)"/g)].map((m) => m[1]);
    expect(headers).toEqual([
      "Product",
      "Category",
      "Price",
      "Unit price",
      "Last observed",
      "Source",
    ]);
    expect(labels).toEqual(headers);
  });
});
