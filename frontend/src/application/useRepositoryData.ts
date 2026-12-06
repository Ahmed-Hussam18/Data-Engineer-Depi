/**
 * Application hooks — route data access through the repository that matches
 * the selected mode (Live API or Demo mock). The hooks expose a uniform
 * { data, source, loading, error } state so every page handles loading,
 * error and empty states the same way in both modes.
 *
 * UI components call these hooks; they never call fetch() or import mock
 * data directly (Clean Architecture boundary).
 */
import { useEffect, useMemo, useRef, useState, type DependencyList } from "react";
import type { DataSourceLabel } from "../domain/models";
import { useDataMode } from "./DataModeContext";
import { DemoRepository } from "../infrastructure/repositories/demoRepositories";
import { LiveApiRepository } from "../infrastructure/repositories/liveRepositories";
import type { PlatformRepository } from "../infrastructure/repositories/contracts";

/** One repository instance per mode, created once. */
const liveRepo = new LiveApiRepository();
const demoRepo = new DemoRepository();

export function getRepository(mode: "live" | "demo"): PlatformRepository {
  return mode === "live" ? liveRepo : demoRepo;
}

export interface DataState<T> {
  data: T | null;
  source: DataSourceLabel | null;
  loading: boolean;
  error: string | null;
}

/** Internal state, tagged with the mode that produced it. */
export interface ModeTaggedState<T> extends DataState<T> {
  mode: "live" | "demo";
}

const LOADING_STATE: DataState<never> = {
  data: null,
  source: null,
  loading: true,
  error: null,
};

/**
 * Pure state projection — the ONLY place the internally stored repository
 * state becomes visible to the UI.
 *
 * The stored state is tagged with the mode that produced it. When that tag
 * differs from the currently selected mode, previous-mode data is NEVER
 * exposed: the projection returns a clean loading state (data: null,
 * source: null, error: null). Because this runs during render — not inside
 * an effect — the FIRST render after a mode switch is already safe: Demo
 * values can never flash while Live is selected (and vice versa), and
 * Compare FX options can never be derived from another mode's rows.
 * A late response from an obsolete request cannot leak either: responses
 * are stored with the mode that started them, so an outdated tag is
 * projected as loading, never as data.
 */
export function projectModeState<T>(
  mode: "live" | "demo",
  stored: ModeTaggedState<T> | null,
): DataState<T> {
  if (stored === null || stored.mode !== mode) {
    return LOADING_STATE as DataState<T>;
  }
  // Plain DataState only: the internal mode tag never reaches consumers.
  return {
    data: stored.data,
    source: stored.source,
    loading: stored.loading,
    error: stored.error,
  };
}

export function useRepositoryData<T>(
  fetcher: (repository: PlatformRepository) => Promise<{ data: T; source: DataSourceLabel }>,
  deps: DependencyList,
): DataState<T> {
  const { mode } = useDataMode();
  const [stored, setStored] = useState<ModeTaggedState<T> | null>(null);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  useEffect(() => {
    const repository = getRepository(mode);
    const startedMode = mode; // responses are tagged with the starting mode
    let cancelled = false;
    // A new request resets the state for this mode: previous data and
    // source (even from the same mode, e.g. a changed product id) are not
    // retained across requests.
    setStored({
      mode: startedMode,
      data: null,
      source: null,
      loading: true,
      error: null,
    });
    fetcherRef
      .current(repository)
      .then((result) => {
        if (!cancelled) {
          setStored({
            mode: startedMode,
            data: result.data,
            source: result.source,
            loading: false,
            error: null,
          });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        // HTTP/network errors surface as errors — the mode is NEVER switched
        // and mock data is NEVER substituted for live data.
        setStored({
          mode: startedMode,
          data: null,
          source: null,
          loading: false,
          error: err instanceof Error ? err.message : String(err),
        });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, ...deps]);

  // Computed during render: no previous-mode data can be exposed even on the
  // first render after a mode switch (before any effect has run).
  return projectModeState(mode, stored);
}

/** Convenience hook: the repository for the current mode. */
export function useCurrentRepository(): PlatformRepository {
  const { mode } = useDataMode();
  return useMemo(() => getRepository(mode), [mode]);
}
