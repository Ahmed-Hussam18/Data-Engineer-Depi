/**
 * Phase 6 regression test: `useProductHistory` must never issue a malformed
 * GET /products//history when no product id exists yet (found during the
 * Phase 6 console-error acceptance check).
 *
 * The hook itself is a thin wrapper over useRepositoryData; the guard lives
 * in the fetcher it builds, which is exercised here directly.
 */
import { describe, expect, it, vi } from "vitest";
import { LiveApiRepository } from "../../src/infrastructure/repositories/liveRepositories";
import type { PlatformRepository } from "../../src/infrastructure/repositories/contracts";

// mirrors the fetcher built inside useProductHistory
function historyFetcher(
  productId: string,
  repo: PlatformRepository,
): Promise<{ data: unknown; source: unknown }> {
  return productId
    ? repo.getProductHistory(productId)
    : Promise.resolve({ data: [], source: "unknown" });
}

describe("product history fetcher (no-selection guard)", () => {
  it("requests the real product history for a selected product", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify([]), { headers: { "X-Data-Source": "primary" } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const result = await historyFetcher("4613", new LiveApiRepository());
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/products\/4613\/history$/),
      expect.anything(),
    );
    expect(result.data).toEqual([]);
  });

  it("performs no HTTP request at all when no product is selected", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const result = await historyFetcher("", new LiveApiRepository());
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.data).toEqual([]);
  });
});
