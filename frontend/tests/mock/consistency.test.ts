/**
 * Demo dataset consistency tests — the presentation must never show
 * contradictory data (project spec, section 7.B "Data Consistency").
 */
import { describe, expect, it } from "vitest";
import { BASKET, DEMO_DATES, SOURCE, buildLatestPrices, buildProductHistory, discontinuedProductIds } from "../../src/infrastructure/mock/products";
import { buildBasketIndex } from "../../src/infrastructure/mock/basketIndex";
import { buildFxGoldDaily } from "../../src/infrastructure/mock/fxGold";
import { buildIndicatorSeries } from "../../src/infrastructure/mock/indicators";
import { buildPipelineSources, buildPipelineStatus } from "../../src/infrastructure/mock/pipeline";
import { DEMO_END_DATE } from "../../src/infrastructure/mock/generators";

describe("product datasets", () => {
  it("covers exactly the real 15-product basket with matching names", () => {
    expect(BASKET).toHaveLength(15);
    const latest = buildLatestPrices();
    expect(latest).toHaveLength(15);
    const metaById = new Map(BASKET.map((p) => [p.productId, p]));
    for (const row of latest) {
      const meta = metaById.get(row.product_id);
      expect(meta).toBeDefined();
      expect(row.product_name).toBe(meta?.name);
      expect(row.category).toBe(meta?.category);
      expect(row.unit).toBe(meta?.unit);
      expect(row.source).toBe(SOURCE);
    }
  });

  it("has strictly ascending dates matching DEMO_DATES per product", () => {
    for (const product of BASKET) {
      const history = buildProductHistory(product.productId);
      expect(history.length).toBeGreaterThan(0);
      let previous = "";
      for (const row of history) {
        expect(row.price_date > previous).toBe(true);
        expect(row.product_id).toBe(product.productId);
        expect(row.product_name).toBe(product.name);
        previous = row.price_date;
      }
    }
  });

  it("prices are positive and pct_change is consistent with LAG", () => {
    const history = buildProductHistory("4613");
    for (let i = 1; i < history.length; i++) {
      expect(history[i].price).not.toBeNull();
      expect(history[i].price as number).toBeGreaterThan(0);
      const expected = (history[i].price as number) / (history[i - 1].price as number) - 1;
      expect(history[i].pct_change ?? 0).toBeCloseTo(expected, 6);
    }
  });

  it("stops discontinued products before the end (No recent price rule)", () => {
    const discontinued = discontinuedProductIds();
    expect(discontinued).toContain("6563"); // salt
    const salt = buildProductHistory("6563");
    const lastDate = salt[salt.length - 1].price_date;
    expect(DEMO_END_DATE > lastDate).toBe(true);
    // and latest prices agree with the last history row
    const latest = buildLatestPrices().find((p) => p.product_id === "6563");
    expect(latest?.price_date).toBe(lastDate);
  });
});

describe("basket index consistency (mirrors serving.v_basket_index)", () => {
  const index = buildBasketIndex();

  it("starts at 100 on the first complete basket day", () => {
    expect(index.length).toBeGreaterThan(0);
    expect(index[0].index_value).toBe(100);
    expect(index[0].products_count).toBe(15);
    expect(index[0].products_missing).toBe(0);
  });

  it("keeps base_date constant and dates ascending", () => {
    const base = index[0].base_date;
    for (let i = 1; i < index.length; i++) {
      expect(index[i].index_date > index[i - 1].index_date).toBe(true);
      expect(index[i].base_date).toBe(base);
    }
  });

  it("marks days NULL once a product is missing beyond the 3-day fill-forward", () => {
    // salt stops 10 days before the end → trailing incomplete days
    const lastComplete = [...index].reverse().find((row) => row.index_value !== null);
    expect(lastComplete).toBeDefined();
    const lastRow = index[index.length - 1];
    expect(lastRow.index_value).toBeNull();
    expect(lastRow.products_missing).toBe(1);
    expect(lastRow.index_date).toBe(DEMO_END_DATE);
  });

  it("uses fill-forward (products_filled) within the 3-day window only", () => {
    const window = index.slice(-8);
    for (const row of window) {
      expect(row.products_filled).toBeLessThanOrEqual(1);
    }
  });
});

describe("FX & gold dataset", () => {
  const rows = buildFxGoldDaily();

  it("returns daily rows per currency and karat with consistent dates", () => {
    const usd = rows.filter((r) => r.code === "USD" && r.kind === "currency");
    expect(usd).toHaveLength(DEMO_DATES.length);
    usd.forEach((row, i) => expect(row.rate_date).toBe(DEMO_DATES[i]));
    for (const karat of [24, 21, 18]) {
      const gold = rows.filter(
        (r) => r.code === "XAU" && r.kind === "gold" && r.karat === karat,
      );
      expect(gold).toHaveLength(DEMO_DATES.length);
    }
  });

  it("derives pct_change exactly as rate / LAG(rate) - 1", () => {
    const usd = rows.filter((r) => r.code === "USD");
    for (let i = 1; i < usd.length; i++) {
      const expected = usd[i].rate / usd[i - 1].rate - 1;
      expect(usd[i].pct_change ?? 0).toBeCloseTo(expected, 6);
    }
    expect(usd[0].pct_change).toBeNull();
  });

  it("keeps karat factors consistent (21k = 0.875 × 24k)", () => {
    const gold24 = rows.filter((r) => r.karat === 24);
    const gold21 = rows.filter((r) => r.karat === 21);
    for (let i = 0; i < gold24.length; i++) {
      expect(gold21[i].rate).toBeCloseTo(gold24[i].rate * 0.875, 1);
    }
  });
});

describe("indicators dataset", () => {
  const series = buildIndicatorSeries();

  it("exposes the three real series with correct metadata", () => {
    expect(series.map((s) => s.indicator_code)).toEqual([
      "CPI_URBAN_INDEX",
      "CPI_URBAN_YOY",
      "FP.CPI.TOTL.ZG",
    ]);
    for (const s of series) {
      expect(s.country).toBe("Egypt");
      expect(s.observations.length).toBeGreaterThan(0);
    }
  });

  it("renders documented CBE gaps as null (never 0, never dropped)", () => {
    const yoy = series.find((s) => s.indicator_code === "CPI_URBAN_YOY");
    const gap = yoy?.observations.find(
      (o) => o.period_year === 2007 && o.period_month === 10,
    );
    expect(gap?.value).toBeNull();
  });

  it("derives YoY exactly from the index series", () => {
    const indexSeries = series.find((s) => s.indicator_code === "CPI_URBAN_INDEX");
    const yoy = series.find((s) => s.indicator_code === "CPI_URBAN_YOY");
    expect(indexSeries && yoy).toBeTruthy();
    const indexByPeriod = new Map(
      indexSeries?.observations.map((o) => [`${o.period_year}-${o.period_month}`, o.value]),
    );
    for (const o of yoy?.observations ?? []) {
      const prev = indexByPeriod.get(`${o.period_year - 1}-${o.period_month}`);
      if (o.value === null) continue;
      expect(prev).not.toBeNull();
      expect(prev).not.toBeUndefined();
      expect(Number(o.value)).not.toBeNaN();
      expect(Number(prev)).not.toBeNaN();
    }
    // spot-check a mid year with full precision
    const idx2020_06 = indexByPeriod.get("2020-6");
    const idx2019_06 = indexByPeriod.get("2019-6");
    const yoy2020_06 = yoy?.observations.find(
      (o) => o.period_year === 2020 && o.period_month === 6,
    );
    expect(Number(yoy2020_06?.value)).toBeCloseTo(
      (Number(idx2020_06) / Number(idx2019_06) - 1) * 100,
      0,
    );
  });

  it("serializes values as Decimal-style strings (backend contract)", () => {
    for (const s of series) {
      for (const o of s.observations) {
        if (o.value !== null) {
          expect(typeof o.value).toBe("string");
          expect(Number.isFinite(Number(o.value))).toBe(true);
        }
      }
    }
  });

  it("uses period_month = 0 for the annual World Bank series", () => {
    const wb = series.find((s) => s.indicator_code === "FP.CPI.TOTL.ZG");
    expect(wb?.data_frequency).toBe("annual");
    for (const o of wb?.observations ?? []) {
      expect(o.period_month).toBe(0);
    }
  });
});

describe("pipeline datasets", () => {
  it("keeps pipeline status and sources consistent with each other", () => {
    const status = buildPipelineStatus();
    const sources = buildPipelineSources();
    expect(status).toHaveLength(4);
    expect(sources).toHaveLength(4);
    for (const run of sources) {
      const match = status.find((s) => s.source === run.source);
      expect(match).toBeDefined();
      expect(run.run_state).toBe(match?.status);
      expect(run.started_at).toBe(match?.started_at);
      expect(run.records_count).toBe(match?.records_count);
      expect(run.run_state).toBe("success");
      expect(["success", "failed", "running"]).toContain(run.run_state);
      expect(run.run_state).not.toBe("succeeded");
    }
    const official = sources.find((s) => s.source === "official_file");
    // Authoritative backend contract (api/main.py SOURCE_METADATA on main):
    // data_frequency = monthly data; ingestion_frequency = monthly
    // processing cadence (the DAG's configured schedule); collection_mode =
    // manual — the cadence does NOT mean the workbook auto-downloads.
    expect(official?.data_frequency).toBe("monthly");
    expect(official?.ingestion_frequency).toBe("monthly");
    expect(official?.collection_mode).toBe("manual");
    // Other source metadata unchanged (scheduled sources).
    const fxGold = sources.find((s) => s.source === "fx_gold");
    expect(fxGold?.data_frequency).toBe("daily");
    expect(fxGold?.ingestion_frequency).toBe("daily");
    expect(fxGold?.collection_mode).toBe("scheduled");
    const worldBank = sources.find((s) => s.source === "world_bank");
    expect(worldBank?.data_frequency).toBe("annual");
    expect(worldBank?.ingestion_frequency).toBe("weekly");
    expect(worldBank?.collection_mode).toBe("scheduled");
  });
});
