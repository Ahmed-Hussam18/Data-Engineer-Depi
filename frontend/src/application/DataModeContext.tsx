/**
 * Data Mode — the centralized Live/Demo mode selection.
 *
 * THE single source of truth for the operating mode. Pages and UI
 * components read it from context; they never select data sources
 * themselves and never mix Live and Demo datasets in one view.
 *
 * - The mode is explicit and user-controlled; it is NEVER switched
 *   automatically after an API failure (project spec, section 7.A).
 * - Persisted in localStorage so the presentation keeps the selected mode.
 */
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type DataMode = "live" | "demo";

const STORAGE_KEY = "eeip.data-mode";

function readStoredMode(): DataMode {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === "demo" ? "demo" : "live";
  } catch {
    // localStorage unavailable (e.g. privacy mode) — default to Live.
    return "live";
  }
}

interface DataModeContextValue {
  mode: DataMode;
  setMode: (mode: DataMode) => void;
}

const DataModeContext = createContext<DataModeContextValue | null>(null);

export function DataModeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<DataMode>(readStoredMode);

  const setMode = useCallback((next: DataMode) => {
    setModeState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // persistence is best-effort only
    }
  }, []);

  const value = useMemo(() => ({ mode, setMode }), [mode, setMode]);
  return (
    <DataModeContext.Provider value={value}>{children}</DataModeContext.Provider>
  );
}

export function useDataMode(): DataModeContextValue {
  const ctx = useContext(DataModeContext);
  if (!ctx) {
    throw new Error("useDataMode must be used within <DataModeProvider>");
  }
  return ctx;
}
