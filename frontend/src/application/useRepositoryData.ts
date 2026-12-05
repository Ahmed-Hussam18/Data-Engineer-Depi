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
import {
  MissingEndpointError,
  type PlatformRepository,
} from "../infrastructure/repositories/contracts";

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
  /** True when the backing endpoint does not exist yet (Live Mode). */
  missingEndpoint: boolean;
}

export function useRepositoryData<T>(
  fetcher: (repository: PlatformRepository) => Promise<{ data: T; source: DataSourceLabel }>,
  deps: DependencyList,
): DataState<T> {
  const { mode } = useDataMode();
  const [state, setState] = useState<DataState<T>>({
    data: null,
    source: null,
    loading: true,
    error: null,
    missingEndpoint: false,
  });
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  useEffect(() => {
    const repository = getRepository(mode);
    let cancelled = false;
    setState((prev) => ({ ...prev, loading: true, error: null, missingEndpoint: false }));
    fetcherRef
      .current(repository)
      .then((result) => {
        if (!cancelled) {
          setState({
            data: result.data,
            source: result.source,
            loading: false,
            error: null,
            missingEndpoint: false,
          });
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (err instanceof MissingEndpointError) {
          setState({
            data: null,
            source: null,
            loading: false,
            error: err.message,
            missingEndpoint: true,
          });
          return;
        }
        setState({
          data: null,
          source: null,
          loading: false,
          error: err instanceof Error ? err.message : String(err),
          missingEndpoint: false,
        });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, ...deps]);

  return state;
}

/** Convenience hook: the repository for the current mode. */
export function useCurrentRepository(): PlatformRepository {
  const { mode } = useDataMode();
  return useMemo(() => getRepository(mode), [mode]);
}
