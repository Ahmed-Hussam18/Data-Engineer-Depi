/**
 * Deterministic data-generation helpers for the Demo Mode datasets.
 *
 * Rules (project spec, section 7.B):
 * - No random values at runtime: every series is a closed-form function of
 *   its inputs, so the presentation always shows the same numbers.
 * - Internally consistent dates and values across datasets.
 */

/** The demo "today": every dataset ends on this date (fixed, not Date.now()). */
export const DEMO_END_DATE = "2026-12-04";

/** Shared demo calendar: 365 consecutive days ending at DEMO_END_DATE. */
export const DEMO_DATES: string[] = dateRange(DEMO_END_DATE, 365);

/** ISO "YYYY-MM-DD" list of `count` consecutive days ending at `endDate`. */
export function dateRange(endDate: string, count: number): string[] {  const dates: string[] = [];
  const d = new Date(`${endDate}T00:00:00Z`);
  for (let i = count - 1; i >= 0; i--) {
    const day = new Date(d);
    day.setUTCDate(d.getUTCDate() - i);
    dates.push(day.toISOString().slice(0, 10));
  }
  return dates;
}

/**
 * Smooth deterministic wave in [-1, 1] built from two sine phases.
 * `seed` should come from hashString(id) so each series has its own phase.
 */
export function wave(t: number, seed: number): number {
  const phase1 = (seed % 1000) / 1000 * Math.PI * 2;
  const phase2 = (seed % 977) / 977 * Math.PI * 2;
  return (
    0.7 * Math.sin((2 * Math.PI * t) / 47 + phase1) +
    0.3 * Math.sin((2 * Math.PI * t) / 13 + phase2)
  );
}

/** Round to the nearest step (e.g. 0.25 for staple prices), 2 decimals. */
export function roundStep(value: number, step: number): number {
  return Math.round(value / step) * step;
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Day-over-day pct change, same formula as the serving views:
 * rate / LAG(rate) - 1
 */
export function pctChange(prev: number | null, current: number | null): number | null {
  if (prev === null || current === null || prev === 0) return null;
  return current / prev - 1;
}
