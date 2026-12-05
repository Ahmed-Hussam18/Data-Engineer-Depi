/**
 * Demo dataset — FX & gold daily rates.
 *
 * Shape mirrors serving.v_fx_gold_daily (sql/65_serving_fx_gold.sql):
 * one row per currency/karat per day with rate and day-over-day
 * pct_change (rate / LAG(rate) - 1). Rates are EGP per 1 USD / EUR and
 * EGP per GRAM (gold karat 24/21/18).
 *
 * Realistic path: USD/EGP ~48.3 → ~50.4 over the demo year with a mild
 * deterministic step pattern; gold tracks international gold with an
 * Egyptian-market premium, karats derived from the 24k gram rate.
 */
import type { FxGoldPoint } from "../../domain/models";
import { hashString } from "../../domain/calculations";
import { DEMO_DATES, pctChange, round2, wave } from "./generators";

const SOURCE_FX = "fx_gold";

interface CurrencySpec {
  code: string;
  kind: "currency" | "gold";
  karat: number | null;
  /** Rate on the first demo day. */
  startRate: number;
  /** Total upward drift across the demo year (EGP). */
  drift: number;
  /** Wave amplitude as a fraction of the rate. */
  volatility: number;
  /** Gold karats derive their rate from the 24k series by this factor. */
  factor?: number;
}

const SPECS: CurrencySpec[] = [
  { code: "USD", kind: "currency", karat: null, startRate: 48.35, drift: 2.05, volatility: 0.004 },
  { code: "EUR", kind: "currency", karat: null, startRate: 51.9,  drift: 2.3,  volatility: 0.005 },
  { code: "XAU", kind: "gold", karat: 24, startRate: 6480, drift: 640, volatility: 0.009 },
  { code: "XAU", kind: "gold", karat: 21, startRate: 5670, drift: 560, volatility: 0.009, factor: 0.875 },
  { code: "XAU", kind: "gold", karat: 18, startRate: 4860, drift: 480, volatility: 0.009, factor: 0.75 },
];

function rateFor(spec: CurrencySpec, t: number): number {
  if (spec.factor !== undefined) {
    const base = SPECS.find((s) => s.code === "XAU" && s.karat === 24) as CurrencySpec;
    return round2(rateFor(base, t) * spec.factor);
  }
  const n = DEMO_DATES.length;
  const progress = t / (n - 1);
  const seed = hashString(`${spec.code}:${spec.karat ?? ""}`);
  const wobble = 1 + spec.volatility * wave(t, seed);
  // mild step behavior for the currency: devaluations arrive in small jumps
  const steps = 1 + 0.0035 * Math.sin((2 * Math.PI * t) / 91);
  return round2((spec.startRate + spec.drift * progress) * wobble * steps);
}

/** Mirrors serving.v_fx_gold_daily. */
export function buildFxGoldDaily(): FxGoldPoint[] {
  const points: FxGoldPoint[] = [];
  for (const spec of SPECS) {
    let previous: number | null = null;
    for (let t = 0; t < DEMO_DATES.length; t++) {
      const rate = rateFor(spec, t);
      points.push({
        source: SOURCE_FX,
        code: spec.code,
        kind: spec.kind,
        karat: spec.karat,
        rate_date: DEMO_DATES[t],
        rate,
        pct_change: pctChange(previous, rate),
      });
      previous = rate;
    }
  }
  return points;
}
