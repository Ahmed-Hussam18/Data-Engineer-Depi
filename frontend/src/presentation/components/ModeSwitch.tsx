/**
 * Centralized mode switch (presentation).
 * The only UI control that changes the Live/Demo mode; it delegates to the
 * application-layer DataModeContext. Used in the desktop sidebar and the
 * mobile "More" drawer.
 */
import { useDataMode } from "../../application/DataModeContext";

export function ModeSwitch() {
  const { mode, setMode } = useDataMode();
  return (
    <div
      className="mode-switch"
      role="radiogroup"
      aria-label="Data mode: Live (backend API) or Demo (simulated data)"
    >
      <button
        type="button"
        role="radio"
        aria-checked={mode === "live"}
        className={`mode-switch__option ${mode === "live" ? "is-active" : ""}`}
        onClick={() => setMode("live")}
      >
        Live
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={mode === "demo"}
        className={`mode-switch__option ${mode === "demo" ? "is-active" : ""}`}
        onClick={() => setMode("demo")}
      >
        Demo
      </button>
    </div>
  );
}
