# Project Scripts Reference

Complete inventory of every tracked script, generated from the actual
repository contents (`git ls-files "scripts/**" "frontend/scripts/**"`).

Two locations:

| Location | Purpose |
|---|---|
| `scripts/` (repository root) | Project/data maintenance scripts (Python, run inside the project virtual environment) |
| `frontend/scripts/` | Frontend validation, browser acceptance checks, and asset utilities (Node .mjs, run from `frontend/`) |

Conventions:

- **Safe validation checks**: `frontend/scripts/*-check.mjs` — they start and
  stop a local `vite preview` server on port 4173, never touch the database
  or Airflow, and produce no screenshots/videos.
- **Intentional-use scripts**: the root scripts and the asset generators
  write persistent data/files — run them only when you mean it.

## Root `scripts/` (Python — run from the repository root)

### `scripts/backfill_fx_gold.py`

- **Purpose:** resumable historical backfill of FX/gold daily rates. For each
  day it calls the FX/gold API for that date and stores the raw response in
  `raw.api_responses`; a date is complete when its stored payload parses to
  exactly 7 valid records with zero rejected rows. Complete dates are
  skipped, so the script can be interrupted and re-run safely.
- **Command:** `python scripts/backfill_fx_gold.py 2024-03-02 2026-12-02`
- **Working directory:** repository root.
- **Prerequisites:** internet access, the Docker Compose database running
  (it connects through the normal Compose configuration), and the Python
  environment from `requirements-dev.txt`.
- **Network access:** yes (FX/gold CDN endpoints).
- **Database/data writes:** **yes — writes rows into `raw.api_responses`**
  (persistent). Loading into the DWH happens through the normal
  `fx_gold_daily` pipeline.
- **Side effects:** fills the raw layer with one payload per historical day
  (thousands of rows for a multi-year range).

### `scripts/fetch_samples.py`

- **Purpose:** one-time bootstrap of **real** sample files for the parser
  tests (checklist tasks 1.13/1.14): fetches current FX/Gold and World Bank
  responses and verifies EGP/XAU presence.
- **Command:** `python scripts/fetch_samples.py`
- **Working directory:** repository root.
- **Prerequisites:** internet access and the Python environment
  (`src/connectors` imports).
- **Network access:** yes (FX/Gold API and World Bank API).
- **Database/data writes:** no database access; **overwrites the tracked
  sample files** in `tests/samples/` (`fx_gold_sample.json`,
  `world_bank_sample.json`) with fresh real data.
- **Side effects:** replaces those sample files — only run when refreshing
  the samples is intended.

## `frontend/scripts/` (Node .mjs — run from `frontend/`)

All browser checks are offline: they mock/serve the frontend locally and
never touch the database, Airflow, or any external API, and they produce **no
screenshots, videos, or other media**.

### `frontend/scripts/compare-interaction-check.mjs`

- **Purpose:** functional Compare & Analyze interaction check on the real
  UI: selects series, verifies the max-of-four rule with disabled options,
  verifies Base-100 ↔ raw-values switching and the empty-selection message.
- **Command:** `node scripts/compare-interaction-check.mjs`
- **Prerequisites:** the production build (`npm run build`); the script
  starts its own preview server.
- **Exits non-zero** when an assertion fails.

### `frontend/scripts/console-check.mjs`

- **Purpose:** loads all six routes in Demo and Live modes and fails on any
  uncaught page error or unexpected console error (known CORS-blocked
  requests on non-allowlisted origins are reported separately).
- **Command:** `node scripts/console-check.mjs`
- **Prerequisites:** production build; the script starts its own preview
  server.

### `frontend/scripts/live-mode-check.mjs`

- **Purpose:** Live/Demo behavior acceptance: with the backend unreachable,
  Live Mode must show an error state and keep the selected mode (never
  silently switching to Demo); Demo Mode must still render every page; mode
  persistence in `localStorage`; mobile drawer navigation.
- **Command:** `node scripts/live-mode-check.mjs`
- **Prerequisites:** production build; expects the **backend to be down** —
  do not run it while you need the live API.
- **Note:** starts its own preview server; produces no media.

### `frontend/scripts/responsive-check.mjs`

- **Purpose:** responsive acceptance at 360/390/768/1024/1440/1920 px across
  all six routes: no horizontal overflow, correct navigation per breakpoint
  (sidebar / bottom nav / drawer), touch-target sizes, chart sizing, and
  Demo data rendering.
- **Command:** `node scripts/responsive-check.mjs`
- **Prerequisites:** production build; the script starts its own preview
  server.

### `frontend/scripts/preview-server.mjs`

- **Purpose:** shared helper (not run directly) used by the checks above:
  starts `vite preview` on port 4173 and guarantees the whole process tree
  is killed afterwards.
- **Side effect:** **kills any process listening on port 4173** before
  starting (stale preview servers) — do not run checks while something
  legitimate occupies that port.

### `frontend/scripts/generate-icons.mjs`

- **Purpose:** raster brand-asset generator: renders
  `public/assets/brand/logo-icon.svg` into `favicon.ico`,
  `apple-touch-icon.png` and `public/icons/pwa-192.png` / `pwa-512.png` so
  all icons come from one source SVG.
- **Command:** `npm run icons` (from `frontend/`).
- **Prerequisites:** dev dependencies installed (`sharp`).
- **Data writes:** **overwrites the tracked icon files** listed above —
  run only when the brand source changes intentionally.

### `frontend/scripts/extract-reference-assets.mjs`

- **Purpose:** one-off design-tooling script: crops inspection/asset regions
  from the approved reference screenshot
  (`frontend/design-reference/overview-reference.png`) with Playwright.
- **Command:** `node scripts/extract-reference-assets.mjs inspect|extract`
- **Prerequisites:** Playwright browsers installed; the reference file
  present.
- **Data writes:** writes PNG crops to
  `frontend/design-reference/crops/` (git-ignored) plus a reference copy —
  no tracked files are modified.

## Related npm scripts (`frontend/package.json`)

| Script | Command | Purpose |
|---|---|---|
| `npm run dev` | `vite` | Development server (CORS-allowlisted origin `localhost:5173`) |
| `npm run build` | `tsc -b && vite build` | Production build into `dist/` |
| `npm run preview` | `vite preview` | Serve the production build |
| `npm run typecheck` | `tsc -b --noEmit` | TypeScript check |
| `npm run lint` | `eslint src` | ESLint |
| `npm test` | `vitest run` | Unit/component tests |
| `npm run test:watch` | `vitest` | Watch-mode tests |
| `npm run icons` | `node scripts/generate-icons.mjs` | Regenerate favicon/PWA icons |
