/**
 * Live API repository — fetches real data from the FastAPI backend.
 *
 * Contract fidelity notes:
 * - Every endpoint sends X-Data-Source back as a response header and the
 *   client captures it from the header only (never from the body).
 * - Error responses (API down, 5xx, 4xx) are surfaced as thrown errors;
 *   they NEVER trigger a silent switch to Demo/mock data. The user's
 *   selected mode is preserved.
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
import { endpoints } from "../api/apiConfig";
import { fetchJson } from "../api/httpClient";
import { MissingEndpointError, type PlatformRepository } from "./contracts";

export class LiveApiRepository implements PlatformRepository {
  readonly kind = "live" as const;

  async getHealth(): Promise<DataSourceResult<HealthInfo>> {
    const { data } = await fetchJson<HealthInfo>(endpoints.health);
    // /health carries no X-Data-Source header (it reports on all databases);
    // the served database is taken from the body's active_database field and
    // STRICTLY mapped: only the two documented backend values are recognized.
    // Missing, null, or unrecognized values are reported as "unknown" and
    // never silently labeled "primary".
    return {
      data,
      source:
        data.active_database === "demo_fallback"
          ? "demo_fallback"
          : data.active_database === "primary"
            ? "primary"
            : "unknown",
    };
  }

  async getLatestPrices(): Promise<DataSourceResult<LatestPrice[]>> {
    const { data, dataSource } = await fetchJson<LatestPrice[]>(
      endpoints.latestPrices,
    );
    return { data, source: dataSource ?? "unknown" };
  }

  async getProductHistory(
    productId: string,
  ): Promise<DataSourceResult<PriceHistoryPoint[]>> {
    const { data, dataSource } = await fetchJson<PriceHistoryPoint[]>(
      endpoints.productHistory(productId),
    );
    return { data, source: dataSource ?? "unknown" };
  }

  async getBasketIndex(): Promise<DataSourceResult<BasketIndexPoint[]>> {
    const { data, dataSource } = await fetchJson<BasketIndexPoint[]>(
      endpoints.basketIndex,
    );
    return { data, source: dataSource ?? "unknown" };
  }

  async getPipelineStatus(): Promise<DataSourceResult<PipelineStatusRow[]>> {
    const { data, dataSource } = await fetchJson<PipelineStatusRow[]>(
      endpoints.pipelineStatus,
    );
    return { data, source: dataSource ?? "unknown" };
  }

  async getPipelineSources(): Promise<DataSourceResult<PipelineSourceRun[]>> {
    const { data, dataSource } = await fetchJson<PipelineSourceRun[]>(
      endpoints.pipelineSources,
    );
    return { data, source: dataSource ?? "unknown" };
  }

  async getIndicators(): Promise<DataSourceResult<IndicatorSeries[]>> {
    const { data, dataSource } = await fetchJson<IndicatorSeries[]>(
      endpoints.indicators,
    );
    return { data, source: dataSource ?? "unknown" };
  }

  async getFxGoldDaily(): Promise<DataSourceResult<FxGoldPoint[]>> {
    // Backend dependency: serving.v_fx_gold_daily (sql/65_serving_fx_gold.sql)
    // is not exposed by api/main.py. Report the missing endpoint instead of
    // inventing a URL or presenting demo data as live data.
    throw new MissingEndpointError(
      "FX & gold rates: the backend view serving.v_fx_gold_daily is not " +
        "exposed by the API yet. See the project report (backend dependencies).",
    );
  }
}
