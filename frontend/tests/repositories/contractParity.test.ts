/**
 * Contract parity — the Demo repository implements the exact same
 * PlatformRepository contract as the Live repository, so the UI consumes
 * data identically in both modes. Also verifies no mock data leaks into
 * Live Mode (the live module never imports the mock layer).
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DemoRepository } from "../../src/infrastructure/repositories/demoRepositories";
import type { PlatformRepository } from "../../src/infrastructure/repositories/contracts";

const here = dirname(fileURLToPath(import.meta.url));

describe("DemoRepository contract parity", () => {
  const repository: PlatformRepository = new DemoRepository();
  const methods: (keyof PlatformRepository)[] = [
    "getHealth",
    "getLatestPrices",
    "getProductHistory",
    "getBasketIndex",
    "getPipelineStatus",
    "getPipelineSources",
    "getIndicators",
    "getFxGoldDaily",
  ];

  it("implements every contract method", () => {
    for (const method of methods) {
      expect(typeof repository[method]).toBe("function");
    }
  });

  it("labels every result source as 'demo'", async () => {
    expect((await repository.getLatestPrices()).source).toBe("demo");
    expect((await repository.getProductHistory("4613")).source).toBe("demo");
    expect((await repository.getBasketIndex()).source).toBe("demo");
    expect((await repository.getPipelineStatus()).source).toBe("demo");
    expect((await repository.getPipelineSources()).source).toBe("demo");
    expect((await repository.getIndicators()).source).toBe("demo");
    expect((await repository.getFxGoldDaily()).source).toBe("demo");
  });

  it("is deterministic across repeated calls", async () => {
    const first = await repository.getLatestPrices();
    const second = await repository.getLatestPrices();
    expect(second.data).toEqual(first.data);
    const fx1 = await repository.getFxGoldDaily();
    const fx2 = await repository.getFxGoldDaily();
    expect(fx2.data).toEqual(fx1.data);
  });
});

describe("architecture boundaries", () => {
  it("the live repository never imports the mock layer", () => {
    const source = readFileSync(
      join(here, "../../src/infrastructure/repositories/liveRepositories.ts"),
      "utf-8",
    );
    expect(source).not.toMatch(/from ["'].*mock/);
  });

  it("presentation pages never import mock data or call fetch directly", () => {
    const pagesDir = join(here, "../../src/presentation/pages");
    const files = readdirSync(pagesDir).filter((f) => f.endsWith(".tsx"));
    expect(files.length).toBeGreaterThanOrEqual(6);
    for (const file of files) {
      const source = readFileSync(join(pagesDir, file), "utf-8");
      expect(source, `${file} imports mock data`).not.toMatch(
        /infrastructure\/mock/,
      );
      expect(source, `${file} calls fetch directly`).not.toMatch(
        /\bfetch\(/,
      );
    }
  });

  it("presentation components never import mock data", () => {
    const dir = join(here, "../../src/presentation/components");
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".tsx"))) {
      const source = readFileSync(join(dir, file), "utf-8");
      expect(source, `${file} imports mock data`).not.toMatch(
        /infrastructure\/(mock|api)/,
      );
    }
  });
});
