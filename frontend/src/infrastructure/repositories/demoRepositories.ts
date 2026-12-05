/**
 * Demo Mode repository — serves the centralized, deterministic mock
 * datasets through the SAME PlatformRepository contract as the live API.
 *
 * - Independent of backend availability (pure local data).
 * - Returns source: "demo" so the UI can label it as simulated data —
 *   demo values are never presented as live backend data.
 * - No artificial failures; the presentation demos reliably.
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
import type { PlatformRepository } from "./contracts";
import { buildLatestPrices, buildProductHistory } from "../mock/products";
import { buildBasketIndex } from "../mock/basketIndex";
import { buildFxGoldDaily } from "../mock/fxGold";
import { buildIndicatorSeries } from "../mock/indicators";
import { buildPipelineSources, buildPipelineStatus } from "../mock/pipeline";

export class DemoRepository implements PlatformRepository {
  readonly kind = "demo" as const;

  async getHealth(): Promise<DataSourceResult<HealthInfo>> {
    return {
      data: {
        status: "ok",
        active_database: "demo",
        primary_available: true,
        demo_fallback_configured: false,
        demo_fallback_available: false,
      },
      source: "demo",
    };
  }

  async getLatestPrices(): Promise<DataSourceResult<LatestPrice[]>> {
    return { data: buildLatestPrices(), source: "demo" };
  }

  async getProductHistory(
    productId: string,
  ): Promise<DataSourceResult<PriceHistoryPoint[]>> {
    return { data: buildProductHistory(productId), source: "demo" };
  }

  async getBasketIndex(): Promise<DataSourceResult<BasketIndexPoint[]>> {
    return { data: buildBasketIndex(), source: "demo" };
  }

  async getPipelineStatus(): Promise<DataSourceResult<PipelineStatusRow[]>> {
    return { data: buildPipelineStatus(), source: "demo" };
  }

  async getPipelineSources(): Promise<DataSourceResult<PipelineSourceRun[]>> {
    return { data: buildPipelineSources(), source: "demo" };
  }

  async getIndicators(): Promise<DataSourceResult<IndicatorSeries[]>> {
    return { data: buildIndicatorSeries(), source: "demo" };
  }

  async getFxGoldDaily(): Promise<DataSourceResult<FxGoldPoint[]>> {
    return { data: buildFxGoldDaily(), source: "demo" };
  }
}
