/**
 * Named application hooks — one per dataset. Pages consume these only.
 * Each hook re-runs when the mode changes and keeps Live/Demo strictly
 * separated (the repository for the active mode is the only data path).
 */
import type {
  BasketIndexPoint,
  FxGoldPoint,
  IndicatorSeries,
  LatestPrice,
  PipelineSourceRun,
  PipelineStatusRow,
  PriceHistoryPoint,
} from "../domain/models";
import type { DataSourceLabel } from "../domain/models";
import type { PlatformRepository } from "../infrastructure/repositories/contracts";
import { useRepositoryData, type DataState } from "./useRepositoryData";

export function useLatestPrices(): DataState<LatestPrice[]> {
  return useRepositoryData((repo) => repo.getLatestPrices(), []);
}

/**
 * Production fetcher used by `useProductHistory` — the single source of the
 * no-selection guard, so tests exercise the exact production behavior.
 *
 * With a product id: fetch that product's history from the repository.
 * Without one (prices still loading): resolve to an empty, unlabeled result
 * WITHOUT any HTTP request — this avoids issuing a malformed
 * GET /products//history before a product id exists.
 */
export function productHistoryFetcher(
  productId: string,
  repository: PlatformRepository,
): Promise<{ data: PriceHistoryPoint[]; source: DataSourceLabel }> {
  if (productId) {
    return repository.getProductHistory(productId);
  }
  return Promise.resolve({ data: [], source: "unknown" });
}

export function useProductHistory(productId: string): DataState<PriceHistoryPoint[]> {
  return useRepositoryData(
    (repo) => productHistoryFetcher(productId, repo),
    [productId],
  );
}

export function useBasketIndex(): DataState<BasketIndexPoint[]> {
  return useRepositoryData((repo) => repo.getBasketIndex(), []);
}

export function usePipelineStatus(): DataState<PipelineStatusRow[]> {
  return useRepositoryData((repo) => repo.getPipelineStatus(), []);
}

export function usePipelineSources(): DataState<PipelineSourceRun[]> {
  return useRepositoryData((repo) => repo.getPipelineSources(), []);
}

export function useIndicators(): DataState<IndicatorSeries[]> {
  return useRepositoryData((repo) => repo.getIndicators(), []);
}

export function useFxGoldDaily(): DataState<FxGoldPoint[]> {
  return useRepositoryData((repo) => repo.getFxGoldDaily(), []);
}
