/**
 * Responsive SVG bar chart (presentation only) — used for annual indicator
 * series. Null values render no bar (missing data is never drawn as 0).
 */
import { useEffect, useRef, useState } from "react";
import type { SeriesPoint } from "../../domain/calculations";
import { formatValue } from "../../domain/format";
import { niceTicks } from "./LineChart";

interface BarChartProps {
  points: SeriesPoint[];
  color?: string;
  height?: number;
  formatY?: (value: number) => string;
  formatLabel?: (date: string) => string;
}

const PAD = { top: 12, right: 10, bottom: 24, left: 46 };

export function BarChart({
  points,
  color = "var(--viz-1)",
  height = 220,
  formatY = formatValue,
  formatLabel,
}: BarChartProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      setWidth(entries[0]?.contentRect.width ?? 0);
    });
    observer.observe(element);
    setWidth(element.getBoundingClientRect().width);
    return () => observer.disconnect();
  }, []);

  const values = points
    .map((p) => p.value)
    .filter((v): v is number => v !== null && Number.isFinite(v));

  let min = Math.min(0, ...values);
  const max = Math.max(...values);
  if (min === max) min = 0;
  const ticks = niceTicks(min, max, 4);
  const innerWidth = width - PAD.left - PAD.right;
  const innerHeight = height - PAD.top - PAD.bottom;
  const barGap = Math.min(innerWidth / points.length / 4, 8);
  const barWidth = Math.max(innerWidth / points.length - barGap, 4);

  const yScale = (value: number): number =>
    PAD.top + (1 - (value - ticks[0]) / (ticks[ticks.length - 1] - ticks[0])) * innerHeight;

  /* The container MUST always render: the ResizeObserver measures it, so an
   * early `return null` while width is still 0 would prevent the observer
   * from ever attaching (charts could never appear). Mirrors LineChart,
   * which renders the container and only hides the SVG until measured. */
  return (
    <div className="chart-container" ref={containerRef}>
      {width > 0 && values.length > 0 && (
        <svg width={width} height={height} role="img" aria-label="Bar chart">
        {ticks.map((tick) => (
          <g key={tick}>
            <line
              x1={PAD.left}
              x2={width - PAD.right}
              y1={yScale(tick)}
              y2={yScale(tick)}
              stroke="var(--line-soft)"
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
        {points.map((p, i) => {
          if (p.value === null) return null;
          const x = PAD.left + (i * innerWidth) / points.length + barGap / 2;
          const y = yScale(p.value);
          return (
            <rect
              key={p.date}
              x={x}
              y={y}
              width={barWidth}
              height={PAD.top + innerHeight - y}
              rx="3"
              fill={color}
              opacity="0.85"
            >
              <title>{`${formatLabel ? formatLabel(p.date) : p.date}: ${formatY(p.value)}`}</title>
            </rect>
          );
        })}
        {points
          .filter((_, i) => i % Math.max(1, Math.ceil(points.length / 8)) === 0)
          .map((p) => {
            const i = points.indexOf(p);
            return (
              <text
                key={p.date}
                x={PAD.left + (i * innerWidth) / points.length + barGap / 2 + barWidth / 2}
                y={height - 8}
                textAnchor="middle"
                fontSize="10"
                fill="var(--ink-400)"
              >
                {formatLabel ? formatLabel(p.date) : p.date.slice(0, 4)}
              </text>
            );
          })}
        </svg>
      )}
    </div>
  );
}
