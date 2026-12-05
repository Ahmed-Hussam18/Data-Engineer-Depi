/**
 * Demo datasets — pipeline status and sources.
 *
 * Mirrors the backend endpoints:
 * - GET /pipeline/status (serving.v_pipeline_status): the LAST run of every
 *   source, with started_at/finished_at/records_count/error_message.
 * - GET /pipeline/sources (Pydantic PipelineSourceRun): run state joined
 *   with the authoritative SOURCE_METADATA from api/main.py — same display
 *   names, frequencies and collection modes.
 *
 * Frequency semantics (matching the backend contract):
 * - data_frequency describes the frequency of the underlying data.
 * - ingestion_frequency describes the configured processing cadence.
 * - collection_mode describes how the source is collected.
 * The official_file monthly processing cadence does NOT mean the CBE
 * workbook is automatically downloaded: collection remains manual
 * (matching docs/sources.md, task 7.9).
 *
 * Consistency: run_state equals the run status ("succeeded"); a source
 * with no runs would carry run_state "never_run" with null attributes.
 */
import type { PipelineSourceRun, PipelineStatusRow } from "../../domain/models";

const RUN_DATE = "2026-12-04";

const SCHEDULED_RUNS: Record<string, {
  dag_id: string;
  status: string;
  startedAt: string;
  finishedAt: string;
  records: number;
}> = {
  fx_gold: {
    dag_id: "fx_gold_daily",
    status: "succeeded",
    startedAt: "2026-12-04T06:00:04+02:00",
    finishedAt: "2026-12-04T06:03:41+02:00",
    records: 5,
  },
  static_site: {
    dag_id: "metro_daily",
    status: "succeeded",
    startedAt: "2026-12-04T06:00:04+02:00",
    finishedAt: "2026-12-04T06:11:52+02:00",
    records: 15,
  },
  world_bank: {
    dag_id: "world_bank_weekly",
    status: "succeeded",
    startedAt: "2026-11-29T06:00:04+02:00",
    finishedAt: "2026-11-29T06:01:12+02:00",
    records: 1,
  },
  official_file: {
    dag_id: "official_file_monthly",
    status: "succeeded",
    startedAt: "2026-11-10T09:24:00+02:00",
    finishedAt: "2026-11-10T09:31:18+02:00",
    records: 2,
  },
};

const SOURCE_METADATA: Record<string, {
  display_name: string;
  data_frequency: string | null;
  ingestion_frequency: string | null;
  collection_mode: string | null;
}> = {
  fx_gold: {
    display_name: "FX & Gold Rates (fawazahmed0 Currency API)",
    data_frequency: "daily",
    ingestion_frequency: "daily",
    collection_mode: "scheduled",
  },
  world_bank: {
    display_name: "World Bank Annual Inflation",
    data_frequency: "annual",
    ingestion_frequency: "weekly",
    collection_mode: "scheduled",
  },
  static_site: {
    display_name: "Metro Markets - Fixed Basket Prices",
    data_frequency: "daily",
    ingestion_frequency: "daily",
    collection_mode: "scheduled",
  },
  official_file: {
    display_name: "CBE Monthly Consumer Price Index (manual file)",
    data_frequency: "monthly",
    ingestion_frequency: "monthly",
    collection_mode: "manual",
  },
};

/** Mirrors serving.v_pipeline_status → GET /pipeline/status. */
export function buildPipelineStatus(): PipelineStatusRow[] {
  return Object.entries(SCHEDULED_RUNS).map(([source, run]) => ({
    source,
    dag_id: run.dag_id,
    run_date: RUN_DATE,
    status: run.status,
    started_at: run.startedAt,
    finished_at: run.finishedAt,
    records_count: run.records,
    error_message: null,
  }));
}

/** Mirrors GET /pipeline/sources (PipelineSourceRun). */
export function buildPipelineSources(): PipelineSourceRun[] {
  return Object.entries(SCHEDULED_RUNS).map(([source, run]) => {
    const meta = SOURCE_METADATA[source];
    return {
      source,
      display_name: meta.display_name,
      data_frequency: meta.data_frequency,
      ingestion_frequency: meta.ingestion_frequency,
      collection_mode: meta.collection_mode,
      run_state: run.status,
      dag_id: run.dag_id,
      run_date: RUN_DATE,
      status: run.status,
      started_at: run.startedAt,
      finished_at: run.finishedAt,
      records_count: run.records,
      error_message: null,
    };
  });
}

export { SOURCE_METADATA as DEMO_SOURCE_METADATA };
