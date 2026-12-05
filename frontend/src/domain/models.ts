/**
 * Domain models — the single application-facing data contract.
 *
 * These types mirror the ACTUAL backend response schemas defined in
 * api/main.py (Pydantic models) and the serving views in sql/60_serving.sql,
 * sql/65_serving_fx_gold.sql and sql/70_serving_indicators.sql.
 *
 * Both Live Mode (HTTP API) and Demo Mode (mock providers) return these
 * exact shapes, so the application and presentation layers never need to
 * know where the data came from.
 *
 * Contract notes that come from the real backend:
 * - Numeric warehouse values of type NUMERIC/Decimal are serialized by
 *   Pydantic v2 as JSON STRINGS (e.g. "61.3"). Consumers convert with
 *   Number(value). The demo datasets follow the same convention.
 * - Missing values are `null`, never 0 and never fabricated.
 * - Nullable backend fields are modeled as `T | null`.
 */

/** X-Data-Source response header values sent by api/main.py. */
export type ApiDataSource = "primary" | "demo_fallback";

/**
 * Where a displayed dataset came from.
 * - "primary" / "demo_fallback": the backend reported the serving database
 *   through the X-Data-Source header (Live Mode).
 * - "demo": the frontend Demo Mode repository produced the data.
 * These are deliberately distinct: the backend's demo fallback database and
 * the frontend Demo Mode are two separate concepts.
 */
export type DataSourceLabel = ApiDataSource | "demo" | "unknown";

/** Envelope returned by every repository method. */
export interface DataSourceResult<T> {
  data: T;
  source: DataSourceLabel;
}

/** Row of serving.v_latest_prices → GET /prices/latest */
export interface LatestPrice {
  product_id: string;
  product_name: string;
  category: string;
  unit: string;
  source: string;
  price_date: string;
  price: number | null;
  unit_price: number | null;
}

/** Row of serving.v_product_history → GET /products/{id}/history */
export interface PriceHistoryPoint {
  product_id: string;
  product_name: string;
  category: string;
  source: string;
  price_date: string;
  price: number | null;
  unit_price: number | null;
  pct_change: number | null;
}

/** Row of serving.v_basket_index → GET /index */
export interface BasketIndexPoint {
  index_date: string;
  index_value: number | null;
  products_count: number;
  products_missing: number;
  products_filled: number;
  base_date: string;
}

/** Row of serving.v_pipeline_status → GET /pipeline/status */
export interface PipelineStatusRow {
  source: string;
  dag_id: string | null;
  run_date: string | null;
  status: string | null;
  started_at: string | null;
  finished_at: string | null;
  records_count: number | null;
  error_message: string | null;
}

/** Pydantic PipelineSourceRun → GET /pipeline/sources */
export interface PipelineSourceRun {
  source: string;
  display_name: string;
  data_frequency: string | null;
  ingestion_frequency: string | null;
  collection_mode: string | null;
  run_state: string;
  dag_id: string | null;
  run_date: string | null;
  status: string | null;
  started_at: string | null;
  finished_at: string | null;
  records_count: number | null;
  error_message: string | null;
}

/**
 * Pydantic IndicatorObservation → GET /indicators
 * `value` is a Decimal serialized as a JSON string ("61.3") or null.
 */
export interface IndicatorObservation {
  period_year: number;
  period_month: number;
  period_date: string;
  value: string | null;
}

/** Pydantic IndicatorSeries → GET /indicators */
export interface IndicatorSeries {
  source: string;
  indicator_code: string;
  indicator_name: string | null;
  unit: string | null;
  data_frequency: string;
  collection_mode: string | null;
  country: string;
  observations: IndicatorObservation[];
}

/** GET /health */
export interface HealthInfo {
  status: string;
  active_database: string;
  primary_available: boolean;
  demo_fallback_configured: boolean;
  demo_fallback_available: boolean;
}

/*
 * ---------------------------------------------------------------------------
 * FX & gold (mirrors serving.v_fx_gold_daily, sql/65_serving_fx_gold.sql).
 * NOTE: the FastAPI app does NOT expose these views over HTTP yet — see
 * infrastructure/repositories/liveRepositories.ts and the project report.
 * Demo Mode serves them; Live Mode reports the endpoint as missing.
 * ---------------------------------------------------------------------------
 */
export interface FxGoldPoint {
  source: string;
  code: string;
  kind: "currency" | "gold";
  karat: number | null;
  rate_date: string;
  rate: number;
  pct_change: number | null;
}

/*
 * ---------------------------------------------------------------------------
 * AI assistant (no backend endpoint exists; see the project report).
 * The assistant boundary is kept separate so a real endpoint can be plugged
 * in later without touching the UI.
 * ---------------------------------------------------------------------------
 */
export type AssistantCaveat =
  | "none"
  | "demo_scenarios"
  | "endpoint_unavailable";

export interface AssistantReply {
  answer: string;
  caveat: AssistantCaveat;
}

/** Chat message held by the presentation layer only. */
export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  caveat?: AssistantCaveat;
}
