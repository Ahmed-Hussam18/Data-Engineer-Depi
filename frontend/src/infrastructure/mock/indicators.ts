/**
 * Demo dataset — economic indicators.
 *
 * Shape mirrors the Pydantic response models of GET /indicators
 * (api/main.py: IndicatorSeries / IndicatorObservation):
 * - `value` is a Decimal serialized as a JSON STRING ("61.3") or null —
 *   exactly the backend convention. Consumers convert with Number().
 * - The CBE monthly series keep the DOCUMENTED source gaps
 *   (docs/sources.md): 2007-09..2008-06 and 2009-09..2010-06 are returned
 *   as NULL observations, exactly like the backend's monthly spine.
 * - CPI_URBAN_YOY is derived from CPI_URBAN_INDEX, so the two series are
 *   mathematically consistent.
 * - The World Bank annual series covers 2005..2025 like the real source.
 */
import type { IndicatorSeries } from "../../domain/models";
import { round2 } from "./generators";

const SOURCE_CBE = "official_file";
const SOURCE_WB = "world_bank";

/** Month list helper: every (year, month) from start to end inclusive. */
function monthSpine(
  startYear: number,
  startMonth: number,
  endYear: number,
  endMonth: number,
): { year: number; month: number }[] {
  const out: { year: number; month: number }[] = [];
  let [y, m] = [startYear, startMonth];
  while (y < endYear || (y === endYear && m <= endMonth)) {
    out.push({ year: y, month: m });
    m += 1;
    if (m > 12) {
      y += 1;
      m = 1;
    }
  }
  return out;
}

function isoDate(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, "0")}-01`;
}

/** Documented CBE publication gaps (never published, shown as NULL). */
function inDocumentedGap(year: number, month: number): boolean {
  return (
    (year === 2007 && month >= 9) ||
    (year === 2008 && month <= 6) ||
    (year === 2009 && month >= 9) ||
    (year === 2010 && month <= 6)
  );
}

/**
 * Deterministic monthly YoY inflation path (%), piecewise between realistic
 * Egyptian urban-inflation anchors: low 2000s, 2008 food shock, post-2016
 * float spike, the 2022-2023 surge (~38%) and gradual disinflation to ~12%
 * by late 2026.
 */
function yoyAnchorValue(year: number, month: number): number {
  // anchor year → annual average YoY (%)
  const anchors: [number, number][] = [
    [2005, 5.0], [2006, 7.5], [2007, 11.0], [2008, 18.5], [2009, 14.0],
    [2010, 11.5], [2011, 11.0], [2012, 8.5], [2013, 9.5], [2014, 9.0],
    [2015, 10.5], [2016, 14.0], [2017, 25.0], [2018, 14.5], [2019, 8.5],
    [2020, 5.0], [2021, 5.5], [2022, 14.0], [2023, 33.5], [2024, 26.0],
    [2025, 16.5], [2026, 12.5],
  ];
  const y = Math.min(Math.max(year, 2005), 2026);
  const idx = anchors.findIndex(([ay]) => ay === y);
  const [ay, av] = anchors[idx];
  const [by, bv] = anchors[Math.min(idx + 1, anchors.length - 1)];
  const frac = by === ay ? 0 : (month - 1) / 12;
  const value = av + (bv - av) * frac;
  // small deterministic seasonal bump
  const season = 0.6 * Math.sin((2 * Math.PI * (month - 1)) / 12);
  return round2(value + season);
}

function buildUrbanIndex(): { year: number; month: number; value: number | null }[] {
  const months = monthSpine(2005, 1, 2026, 10);
  // Chain monthly index values anchored at 2018-12 = 100 (series reference).
  const yoy = new Map<string, number>();
  for (const { year, month } of months) {
    yoy.set(`${year}-${month}`, yoyAnchorValue(year, month));
  }
  const index = new Map<string, number>();
  // forward fill from anchor, backward fill before it
  const anchorKey = "2018-12";
  // monthly growth implied by YoY: (1+g)^12 = 1+yoy/100
  const monthlyGrowth = (yoyPct: number) => Math.pow(1 + yoyPct / 100, 1 / 12);

  let value = 100;
  const ordered = months;
  const anchorPos = ordered.findIndex(
    ({ year, month }) => `${year}-${month}` === anchorKey,
  );
  index.set(anchorKey, value);
  for (let i = anchorPos + 1; i < ordered.length; i++) {
    const { year, month } = ordered[i];
    const g = monthlyGrowth(yoy.get(`${year}-${month}`) as number);
    value = value * g;
    index.set(`${year}-${month}`, value);
  }
  // backward
  let backValue = 100;
  for (let i = anchorPos - 1; i >= 0; i--) {
    const { year, month } = ordered[i + 1];
    const cur = ordered[i];
    const g = monthlyGrowth(yoy.get(`${year}-${month}`) as number);
    backValue = backValue / g;
    index.set(`${cur.year}-${cur.month}`, backValue);
  }

  return months.map(({ year, month }) => {
    const key = `${year}-${month}`;
    if (inDocumentedGap(year, month)) {
      return { year, month, value: null };
    }
    const raw = index.get(key);
    return raw === undefined
      ? { year, month, value: null }
      : { year, month, value: round2(raw * 100) / 100 };
  });
}

export function buildIndicatorSeries(): IndicatorSeries[] {
  const urbanIndex = buildUrbanIndex();
  const yoyFromIndex = urbanIndex.map(({ year, month, value }) => {
    if (inDocumentedGap(year, month)) {
      return { year, month, value: null };
    }
    const key = (y: number, m: number) =>
      urbanIndex.find((p) => p.year === y && p.month === m)?.value;
    const prev = key(year - 1, month);
    if (prev === null || prev === undefined || value === null) {
      return { year, month, value: null };
    }
    return { year, month, value: round2((value / prev - 1) * 100 * 10) / 10 };
  });

  const toObservations = (
    rows: { year: number; month: number; value: number | null }[],
  ) =>
    rows.map(({ year, month, value }) => ({
      period_year: year,
      period_month: month,
      period_date: isoDate(year, month),
      // Decimal-as-string convention from the backend contract:
      value: value === null ? null : String(value),
    }));

  const cbeUrbanIndex: IndicatorSeries = {
    source: SOURCE_CBE,
    indicator_code: "CPI_URBAN_INDEX",
    indicator_name: "Urban Consumer Price Index (2018 = 100)",
    unit: "index points",
    data_frequency: "monthly",
    collection_mode: "manual",
    country: "Egypt",
    observations: toObservations(urbanIndex),
  };

  const cbeUrbanYoY: IndicatorSeries = {
    source: SOURCE_CBE,
    indicator_code: "CPI_URBAN_YOY",
    indicator_name: "Urban Headline Inflation (YoY %)",
    unit: "percent",
    data_frequency: "monthly",
    collection_mode: "manual",
    country: "Egypt",
    observations: toObservations(yoyFromIndex),
  };

  // World Bank annual series (FP.CPI.TOTL.ZG) 2005..2025, values in %.
  const wbObservations = Array.from({ length: 21 }, (_, i) => {
    const year = 2005 + i;
    const value = yoyAnchorValue(year, 6);
    return {
      period_year: year,
      period_month: 0, // annual series convention (api/main.py)
      period_date: isoDate(year, 1),
      value: String(value),
    };
  });
  const worldBank: IndicatorSeries = {
    source: SOURCE_WB,
    indicator_code: "FP.CPI.TOTL.ZG",
    indicator_name: "Inflation, consumer prices (annual %)",
    unit: "percent",
    data_frequency: "annual",
    collection_mode: "scheduled",
    country: "Egypt",
    observations: wbObservations,
  };

  return [cbeUrbanIndex, cbeUrbanYoY, worldBank];
}
