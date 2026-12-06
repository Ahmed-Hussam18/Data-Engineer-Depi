/**
 * Centralized data-mode switch (presentation) — the ONLY UI control that
 * changes the Live/Demo mode; it delegates to the application-layer
 * DataModeContext, so Live selects the real backend repository and Demo the
 * deterministic demo repository exactly as before.
 *
 * Rendered as a compact, icon-based segmented control (Lucide-style icons
 * with tooltips + screen-reader labels) placed in the top-right header area
 * previously occupied by the data-source badge. Selected mode: light-green
 * background + dark-green icon; unselected: subtle gray/green.
 */
import { ActivityIcon, FlaskIcon } from "./Icons";
import { useDataMode } from "../../application/DataModeContext";

export function ModeSwitch() {
  const { mode, setMode } = useDataMode();
  return (
    <div
      className="mode-switch mode-switch--compact"
      role="radiogroup"
      aria-label="Data mode: Live (backend API) or Demo (simulated data)"
    >
      <button
        type="button"
        role="radio"
        aria-checked={mode === "live"}
        className={`mode-switch__option ${mode === "live" ? "is-active" : ""}`}
        onClick={() => setMode("live")}
        title="Live — real backend data"
        aria-label="Live mode (real backend data)"
      >
        <ActivityIcon size={15} strokeWidth={2.2} />
        <span className="sr-only">Live</span>
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={mode === "demo"}
        className={`mode-switch__option ${mode === "demo" ? "is-active" : ""}`}
        onClick={() => setMode("demo")}
        title="Demo — simulated sample data"
        aria-label="Demo mode (simulated sample data)"
      >
        <FlaskIcon size={15} strokeWidth={2.2} />
        <span className="sr-only">Demo</span>
      </button>
    </div>
  );
}
