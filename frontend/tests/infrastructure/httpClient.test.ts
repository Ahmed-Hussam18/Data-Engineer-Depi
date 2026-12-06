/**
 * HTTP client timeout contract (PR #84 review fix 1 regression).
 *
 * - Generic GET requests keep the 15-second default timeout — unchanged.
 * - POST /assistant/chat passes its own dedicated 120 s timeout, so it is
 *   NOT aborted at the generic 15 s mark (asserted in
 *   tests/application/assistantService.test.ts via the service).
 * - Explicit AbortSignal cancellation still reaches fetch(), and timers are
 *   always cleaned up.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchJson, postJson } from "../../src/infrastructure/api/httpClient";
import type { LatestPrice } from "../../src/domain/models";

/** fetch stub whose promise only settles when its signal is aborted. */
function neverResolvingFetch(signals: AbortSignal[]) {
  return vi.fn((_url: RequestInfo | URL, init?: RequestInit) => {
    const signal = init?.signal as AbortSignal | undefined;
    return new Promise<Response>((_resolve, reject) => {
      if (signal) {
        signals.push(signal);
        signal.addEventListener(
          "abort",
          () => reject(new DOMException("Aborted", "AbortError")),
          { once: true },
        );
      }
    });
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const samplePrice: LatestPrice = {
  product_id: "4613",
  product_name: "Rice",
  category: "Grains",
  unit: "1 kg",
  source: "static_site",
  price_date: "2026-12-04",
  price: 40,
  unit_price: 40,
};

describe("httpClient default GET timeout (unchanged: 15 s)", () => {
  it("aborts a GET request at the default 15 s", async () => {
    const signals: AbortSignal[] = [];
    vi.useFakeTimers();
    vi.stubGlobal("fetch", neverResolvingFetch(signals));

    const pending = fetchJson<LatestPrice[]>("/prices/latest");
    // attach the rejection expectation BEFORE the abort fires
    const rejection = expect(pending).rejects.toThrow(/aborted or timed out/i);
    await vi.advanceTimersByTimeAsync(14_999);
    expect(signals[0]?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signals[0]?.aborted).toBe(true);
    await rejection;
  });

  it("still completes a GET that resolves inside the default window", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: RequestInfo | URL, _init?: RequestInit) =>
          new Promise<Response>((resolve) => {
            // global setTimeout is faked by useFakeTimers
            setTimeout(
              () =>
                resolve(
                  new Response(JSON.stringify([samplePrice]), {
                    headers: { "X-Data-Source": "primary" },
                  }),
                ),
              14_000,
            );
          }),
      ),
    );

    const pending = fetchJson<LatestPrice[]>("/prices/latest");
    await vi.advanceTimersByTimeAsync(14_000);
    const result = await pending;
    expect(result.data).toEqual([samplePrice]);
    expect(result.dataSource).toBe("primary");
  });
});

describe("httpClient POST default timeout (also 15 s)", () => {
  it("aborts a POST that omits an explicit timeout at the default 15 s", async () => {
    const signals: AbortSignal[] = [];
    vi.useFakeTimers();
    vi.stubGlobal("fetch", neverResolvingFetch(signals));

    const pending = postJson("/assistant/chat", { messages: [] });
    const rejection = expect(pending).rejects.toThrow(/aborted or timed out/i);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(signals[0]?.aborted).toBe(true);
    await rejection;
  });
});
