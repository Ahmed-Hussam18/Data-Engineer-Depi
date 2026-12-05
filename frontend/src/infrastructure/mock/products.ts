/**
 * Demo dataset — the 15-product Metro staple basket.
 *
 * Product IDs, names and URLs come from the REAL project basket
 * (src/connectors/static_site.py BASKET and sql/46_basket_weights_seed.sql).
 * Weights are equal (1/15), matching the warehouse seed.
 *
 * Prices are realistic EGP staple prices with a deterministic upward drift
 * (Egyptian food inflation) plus a seasonal wave — no runtime randomness.
 *
 * Consistency feature: "salt" (6563) stops being observed 10 days before the
 * dataset end. The basket index builder applies the same 3-day fill-forward
 * as serving.v_basket_index, so the index correctly reports NULL after the
 * fill-forward window — and the prices page shows "No recent price" for it.
 */
import type { LatestPrice, PriceHistoryPoint } from "../../domain/models";
import { hashString } from "../../domain/calculations";
import { DEMO_DATES, pctChange, round2, roundStep, wave } from "./generators";

export interface BasketProduct {
  productId: string;
  name: string;
  category: string;
  unit: string;
  /** Latest realistic EGP pack price (dataset end date). */
  basePrice: number;
  /** Approximate annual food-inflation drift for the series. */
  annualDrift: number;
  /** Rounding step for the generated prices. */
  step: number;
  /** Days before the end date when observations stop (0 = up to the end). */
  stopsAfter?: number;
}

export const SOURCE = "static_site";

/** Mirrors src/connectors/static_site.py BASKET with realistic Dec-2026 EGP prices. */
export const BASKET: BasketProduct[] = [
  { productId: "4613",  name: "Al-Doha Egyptian White Rice – 1kg",        category: "Grains",   unit: "1 kg",  basePrice: 40.0,  annualDrift: 0.16, step: 0.25 },
  { productId: "6896",  name: "Rehana White Sugar – 1kg",                 category: "Grains",   unit: "1 kg",  basePrice: 44.5,  annualDrift: 0.12, step: 0.25 },
  { productId: "6565",  name: "Al-Doha Fine Flour – 1kg",                 category: "Grains",   unit: "1 kg",  basePrice: 25.5,  annualDrift: 0.14, step: 0.25 },
  { productId: "4408",  name: "Regina Spaghetti Pasta 1.6mm – 400g",      category: "Grains",   unit: "400 g", basePrice: 19.0,  annualDrift: 0.12, step: 0.25 },
  { productId: "27685", name: "Metro Yellow Lentil – 500g",               category: "Pulses",   unit: "500 g", basePrice: 41.0,  annualDrift: 0.18, step: 0.25 },
  { productId: "27687", name: "Metro White Beans – 500g",                 category: "Pulses",   unit: "500 g", basePrice: 46.0,  annualDrift: 0.18, step: 0.25 },
  { productId: "3513",  name: "Harvest Plain Fava Beans – 400g",          category: "Pulses",   unit: "400 g", basePrice: 28.0,  annualDrift: 0.10, step: 0.25 },
  { productId: "9478",  name: "Metro Eggs White – 30 pcs",                category: "Protein",  unit: "30 pcs", basePrice: 138.0, annualDrift: 0.22, step: 1.0 },
  { productId: "5522",  name: "El-Arosa Dust Tea – 250g",                 category: "Pantry",   unit: "250 g", basePrice: 56.0,  annualDrift: 0.15, step: 0.5 },
  { productId: "6563",  name: "Cook's Iodized Table Salt – 700g",         category: "Pantry",   unit: "700 g", basePrice: 9.0,   annualDrift: 0.08, step: 0.25, stopsAfter: 10 },
  { productId: "25799", name: "Labanita Full-Cream Milk Tetra – 1L",       category: "Dairy",    unit: "1 L",   basePrice: 43.0,  annualDrift: 0.15, step: 0.5 },
  { productId: "4226",  name: "California Garden Solid Tuna – 185g",      category: "Pantry",   unit: "185 g", basePrice: 36.0,  annualDrift: 0.12, step: 0.5 },
  { productId: "2895",  name: "Feta Cheese – 1kg",                        category: "Dairy",    unit: "1 kg",  basePrice: 155.0, annualDrift: 0.20, step: 0.5 },
  { productId: "33084", name: "Whole Chicken – 1kg",                      category: "Protein",  unit: "1 kg",  basePrice: 118.0, annualDrift: 0.25, step: 1.0 },
  { productId: "41062", name: "Alexandria Ghee – 450g",                   category: "Dairy",    unit: "450 g", basePrice: 96.0,  annualDrift: 0.17, step: 0.5 },
];

/** Unit price per kg/L derived from the pack price and pack size. */
function unitPriceFor(product: BasketProduct, packPrice: number): number {
  const match = product.unit.match(/^([\d.]+)\s*(kg|g|L|pcs)$/);
  if (!match) return packPrice;
  const quantity = Number(match[1]);
  const unit = match[2];
  if (unit === "g") return round2((packPrice / quantity) * 1000);
  if (unit === "pcs") return round2(packPrice / quantity);
  return round2(packPrice / quantity);
}

/** Deterministic price for a product on day `t` (0 = oldest, N-1 = newest). */
export function priceAt(product: BasketProduct, t: number, totalDays: number): number {
  const seed = hashString(product.productId);
  const progress = t / (totalDays - 1);
  const drift = 1 + product.annualDrift * progress;
  const seasonal = 1 + 0.015 * wave(t, seed);
  return roundStep(product.basePrice * drift * seasonal, product.step);
}

// re-exported for tests that scope the demo calendar to the product dataset
export { DEMO_DATES };

/** Last date index for a product (exclusive end), respecting stopsAfter. */
function lastDateIndex(product: BasketProduct): number {
  return product.stopsAfter ? DEMO_DATES.length - product.stopsAfter : DEMO_DATES.length;
}

/** GET /products/{id}/history — full deterministic history per product. */
export function buildProductHistory(productId: string): PriceHistoryPoint[] {
  const product = BASKET.find((p) => p.productId === productId);
  if (!product) return [];
  const end = lastDateIndex(product);
  const points: PriceHistoryPoint[] = [];
  let previous: number | null = null;
  for (let t = 0; t < end; t++) {
    const price = priceAt(product, t, DEMO_DATES.length);
    points.push({
      product_id: product.productId,
      product_name: product.name,
      category: product.category,
      source: SOURCE,
      price_date: DEMO_DATES[t],
      price,
      unit_price: unitPriceFor(product, price),
      pct_change: pctChange(previous, price),
    });
    previous = price;
  }
  return points;
}

/** GET /prices/latest — latest observation per product per source. */
export function buildLatestPrices(): LatestPrice[] {
  return BASKET.map((product) => {
    const end = lastDateIndex(product);
    const t = end - 1;
    const price = priceAt(product, t, DEMO_DATES.length);
    return {
      product_id: product.productId,
      product_name: product.name,
      category: product.category,
      unit: product.unit,
      source: SOURCE,
      price_date: DEMO_DATES[t],
      price,
      unit_price: unitPriceFor(product, price),
    };
  });
}

/** Product IDs that stopped being observed before the dataset end. */
export function discontinuedProductIds(): string[] {
  return BASKET.filter((p) => p.stopsAfter).map((p) => p.productId);
}
