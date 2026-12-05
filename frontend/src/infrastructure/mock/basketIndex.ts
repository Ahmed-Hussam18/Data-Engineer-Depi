/**
 * Demo dataset — basket price index.
 *
 * Reimplements EXACTLY the algorithm of serving.v_basket_index
 * (sql/60_serving.sql) so the demo series is internally consistent with the
 * demo product histories:
 *   Index_t = 100 * SUM( w_i * p_i,t / p_i,0 ),  SUM(w_i) = 1
 * - p_i,t = average price of product i over all sources on day t
 * - fill-forward: a product without a price takes its last price from the
 *   previous 3 days (same 3-day window as the SQL)
 * - base date = first day on which EVERY basket product has a price
 * - a day where some product is still missing after fill-forward gets
 *   index_value NULL, so the gap stays visible and nothing is invented
 *
 * The equal weights (1/15) come from sql/46_basket_weights_seed.sql.
 */
import type { BasketIndexPoint } from "../../domain/models";
import { BASKET, DEMO_DATES, priceAt } from "./products";

const FILL_FORWARD_DAYS = 3; // same window as serving.v_basket_index
const WEIGHT = 1 / BASKET.length; // equal weights, normalized

/**
 * Average price per product per day across sources (single source here,
 * but the average mirrors the SQL for future multi-source support).
 */
function observedPrices(): Map<string, (number | null)[]> {
  const byProduct = new Map<string, (number | null)[]>();
  for (const product of BASKET) {
    const end =
      product.stopsAfter ? DEMO_DATES.length - product.stopsAfter : DEMO_DATES.length;
    const series: (number | null)[] = [];
    for (let t = 0; t < DEMO_DATES.length; t++) {
      series.push(t < end ? priceAt(product, t, DEMO_DATES.length) : null);
    }
    byProduct.set(product.productId, series);
  }
  return byProduct;
}

export function buildBasketIndex(): BasketIndexPoint[] {
  const observed = observedPrices();

  // last observed date index per product (as in the `marked` CTE)
  const lastObserved: number[] = [];
  for (const product of BASKET) {
    let last = -1;
    const series = observed.get(product.productId) as (number | null)[];
    for (let t = 0; t < DEMO_DATES.length; t++) {
      if (series[t] !== null) last = t;
    }
    lastObserved.push(last);
  }

  // base date: first day on which EVERY product has a price
  let baseIndex = -1;
  outer: for (let t = 0; t < DEMO_DATES.length; t++) {
    for (const product of BASKET) {
      const series = observed.get(product.productId) as (number | null)[];
      if (series[t] === null) continue outer;
    }
    baseIndex = t;
    break outer;
  }
  if (baseIndex === -1) return [];

  const basePrices = new Map<string, number>();
  for (const product of BASKET) {
    const series = observed.get(product.productId) as (number | null)[];
    basePrices.set(product.productId, series[baseIndex] as number);
  }

  const points: BasketIndexPoint[] = [];
  for (let t = baseIndex; t < DEMO_DATES.length; t++) {
    let sum = 0;
    let priced = 0;
    let filled = 0;
    for (const product of BASKET) {
      const series = observed.get(product.productId) as (number | null)[];
      let price = series[t];
      let observedOn = t;
      if (price === null) {
        const last = lastObserved[BASKET.indexOf(product)];
        // fill-forward: last real price, at most FILL_FORWARD_DAYS back
        if (last >= 0 && last >= t - FILL_FORWARD_DAYS && last < t) {
          price = series[last];
          observedOn = last;
        }
      }
      if (price !== null) {
        sum += WEIGHT * (price / (basePrices.get(product.productId) as number));
        priced += 1;
        if (observedOn < t) filled += 1;
      }
    }
    points.push({
      index_date: DEMO_DATES[t],
      index_value:
        priced === BASKET.length ? Math.round(sum * 100 * 100) / 100 : null,
      products_count: priced,
      products_missing: BASKET.length - priced,
      products_filled: filled,
      base_date: DEMO_DATES[baseIndex],
    });
  }
  return points;
}
