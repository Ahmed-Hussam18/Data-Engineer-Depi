/**
 * Live API repository tests — contract fidelity + the NO-silent-fallback rule.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { LiveApiRepository } from "../../src/infrastructure/repositories/liveRepositories";
import { MissingEndpointError } from "../../src/infrastructure/repositories/contracts";
import type { LatestPrice } from "../../src/domain/models";

function jsonResponse(
  body: unknown,
  headers: Record<string, string> = {},
  status = 200,
): Response {
  const response = {
    ok: status < 400,
    status,
    statusText: status === 200 ? "OK" : "Error",
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    json: async () => body,
  } as unknown as Response;
  return response;
}

const samplePrice: LatestPrice = {
  product_id: "4613",
  product_name: "Al-Doha Egyptian White Rice – 1kg",
  category: "Grains",
  unit: "1 kg",
  source: "static_site",
  price_date: "2026-12-04",
  price: 40,
  unit_price: 40,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("LiveApiRepository", () => {
  it("returns data and captures the X-Data-Source header", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse([samplePrice], { "x-data-source": "primary" }),
      ),
    );
    const result = await new LiveApiRepository().getLatestPrices();
    expect(result.data).toEqual([samplePrice]);
    expect(result.source).toBe("primary");
  });

  it("reports demo_fallback when the backend header says so", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse([samplePrice], { "x-data-source": "demo_fallback" }),
      ),
    );
    const result = await new LiveApiRepository().getLatestPrices();
    expect(result.source).toBe("demo_fallback");
  });


  it('labels the source unknown when the X-Data-Source header is missing', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse([samplePrice], {})),
    );
    const result = await new LiveApiRepository().getLatestPrices();
    expect(result.source).toBe('unknown');   // never silently 'primary'
  });

  it('labels the source unknown for an unrecognized header value', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        jsonResponse([samplePrice], { 'x-data-source': 'some-other-database' }),
      ),
    );
    const result = await new LiveApiRepository().getLatestPrices();
    expect(result.source).toBe('unknown');
  });
  it("never reads the data source from the JSON body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(
          [{ ...samplePrice, served_from: "demo_fallback" }],
          { "x-data-source": "primary" },
        ),
      ),
    );
    const result = await new LiveApiRepository().getLatestPrices();
    expect(result.source).toBe("primary");
  });

  it("throws on HTTP errors — it never falls back to mock data", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse({ detail: "No configured database could serve this request" }, {}, 503),
      ),
    );
    await expect(new LiveApiRepository().getLatestPrices()).rejects.toThrow(
      /503/,
    );
  });

  it("throws a network error when the backend is unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(new LiveApiRepository().getBasketIndex()).rejects.toThrow(
      /Backend unreachable/,
    );
  });

  it("reports the FX/gold endpoint as missing instead of inventing it", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(new LiveApiRepository().getFxGoldDaily()).rejects.toBeInstanceOf(
      MissingEndpointError,
    );
    // no HTTP call is attempted at all
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("builds the product history URL with the encoded product id", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse([], { "x-data-source": "primary" }));
    vi.stubGlobal("fetch", fetchMock);
    await new LiveApiRepository().getProductHistory("4613");
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/products\/4613\/history$/),
      expect.anything(),
    );
  });
});
