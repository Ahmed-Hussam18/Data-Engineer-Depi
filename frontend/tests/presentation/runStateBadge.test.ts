/**
 * Run-state presentation contract (PR #79 review, issue 1).
 *
 * The backend contract (ops.pipeline_runs.status CHECK in sql/50_ops.sql,
 * plus serving.v_source_run_state's COALESCE) produces exactly:
 *   success | failed | running | never_run
 * "queued" is a defensive Airflow-state entry. The legacy frontend value
 * "succeeded" is NOT part of the backend contract and must never render as
 * a success.
 */
import { describe, expect, it } from "vitest";
import {
  RUN_STATE_DESCRIPTIONS,
  runStateBadgeClass,
} from "../../src/presentation/components/runStateBadge";

describe("runStateBadgeClass — backend run-state contract", () => {
  it("renders backend 'success' as a success badge", () => {
    expect(runStateBadgeClass("success")).toBe("badge--ok");
  });

  it("renders backend 'failed' as an error badge", () => {
    expect(runStateBadgeClass("failed")).toBe("badge--err");
  });

  it("renders backend 'running' as an in-progress badge", () => {
    expect(runStateBadgeClass("running")).toBe("badge--info");
  });

  it("handles a defensive 'queued' state explicitly", () => {
    expect(runStateBadgeClass("queued")).toBe("badge--warn");
  });

  it("renders 'never_run' as a muted badge", () => {
    expect(runStateBadgeClass("never_run")).toBe("badge--muted");
  });

  it("does NOT render the legacy 'succeeded' value as a success", () => {
    // Backend never emits "succeeded" — it must not be rewarded with a
    // success badge (this was the original PR #79 review bug).
    expect(runStateBadgeClass("succeeded")).toBe("badge--muted");
  });

  it("renders unrecognized states as muted, never as success/error", () => {
    expect(runStateBadgeClass("garbage")).toBe("badge--muted");
    expect(runStateBadgeClass("")).toBe("badge--muted");
  });

  it("documents every explicitly handled state", () => {
    for (const state of ["success", "failed", "running", "queued", "never_run"]) {
      expect(RUN_STATE_DESCRIPTIONS[state]).toBeTruthy();
    }
  });
});
