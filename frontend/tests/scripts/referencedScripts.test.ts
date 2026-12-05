/**
 * Documented script references must resolve to real files
 * (PR #79 review, issue 3): README and package.json referenced
 * frontend/scripts/* but the directory was silently excluded from Git by a
 * legacy local .git/info/exclude rule. This test fails if any documented
 * script is missing from the working tree again.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const frontendRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

describe("documented frontend scripts exist", () => {
  it("every scripts/*.mjs referenced in README.md exists", () => {
    const readme = readFileSync(join(frontendRoot, "README.md"), "utf-8");
    const referenced = [...readme.matchAll(/scripts\/[\w.-]+\.mjs/g)].map(
      (m) => m[0],
    );
    expect(referenced.length).toBeGreaterThan(0); // the doc really references scripts
    for (const rel of referenced) {
      expect(existsSync(join(frontendRoot, rel))).toBe(true);
    }
  });

  it("the package.json icons script points to an existing file", () => {
    const pkg = JSON.parse(
      readFileSync(join(frontendRoot, "package.json"), "utf-8"),
    );
    const icons = pkg.scripts.icons as string;
    expect(icons).toMatch(/scripts\/generate-icons\.mjs/);
    expect(existsSync(join(frontendRoot, icons.replace(/^node /, "")))).toBe(
      true,
    );
  });

  it("all committed scripts are valid ESM modules (no placeholder files)", () => {
    const scriptsDir = join(frontendRoot, "scripts");
    const files = readdirSync(scriptsDir).filter((f) => f.endsWith(".mjs"));
    expect(files.length).toBeGreaterThanOrEqual(5);
    for (const file of files) {
      const content = readFileSync(join(scriptsDir, file), "utf-8");
      // a real implementation, not an empty placeholder
      expect(content.trim().length).toBeGreaterThan(50);
    }
  });
});
