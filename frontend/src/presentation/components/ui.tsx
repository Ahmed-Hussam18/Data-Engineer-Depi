/**
 * Small shared presentation components: badges, KPI card, state blocks.
 */
import type { ReactNode } from "react";
import type { DataSourceLabel } from "../../domain/models";
import { ArrowDownIcon, ArrowUpIcon } from "./Icons";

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
  delta?: number | null;
  meta?: string;
  children?: ReactNode;
}

export function KpiCard({ label, value, delta, meta, children }: KpiCardProps) {
  const deltaClass =
    delta === null || delta === undefined
      ? ""
      : delta >= 0
        ? "kpi__delta kpi__delta--up"
        : "kpi__delta kpi__delta--down";
  return (
    <div className="card kpi">
      <span className="kpi__label">{label}</span>
      <span className="kpi__value">{value}</span>
      <span className="kpi__meta">
        {delta !== null && delta !== undefined && (
          <span className={deltaClass}>
            {delta >= 0 ? <ArrowUpIcon size={12} /> : <ArrowDownIcon size={12} />}
            {`${Math.abs(delta).toFixed(1)}%`}
          </span>
        )}
        {meta && <span>{meta}</span>}
      </span>
      {children}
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

export function MissingEndpointState({ message }: { message: string }) {
  return (
    <div className="state-block state-block--error" role="alert">
      <span className="badge badge--warn">Backend endpoint not implemented</span>
      <span>{message}</span>
      <small>
        Demo Mode provides a clearly labeled simulated dataset for this view.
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
