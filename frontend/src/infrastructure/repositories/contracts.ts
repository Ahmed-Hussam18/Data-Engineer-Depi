/**
 * Repository contract — the single application-facing data interface.
 *
 * Both the Live API repository and the Demo (mock) repository implement
 * this interface, so application hooks and UI components consume data
 * through the same contract regardless of the selected mode. No page ever
 * talks to fetch() or to mock datasets directly.
 */
import type {
  BasketIndexPoint,
  DataSourceResult,
  FxGoldPoint,
  HealthInfo,
  IndicatorSeries,
  LatestPrice,
  PipelineSourceRun,
  PipelineStatusRow,
  PriceHistoryPoint,
} from "../../domain/models";

/**
 * Thrown by repository methods whose backing backend endpoint does not
 * exist yet (e.g. FX/gold: serving.v_fx_gold_daily exists as a SQL view
 * but api/main.py does not expose it). The UI renders a clear
 * "endpoint not available" state — it must not fabricate data in Live Mode.
 */
export class MissingEndpointError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MissingEndpointError";
  }
}

export interface PlatformRepository {
  readonly kind: "live" | "demo";

  getHealth(): Promise<DataSourceResult<HealthInfo>>;
  getLatestPrices(): Promise<DataSourceResult<LatestPrice[]>>;
  getProductHistory(productId: string): Promise<DataSourceResult<PriceHistoryPoint[]>>;
  getBasketIndex(): Promise<DataSourceResult<BasketIndexPoint[]>>;
  getPipelineStatus(): Promise<DataSourceResult<PipelineStatusRow[]>>;
  getPipelineSources(): Promise<DataSourceResult<PipelineSourceRun[]>>;
  getIndicators(): Promise<DataSourceResult<IndicatorSeries[]>>;

  /**
   * FX & gold daily rates (serving.v_fx_gold_daily). The backend does not
   * expose this view over HTTP yet; the live implementation rejects with
   * MissingEndpointError and the demo implementation returns consistent
   * demo data.
   */
  getFxGoldDaily(): Promise<DataSourceResult<FxGoldPoint[]>>;
}
