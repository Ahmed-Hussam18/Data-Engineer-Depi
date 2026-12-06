/**
 * Small shared presentation components: badges, KPI card, state blocks.
 */
import type { ReactNode } from "react";
import type { DataSourceLabel } from "../../domain/models";

/** Live / Demo / backend-fallback / unknown indicator badge. */
export function DataSourceBadge({ source }: { source: DataSourceLabel | null }) {
  if (source === null) return null;
  if (source === "demo") {
    return <span className="badge badge--demo">Demo data</span>;
  }
  if (source === "demo_fallback") {
    return (
      <span className="badge badge--warn" title="Served from the backend's demo fallback database">
        Backend demo fallback
      </span>
    );
  }
  if (source === "unknown") {
    return (
      <span className="badge badge--muted" title="The backend did not report which database served this response">
        Unknown source
      </span>
    );
  }
  return (
    <span className="badge badge--live" title="Served from the primary backend database">
      Live data
    </span>
  );
}

interface KpiCardProps {
  label: string;
  value: string;
  /** Delta rendered as the light-green chip next to the value (reference). */
  delta?: number | null;
  /** Muted sub line under the value (e.g. "EGP per USD"). */
  sub?: string;
  /** Small neutral chip under the value (e.g. "Monthly" / "Annual"). */
  subChip?: string | null;
  /** 2–3 line muted description (e.g. the basket index note). */
  description?: string;
  /** Small muted footer lines under the divider (source / date). */
  footerLines?: string[];
  /** Small green dot in the card's top-right corner (pipeline card). */
  dot?: boolean;
  /** Honest state badges (loading / API error / empty). */
  children?: ReactNode;
}

/**
 * Compact KPI tile matching the reference design: small muted label, large
 * dark value (with optional delta chip), sub line or chip, optional
 * description, and a divider + small muted footer lines.
 */
export function KpiCard({
  label,
  value,
  delta,
  sub,
  subChip,
  description,
  footerLines = [],
  dot,
  children,
}: KpiCardProps) {
  return (
    <div className="card kpi">
      <span className="kpi__label">
        {label}
        {dot && <i className="kpi__dot" aria-hidden="true" />}
      </span>
      <span className="kpi__value-row">
        <span className="kpi__value">{value}</span>
        {delta !== null && delta !== undefined && (
          <span className={`kpi__delta-chip ${delta >= 0 ? "is-up" : "is-down"}`}>
            {delta >= 0 ? "+" : "−"}
            {Math.abs(delta).toFixed(2)}%
          </span>
        )}
      </span>
      {sub && <span className="kpi__sub">{sub}</span>}
      {subChip && <span className="kpi__sub-chip">{subChip}</span>}
      {description && <span className="kpi__description">{description}</span>}
      {children}
      {footerLines.length > 0 && (
        <span className="kpi__footer">
          {footerLines.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </span>
      )}
    </div>
  );
}

export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="state-block" role="status">
      <div className="spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function ErrorState({ message }: { message: string }) {
  return (
    <div className="state-block state-block--error" role="alert">
      <span className="badge badge--err">Error</span>
      <span>{message}</span>
      <small>
        Check that the backend is running, or switch to Demo Mode from the
        mode switch. The app does not switch modes automatically.
      </small>
    </div>
  );
}

export function EmptyState({ message }: { message: string }) {
  return (
    <div className="state-block">
      <span>{message}</span>
    </div>
  );
}
