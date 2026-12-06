/**
 * Responsive SVG line chart (presentation only).
 *
 * - Measures its container with ResizeObserver, so charts resize with
 *   their containers (no fixed pixel widths).
 * - Null values create real gaps (missing data is never drawn as 0).
 * - Time-based x scale (correct for daily, monthly and annual data mixed
 *   in the same chart, e.g. Compare & Analyze).
 * - Native <title> tooltips; a lightweight hover guide shows the values
 *   at the nearest date with "N/A" for missing points.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SeriesPoint } from "../../domain/calculations";
import { formatDate, formatValue } from "../../domain/format";

export interface ChartSeries {
  label: string;
  color: string;
  points: SeriesPoint[];
}

interface LineChartProps {
  series: ChartSeries[];
  height?: number;
  formatY?: (value: number) => string;
  /** Optional custom x-axis label formatting (defaults to "01 Nov" style). */
  xLabelFormat?: (date: string) => string;
}

const PAD = { top: 12, right: 14, bottom: 24, left: 50 };

function niceTicks(min: number, max: number, count = 4): number[] {
  if (min === max) {
    const bump = min === 0 ? 1 : Math.abs(min) * 0.1;
    return [min - bump, min, min + bump];
  }
  const span = max - min;
  const rawStep = span / count;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const step =
    [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= rawStep) ??
    10 * magnitude;
  const start = Math.floor(min / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + step / 2; v += step) ticks.push(v);
  return ticks;
}

export { niceTicks };

export function LineChart({
  series,
  height = 240,
  formatY = formatValue,
  xLabelFormat = (date: string) => formatDate(date).slice(0, 6),
}: LineChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hoverX, setHoverX] = useState<number | null>(null);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0;
      setWidth(w);
    });
    observer.observe(element);
    setWidth(element.getBoundingClientRect().width);
    return () => observer.disconnect();
  }, []);

  const allPoints = useMemo(
    () => series.flatMap((s) => s.points),
    [series],
  );

  const domain = useMemo(() => {
    const values = allPoints
      .map((p) => p.value)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    const times = allPoints.map((p) => Date.parse(`${p.date}T00:00:00Z`));
    if (values.length === 0) return null;
    let min = Math.min(...values);
    let max = Math.max(...values);
    if (min === max) {
      min -= Math.abs(min) * 0.05 || 1;
      max += Math.abs(max) * 0.05 || 1;
    } else {
      const pad = (max - min) * 0.06;
      min -= pad;
      max += pad;
    }
    return {
      tMin: Math.min(...times),
      tMax: Math.max(...times),
      vMin: min,
      vMax: max,
      ticks: niceTicks(min, max),
    };
  }, [allPoints]);

  const xScale = useCallback(
    (date: string): number => {
      if (!domain) return 0;
      const t = Date.parse(`${date}T00:00:00Z`);
      const inner = width - PAD.left - PAD.right;
      return PAD.left + ((t - domain.tMin) / (domain.tMax - domain.tMin || 1)) * inner;
    },
    [domain, width],
  );

  const yScale = useCallback(
    (value: number): number => {
      if (!domain) return 0;
      const inner = height - PAD.top - PAD.bottom;
      return (
        PAD.top + (1 - (value - domain.vMin) / (domain.vMax - domain.vMin)) * inner
      );
    },
    [domain, height],
  );

  if (!domain) return null;

  // one path per series, split into non-null runs (gaps stay gaps)
  const paths = series.map((s) => {
    const runs: string[] = [];
    let current = "";
    for (const p of s.points) {
      if (p.value === null) {
        if (current) runs.push(current);
        current = "";
        continue;
      }
      const command = current ? "L" : "M";
      current += `${command}${xScale(p.date).toFixed(1)},${yScale(p.value).toFixed(1)} `;
    }
    if (current) runs.push(current);
    return { color: s.color, d: runs.join("") };
  });

  // dates for the hover guide (union of all series dates)
  const allDates = [...new Set(allPoints.map((p) => p.date))].sort();
  const hoveredDate =
    hoverX === null
      ? null
      : allDates.reduce<{ date: string; dist: number } | null>((best, date) => {
          const dist = Math.abs(xScale(date) - hoverX);
          return best === null || dist < best.dist ? { date, dist } : best;
        }, null);

  const hoverValues =
    hoveredDate === null
      ? null
      : series.map((s) => ({
          label: s.label,
          color: s.color,
          point: s.points.find((p) => p.date === hoveredDate.date) ?? null,
        }));

  const labelCount = width < 420 ? 2 : 3;
  const xLabels = allDates.length
    ? Array.from({ length: labelCount }, (_, i) => {
        const idx = Math.round((i / (labelCount - 1)) * (allDates.length - 1));
        return allDates[idx];
      }).filter((v, i, a) => a.indexOf(v) === i)
    : [];

  return (
    <div className="chart-container" ref={containerRef}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          role="img"
          aria-label="Time series line chart"
          onMouseMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            setHoverX(e.clientX - rect.left);
          }}
          onMouseLeave={() => setHoverX(null)}
        >
          {/* y grid + labels (only within the plot area, no clipping) */}
          {domain.ticks
            .filter(
              (tick) =>
                yScale(tick) >= PAD.top - 0.5 &&
                yScale(tick) <= height - PAD.bottom + 0.5,
            )
            .map((tick) => (
            <g key={tick}>
              <line
                x1={PAD.left}
                x2={width - PAD.right}
                y1={yScale(tick)}
                y2={yScale(tick)}
                stroke="var(--line-soft)"
                strokeWidth="1"
              />
              <text
                x={PAD.left - 8}
                y={yScale(tick) + 3}
                textAnchor="end"
                fontSize="10"
                fill="var(--ink-400)"
              >
                {formatY(tick)}
              </text>
            </g>
          ))}

          {/* x labels */}
          {xLabels.map((date) => (
            <text
              key={date}
              x={xScale(date)}
              y={height - 8}
              textAnchor="middle"
              fontSize="10"
              fill="var(--ink-400)"
            >
              {xLabelFormat(date)}
            </text>
          ))}

          {/* series paths */}          {paths.map((p, i) => (
            <path
              key={series[i].label}
              d={p.d}
              fill="none"
              stroke={p.color}
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}

          {/* hover guide */}
          {hoveredDate && (
            <g>
              <line
                x1={xScale(hoveredDate.date)}
                x2={xScale(hoveredDate.date)}
                y1={PAD.top}
                y2={height - PAD.bottom}
                stroke="var(--line)"
                strokeDasharray="3 3"
              />
              {hoverValues?.map(({ label, color, point }) =>
                point && point.value !== null ? (
                  <circle
                    key={label}
                    cx={xScale(point.date)}
                    cy={yScale(point.value)}
                    r="3.5"
                    fill={color}
                  />
                ) : null,
              )}
            </g>
          )}
        </svg>
      )}

      {/* hover tooltip (HTML overlay for crisp text) */}
      {hoverValues && hoveredDate && (
        <div
          className="chart-tooltip"
          style={{
            position: "absolute",
            top: PAD.top,
            left: Math.min(
              Math.max((xScale(hoveredDate.date) ?? 0) + 10, 4),
              Math.max(width - 150, 4),
            ),
            background: "var(--surface)",
            border: "1px solid var(--line)",
            borderRadius: 8,
            padding: "0.4rem 0.6rem",
            fontSize: "var(--text-xs)",
            boxShadow: "var(--shadow)",
            pointerEvents: "none",
            zIndex: 5,
            minWidth: 130,
          }}
        >
          <div style={{ fontWeight: 600, marginBottom: 2 }}>
            {formatDate(hoveredDate.date)}
          </div>
          {hoverValues.map(({ label, color, point }) => (
            <div
              key={label}
              style={{ display: "flex", alignItems: "center", gap: 6 }}
            >
              <i
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 2,
                  background: color,
                  display: "inline-block",
                }}
              />
              <span
                style={{
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  maxWidth: 110,
                }}
              >
                {label}
              </span>
              <b style={{ marginLeft: "auto" }}>
                {point?.value === null || point === null
                  ? "N/A"
                  : formatY(point.value)}
              </b>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
