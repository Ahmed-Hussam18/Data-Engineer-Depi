/**
 * Regression tests for the mode-switch stale-data protection in
 * useRepositoryData (PR #81 review fix).
 *
 * The hook exposes its internally stored repository state ONLY through the
 * pure `projectModeState` projection, which tags state with the mode that
 * produced it and hides any state from a different mode. These tests cover
 * the required scenario without a React hook testing setup (the Vitest
 * environment is Node — no DOM renderer is available).
 */
import { describe, expect, it } from "vitest";
import {
  projectModeState,
  type ModeTaggedState,
} from "../../src/application/useRepositoryData";

const demoLoaded: ModeTaggedState<string[]> = {
  mode: "demo",
  data: [{ note: "demo rows" }] as unknown as string[],
  source: "demo",
  loading: false,
  error: null,
};

const liveLoaded: ModeTaggedState<string[]> = {
  mode: "live",
  data: [{ note: "live rows" }] as unknown as string[],
  source: "primary",
  loading: false,
  error: null,
};

describe("projectModeState — mode-switch stale-data protection", () => {
  it("shows a clean loading state before any request has run", () => {
    expect(projectModeState("live", null)).toEqual({
      data: null,
      source: null,
      loading: true,
      error: null,
    });
  });

  it("hides loaded Demo data on the first render after switching to Live", () => {
    // Demo Mode has already loaded data with source "demo"; the user
    // switches to Live Mode and the Live request has NOT resolved yet.
    // The projection must already be safe during this render — before any
    // effect runs — so no Demo value or source can flash in Live Mode.
    const projected = projectModeState("live", demoLoaded);

    expect(projected).toEqual({
      data: null,
      source: null,
      loading: true,
      error: null,
    });
  });

  it("hides loaded Live data on the first render after switching to Demo", () => {
    const projected = projectModeState("demo", liveLoaded);

    expect(projected).toEqual({
      data: null,
      source: null,
      loading: true,
      error: null,
    });
  });

  it("exposes only the selected mode's data and actual source once resolved", () => {
    // The Live request has resolved: only its data and its actual source
    // (from the X-Data-Source header) become visible — as a plain
    // DataState, without the internal mode tag.
    expect(projectModeState("live", liveLoaded)).toEqual({
      data: liveLoaded.data,
      source: "primary",
      loading: false,
      error: null,
    });
    expect("mode" in (projectModeState("live", liveLoaded) as object)).toBe(false);
    expect(projectModeState("demo", demoLoaded).source).toBe("demo");
  });

  it("never exposes a late obsolete response that was tagged with the other mode", () => {
    // Responses are stored with the mode that STARTED them. A late Demo
    // response arriving after the user switched to Live is stored with
    // mode "demo" and therefore projected as loading — it cannot overwrite
    // the selected Live mode's state with Demo data.
    expect(projectModeState("live", demoLoaded)).toEqual({
      data: null,
      source: null,
      loading: true,
      error: null,
    });
  });

  it("resets the state when a new request for the same mode starts", () => {
    // A new request stores a clean loading state for its mode: previous
    // data and source are not retained across requests.
    const started: ModeTaggedState<string[]> = {
      mode: "live",
      data: null,
      source: null,
      loading: true,
      error: null,
    };

    expect(projectModeState("live", started)).toEqual({
      data: null,
      source: null,
      loading: true,
      error: null,
    });
  });

  it("exposes an error without substituting data from another mode", () => {
    const liveFailed: ModeTaggedState<string[]> = {
      mode: "live",
      data: null,
      source: null,
      loading: false,
      error: "API 503: No configured database could serve this request",
    };

    const projected = projectModeState("live", liveFailed);
    expect(projected.loading).toBe(false);
    expect(projected.error).toContain("503");
    expect(projected.data).toBeNull();
    expect(projected.source).toBeNull();

    // that same failed state is invisible in Demo Mode
    expect(projectModeState("demo", liveFailed)).toEqual({
      data: null,
      source: null,
      loading: true,
      error: null,
    });
  });
});
