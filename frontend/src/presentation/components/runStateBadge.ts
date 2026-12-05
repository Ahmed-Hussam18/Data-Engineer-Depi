/**
 * Backend pipeline run-state presentation contract.
 *
 * The backend contract (ops.pipeline_runs.status CHECK constraint in
 * sql/50_ops.sql, plus the serving.v_source_run_state COALESCE) produces
 * exactly these run_state values: "success" | "failed" | "running" |
 * "never_run". "queued" is a defensive entry for Airflow queue states that
 * may surface through future status reporting. Any unrecognized value is
 * rendered with a muted badge and its raw text — visible and honest, never
 * mislabeled as a success or an error (PR #79 review, issue 1).
 */
const RUN_STATE_BADGE_CLASSES: Record<string, string> = {
  success: "badge--ok",
  failed: "badge--err",
  running: "badge--info",
  queued: "badge--warn",
  never_run: "badge--muted",
};

export function runStateBadgeClass(runState: string): string {
  return RUN_STATE_BADGE_CLASSES[runState] ?? "badge--muted";
}

/** Human-readable explanation per run state (rendered as a title tooltip). */
export const RUN_STATE_DESCRIPTIONS: Record<string, string> = {
  success: "The latest pipeline run completed successfully",
  failed: "The latest pipeline run failed — see error details",
  running: "The pipeline run is currently executing",
  queued: "The pipeline run is waiting to execute",
  never_run: "This source has no pipeline runs yet",
};
