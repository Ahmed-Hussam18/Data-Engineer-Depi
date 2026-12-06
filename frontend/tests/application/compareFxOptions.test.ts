/**
 * Compare FX/gold option derivation — options come STRICTLY from the rows
 * the active repository returned (live API response in Live Mode, demo
 * dataset in Demo Mode). A series absent from the response gets no option;
 * live and demo rows are never combined.
 */
import { describe, expect, it } from "vitest";
import {
  deriveFxOptions,
  pruneUnavailableSelections,
  type CompareSelection,
} from "../../src/application/compareService";
import { buildFxGoldDaily } from "../../src/infrastructure/mock/fxGold";
import type { FxGoldPoint } from "../../src/domain/models";

function fxPoint(
  code: string,
  kind: "currency" | "gold",
  karat: number | null,
  rate_date = "2026-12-02",
): FxGoldPoint {
  return {
    source: "fx_gold",
    code,
    kind,
    karat,
    rate_date,
    rate: 50,
    pct_change: null,
  };
}

describe("deriveFxOptions", () => {
  type FxSelection = Extract<CompareSelection, { kind: "fx" }>;
  /** deriveFxOptions only ever returns fx selections; assert that narrowly. */
  const asFx = (selection: CompareSelection): FxSelection => {
    if (selection.kind !== "fx") throw new Error("expected an fx selection");
    return selection;
  };

  it("exposes every currency and gold karat present in the API response", () => {
    // live-shaped response subset: two currencies + two karats
    const rows = [
      fxPoint("EUR", "currency", null),
      fxPoint("USD", "currency", null),
      fxPoint("XAU", "gold", 24),
      fxPoint("XAU", "gold", 21),
    ];

    const options = deriveFxOptions(rows);

    expect(options).toEqual([
      { kind: "fx", code: "USD", karat: null, label: "USD / EGP" },
      { kind: "fx", code: "EUR", karat: null, label: "EUR / EGP" },
      { kind: "fx", code: "XAU", karat: 24, label: "Gold 24k (EGP/g)" },
      { kind: "fx", code: "XAU", karat: 21, label: "Gold 21k (EGP/g)" },
    ]);
  });

  it("does not offer series absent from the response", () => {
    // only USD exists: no EUR, no gold karats at all
    const options = deriveFxOptions([fxPoint("USD", "currency", null)]).map(asFx);

    expect(options).toHaveLength(1);
    expect(options[0].code).toBe("USD");
    expect(options[0].karat).toBeNull();
    expect(options.some((o) => o.code === "EUR")).toBe(false);
    expect(options.some((o) => o.code === "XAU")).toBe(false);
  });

  it("lists gold karats in descending order (24, 21, 18)", () => {
    const rows = [
      fxPoint("XAU", "gold", 18),
      fxPoint("XAU", "gold", 21),
      fxPoint("XAU", "gold", 24),
    ];

    const karats = deriveFxOptions(rows)
      .map(asFx)
      .filter((o) => o.code === "XAU")
      .map((o) => o.karat);

    expect(karats).toEqual([24, 21, 18]);
  });

  it("works with the demo dataset so Demo Mode keeps its series", () => {
    const options = deriveFxOptions(buildFxGoldDaily()).map(asFx);

    expect(options.map((o) => `${o.code}:${o.karat ?? ""}`)).toEqual([
      "USD:",
      "EUR:",
      "XAU:24",
      "XAU:21",
      "XAU:18",
    ]);
  });

  it("never mixes row sources: each call uses only the rows passed in", () => {
    const liveRows = [fxPoint("USD", "currency", null)];
    const demoRows = [
      fxPoint("USD", "currency", null),
      fxPoint("XAU", "gold", 18),
    ];

    const liveOptions = deriveFxOptions(liveRows).map(asFx);
    const demoOptions = deriveFxOptions(demoRows).map(asFx);

    // the live options gained nothing from the demo rows (and vice versa)
    expect(liveOptions.some((o) => o.code === "XAU")).toBe(false);
    expect(demoOptions.some((o) => o.code === "XAU" && o.karat === 18)).toBe(true);
  });
});

describe("pruneUnavailableSelections", () => {
  const usd: CompareSelection = { kind: "fx", code: "USD", karat: null, label: "USD / EGP" };
  const gold21: CompareSelection = { kind: "fx", code: "XAU", karat: 21, label: "Gold 21k (EGP/g)" };
  const product: CompareSelection = { kind: "product", id: "4613", label: "Rice 1kg" };

  it("drops FX selections whose series is no longer available", () => {
    const pruned = pruneUnavailableSelections([usd, gold21], [usd]);
    expect(pruned).toEqual([usd]);
  });

  it("never touches product or indicator selections", () => {
    const pruned = pruneUnavailableSelections([product], []);
    expect(pruned).toEqual([product]);
  });

  it("keeps FX selections that are still available", () => {
    expect(pruneUnavailableSelections([usd, gold21], [usd, gold21])).toEqual([
      usd,
      gold21,
    ]);
  });
});
