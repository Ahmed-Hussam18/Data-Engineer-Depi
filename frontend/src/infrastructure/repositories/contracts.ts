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
   * FX & gold daily rates (backed by GET /fx-gold/history, which serves
   * serving.v_fx_gold_daily). The live implementation fetches the real
   * backend data; the demo implementation returns consistent demo data.
   */
  getFxGoldDaily(): Promise<DataSourceResult<FxGoldPoint[]>>;
}
