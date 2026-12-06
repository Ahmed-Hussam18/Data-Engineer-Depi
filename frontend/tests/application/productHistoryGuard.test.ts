/**
 * Phase 6 regression test for the product-history no-selection guard
 * (found during the Phase 6 console-error acceptance check).
 *
 * `productHistoryFetcher` is the PRODUCTION function that
 * `useProductHistory()` wires into `useRepositoryData` — this file imports
 * and exercises it directly, so the test verifies the real implementation
 * (no mirrored/duplicated test-only logic):
 *
 * - with a product id: an actual repository request to
 *   `/products/{id}/history` is made and its result/source pass through;
 * - without one: NO HTTP request is issued (no malformed
 *   `GET /products//history`), and an empty unlabeled result is returned.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  productHistoryFetcher,
} from "../../src/application/usePlatformData";
import { LiveApiRepository } from "../../src/infrastructure/repositories/liveRepositories";
import type { PriceHistoryPoint } from "../../src/domain/models";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

function jsonResponse(
  body: unknown,
  headers: Record<string, string> = {},
): Response {
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    json: async () => body,
  } as unknown as Response;
}

const sampleHistory: PriceHistoryPoint = {
  product_id: "4613",
  product_name: "Al Doha Egyptian White Rice - 1Kg",
  category: "Egyptian Rice",
  source: "static_site",
  price_date: "2026-11-26",
  price: 41.99,
  unit_price: 41.99,
  pct_change: null,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("productHistoryFetcher (production implementation)", () => {
  it("with a product id: issues the real GET /products/{id}/history and passes data + source through", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        jsonResponse([sampleHistory], { "x-data-source": "primary" }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const result = await productHistoryFetcher(
      "4613",
      new LiveApiRepository(),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/products\/4613\/history$/),
      expect.anything(),
    );
    expect(result.data).toEqual([sampleHistory]);
    expect(result.source).toBe("primary");
  });

  it("without a product id: performs NO HTTP request at all", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await productHistoryFetcher("", new LiveApiRepository());

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.data).toEqual([]);
    expect(result.source).toBe("unknown");
  });
});

describe("useProductHistory wires the production fetcher", () => {
  it("the hook delegates to productHistoryFetcher (static wiring check)", () => {
    // the hook body must call the shared production function — not a
    // duplicated inline fetcher — so the guard above covers the real path
    const source = readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        "..",
        "..",
        "src",
        "application",
        "usePlatformData.ts",
      ),
      "utf-8",
    );
    expect(source).toContain("productHistoryFetcher(productId, repo)");
    expect(source).not.toMatch(/Promise\.resolve\(\{\s*data: \[\] as PriceHistoryPoint\[\]/);
  });

  it("the hook is exported with the DataState contract", async () => {
    const mod = await import("../../src/application/usePlatformData");
    expect(typeof mod.useProductHistory).toBe("function");
  });
});
