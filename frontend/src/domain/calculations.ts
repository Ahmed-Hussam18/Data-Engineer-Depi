/**
 * Domain calculations — pure functions, no I/O, shared by Live and Demo modes.
 *
 * The backend owns date alignment (sql/60_serving.sql) and NULL semantics;
 * the frontend owns the "normalize to base = 100" calculation required for
 * Compare & Analyze (task: "Normalization with base = 100 is performed in
 * the frontend"). These functions never fabricate values: null observations
 * stay null and create visible gaps.
 */

export interface SeriesPoint {
  date: string; // ISO date "YYYY-MM-DD"
  value: number | null;
}

export interface NormalizedSeries {
  label: string;
  points: SeriesPoint[];
}

/**
 * Normalize one or more series so each starts at 100 on its first
 * non-null value (base = 100). Series with no usable observation are
 * returned as all-null points (rendered as gaps / "N/A", never 0).
 */
export function normalizeBase100(
  series: { label: string; points: SeriesPoint[] }[],
): NormalizedSeries[] {
  return series.map(({ label, points }) => {
    const firstIndex = points.findIndex((p) => p.value !== null);
    if (firstIndex === -1) {
      return {
        label,
        points: points.map((p) => ({ date: p.date, value: null })),
      };
    }
    const base = points[firstIndex].value as number;
    if (base === 0) {
      // A legitimate 0 base cannot be divided by; keep values null rather
      // than producing Infinity. Zero is a real value, not a missing one.
      return {
        label,
        points: points.map((p) => ({ date: p.date, value: null })),
      };
    }
    return {
      label,
      points: points.map((p) => ({
        date: p.date,
        value: p.value === null ? null : (p.value / base) * 100,
      })),
    };
  });
}

/** Slice a series to the last `days` calendar days ending at the last point. */
export function sliceLastDays(
  points: SeriesPoint[],
  days: number,
): SeriesPoint[] {
  if (points.length === 0 || days <= 0) return points.slice();
  const last = points[points.length - 1].date;
  const cutoff = addDays(last, -(days - 1));
  return points.filter((p) => p.date >= cutoff);
}

/** ISO date arithmetic on "YYYY-MM-DD" strings (UTC-safe). */
export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * Percentage change between the first and last non-null values of a series.
 * Returns null when there are fewer than two observations — never 0.
 */
export function pctChangeOver(points: SeriesPoint[]): number | null {
  let first: number | null = null;
  let last: number | null = null;
  let count = 0;
  for (const p of points) {
    if (p.value !== null) {
      count += 1;
      if (first === null) first = p.value;
      last = p.value;
    }
  }
  if (count < 2 || first === null || last === null || first === 0) return null;
  return (last / first - 1) * 100;
}

/**
 * Recency rule for the Commodity Prices page: a product whose latest
 * observation is older than `maxAgeDays` (default 7) has "No recent price".
 */
export const RECENT_PRICE_MAX_AGE_DAYS = 7;

export function hasRecentPrice(
  priceDate: string | null,
  referenceDate: string,
  maxAgeDays: number = RECENT_PRICE_MAX_AGE_DAYS,
): boolean {
  if (priceDate === null) return false;
  return priceDate >= addDays(referenceDate, -maxAgeDays);
}

/** Whether a raw observation is a usable number (0 is a real value). */
export function isUsableValue(value: number | null | undefined): boolean {
  return value !== null && value !== undefined && Number.isFinite(value);
}

/**
 * Backend Decimal values arrive as JSON strings ("61.3"); convert with
 * Number() exactly like the API contract documentation instructs.
 */
export function decimalToNumber(value: string | number | null): number | null {
  if (value === null) return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Average of the non-null values, or null when there is none. */
export function mean(values: (number | null)[]): number | null {
  const usable = values.filter(isUsableValue) as number[];
  if (usable.length === 0) return null;
  return usable.reduce((a, b) => a + b, 0) / usable.length;
}

/** Deterministic string hash (FNV-1a) — used for stable demo phases. */
export function hashString(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
