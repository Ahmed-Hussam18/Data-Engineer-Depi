# Phase 6 — Final Presentation Rehearsal Guide

> Prepared for the five team roles defined in
> `docs/Egypt_Economic_Platform_Master_Checklist.md` (§0 role key).
> Rehearse in this order — **R1 → R2 → R3 → R4 → R5**; total ≈ 25–30 minutes.

## Rehearsal Schedule

| # | Speaker | Focus | Time |
|---|---|---|---|
| 1 | **R1 — Ingestion Lead** (ahmed el sayed) | API/file ingestion, raw store | ≈ 5 min |
| 2 | **R2 — Scraping & Cleaning Lead** (Ali Ahmed farag) | Metro scraping, cleaning, staging + frontend contribution | ≈ 6 min |
| 3 | **R3 — Warehouse & SQL Lead** (Amr nabil) | ERD, DDL, serving views | ≈ 5 min |
| 4 | **R4 — Orchestration & Quality Lead** (kareem shehata) | Airflow DAGs, quality gates, `ops` | ≈ 5 min |
| 5 | **R5 — Platform & DevOps Lead** (Ahmed) | Docker, FastAPI, CI, Grafana, AI Assistant | ≈ 6–7 min |
| | **Total** | | **≈ 27–28 min (target 25–30)** |

**Before the rehearsal (Windows PowerShell):** `git clone` (or `git pull` on
`main`), then:

```powershell
Copy-Item .env.example .env
docker compose up -d --build
```

Wait ~2 minutes, then check readiness with `docker compose ps` (full
walkthrough: `docs/TEAM_SETUP.md`). What "ready" looks like — judge each
service by its role, do not require every container to be `healthy`:

- the core demo services — `postgres`, `db-router`, `api`,
  `airflow-webserver`, `airflow-scheduler`, `grafana` — must be `Up`
  (the health-checked ones show `healthy`);
- `airflow-init` showing `Exited (0)` is **normal** — it is a one-shot
  bootstrap container, not a failure;
- `demo-postgres` is optional: it only starts with the `demo-failover`
  compose profile, so its absence in a normal demo is expected.

All Airflow DAGs start paused. For a live collection demo, unpause the relevant
FX/gold, World Bank, or Metro DAG in the UI (`http://localhost:8080`). Keep
`official_file_monthly` paused between workbook updates; only unpause and
trigger it after replacing the CBE workbook manually, then pause it again
when the run finishes (see `docs/TEAM_SETUP.md`).

Start the React frontend in a separate terminal from the repository root:

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

Open the dashboard at <http://localhost:5173>.

> The `psql` one-liners below use `-U eco_admin` (the default `POSTGRES_USER`
> from `.env.example`) so they paste cleanly into PowerShell — adjust the
> username only if your `.env` overrides it.

---

## 1. R1 — Ingestion Lead (ahmed el sayed)

**Owns:** FX/Gold + World Bank APIs, official CBE file, `raw_store`
(`src/connectors/{base,fx_gold,world_bank,official_file}.py`,
`src/common/raw_store.py`, `docs/role1_ingestion.md`).

**Demo (≈5 min):**
1. Show the three API/file connectors and the raw store (everything is
   preserved exactly as received). The Metro HTML payload preserved in the
   raw store is produced by R2's connector — do not present Metro scraping
   as part of ingestion.
2. Airflow → `fx_gold_daily`, `world_bank_weekly`, `official_file_monthly`
   (explain the manual-only CBE policy: the DAG stays paused until a new
   workbook is placed).
3. Frontend **Overview** → USD/EGP and Gold 21K KPIs come from
   `GET /fx-gold/history`
   (`Invoke-RestMethod "http://localhost:8000/fx-gold/history?code=USD"`).
4. Mention the resumable historical backfill — **1,008 distinct days of
   FX/gold history (verified against the current database on 2026-12-06;
   the count grows with every collection run, so re-check it on demo day
   with `SELECT COUNT(DISTINCT rate_date) FROM staging.fx_gold_clean;`)**.

## 2. R2 — Scraping & Cleaning Lead (Ali Ahmed farag)

**Owns:** Metro Markets scraper, `cleaning.py`, staging, `ops.records_rejected`
(`src/connectors/static_site.py`, `src/common/cleaning.py`,
`src/transform/static_site_staging.py`, `tests/test_static_site.py`,
`tests/test_cleaning.py`). Responsible scraping is a team-wide requirement —
R2 presents the Metro safeguards within those approved procedures
(`docs/sources.md` §4; Master Checklist §15), it is not an R2-exclusive
mandate. The `metro_daily` DAG that runs this pipeline is demonstrated by
R4 — do not walk the Airflow grid from this section.

**Demo (≈6 min):**
1. Show `docs/sources.md` §4 — the documented written permission from Metro
   Markets and the safeguards (the corresponding checklist items are
   Master Checklist §15).
2. Open the frontend **Commodity Prices** page: live basket prices, search and
   category filtering, one product's history with 30D/90D/1Y.
3. Point at `ops.records_rejected` evidence: product records that fail
   parsing or validation are logged to `ops.records_rejected` at
   cleaning/build time and **never enter staging** — this is the
   cleaning-time rejection path, distinct from R4's pre-load quality gate
   (query via
   `docker compose exec postgres psql -U eco_admin -d eco -c "SELECT * FROM ops.records_rejected LIMIT 5"`).

### Additional Contribution — Frontend Development

Beyond the core R2 responsibilities above, I also contributed to building the
platform's **user interface** — the React frontend that makes Egypt's
economic data easy to explore and act on:

- **Overview** — an at-a-glance summary of the key economic indicators
  (USD/EGP, Gold 21K, CPI, basket index, pipeline status) plus the
  Economic Trends chart.
- **Commodity Prices** — the fixed 15-product basket with search, category
  filtering, and a per-product price history (30D/90D/1Y) to follow price
  changes over time.
- **Compare & Analyze** — select up to 4 series (products, FX/gold,
  indicators), align them over a shared period, and optionally normalize to
  base = 100 for a fair comparison.
- **AI Assistant** — chat with the economic data in plain language: real
  Groq-backed answers from the platform's serving views in Live Mode
  (optionally with a chart), or clearly labeled predefined scenarios in
  Demo Mode.
- **Live / Demo Mode** — the header switch between live collected data and
  clearly labeled simulated demo data.

I also helped design and build the interface elements themselves: the
full-height sidebar and its navigation (with the approved colorful Lucide
icon set and clean hover states), the integration of the approved Egypt
Economic Intelligence logo, and the overall UI styling of the brand's green
identity. The pages are demonstrated hands-on in the walkthroughs above and
in R5's integration tour; the platform wiring behind them (FastAPI, Docker,
CI) is R5's part.

**Short script (≈30–45 seconds, first person):**

> "Beyond my data-pipeline role, I helped build the platform's user
> interface. The goal was simple: make Egypt's economic data easy to see and
> act on. The Overview page gives you the key indicators at a glance —
> USD/EGP, gold, CPI, and our basket index. In Commodity Prices you can
> search and filter the 15-product basket and open any product's price
> history over 30 days, 90 days, or a year. Compare & Analyze lets you line
> up to four series on one chart, normalized to base 100 for a fair
> comparison. And with the AI Assistant you can ask questions about the data
> in plain language — with real answers from our serving database in Live
> Mode, or labeled sample scenarios in Demo Mode. All of it is wrapped in a
> clean, consistent interface: a full-height sidebar, clear navigation, and
> our approved branding."

## 3. R3 — Warehouse & SQL Lead (Amr nabil)

**Owns:** ERD, all DDL, SCD2, UPSERT, basket index, serving views
(`sql/*.sql`, `docs/warehouse.md`, `docs/erd/`).

**Demo (≈5 min):**
1. Walk the ERD (`docs/erd`): dimensions (`dim_product` is SCD Type 2) and
   facts (`fact_price`, `fact_gold_fx`, `fact_indicator`).
2. Show a `serving` view straight from SQL:
   `docker compose exec postgres psql -U eco_admin -d eco -c
   "SELECT * FROM serving.v_basket_index ORDER BY index_date"`.
3. Explain the basket price index (base = 100) and the fixed 15-product
   basket, including the documented product replacement (1671 → 2895).
4. Emphasize: **serving views are the API contract** — the backend never reads
   staging/dwh directly.

## 4. R4 — Orchestration & Quality Lead (kareem shehata)

**Owns:** Airflow DAGs — including `dags/metro_daily.py` — retries/logging,
quality gate, `ops` schema, optional Azure raw upload (`dags/`,
`src/quality/checks.py`, `src/common/ops_log.py`, `src/common/blob_upload.py`,
`docs/r4_airflow_quality.md`).

**Demo (≈5 min):**
1. Airflow UI: retries per DAG (metro 1, official_file 2), logging, and the
   `ops.pipeline_runs` audit trail.
2. Walk `metro_daily`'s 8-task template in the Grid view
   (`start_run → extract_and_validate → upload_raw → transform →
   quality_gate → load → post_load_checks → finish_run`), then show the two
   quality layers precisely:
   - the **critical pre-load `quality_gate`** — it runs *after* staging; if a
     critical check fails the task raises and `load` never runs, so the
     staging data stays in staging and never reaches the DWH (the gate's
     outcome is recorded in `ops.quality_results`). Failing the gate does
     **not** mean the records never entered staging — the earlier
     parse/validation rejection path (`ops.records_rejected`, shown by R2)
     is what keeps bad records out of staging in the first place; and
   - the **post-load checks** — they run *after* the load and log warnings
     to `ops.quality_results`; they are follow-up validation, not a
     retroactive block of loaded data.
3. Optional: the Azure `upload_raw` task (skipped automatically when
   `AZURE_STORAGE_ACCOUNT` is empty).
4. Show the automatic demo-backup failover evidence
   (`docs/demo_failover.md`) — the primary→demo→primary transition is proven
   in CI (`test` job) and must not be re-run destructively during the demo.

## 5. R5 — Platform & DevOps Lead (Ahmed)

**Owns:** repo, Docker Compose, FastAPI, Grafana, CI, README
(`docker-compose.yml`, `api/main.py`, `grafana/`, `.github/workflows/ci.yml`).

**Demo (≈6–7 min):**
1. `docker compose up -d --build` starts the backend services from a clean
   checkout (evidence: checklist 8.9). Start React using the steps above.
2. GitHub Actions CI: four jobs (test incl. live failover, fresh-checkout,
   frontend, airflow-tests) — green on the latest `main` run (verify the
   newest run in the Actions tab just before presenting rather than quoting
   this guide).
3. Platform integration of the frontend (the pages and UX themselves are
   presented by R2): show that the React app talks only to the FastAPI
   endpoints backed by R3's serving views — e.g. open **Compare & Analyze**
   while the Network tab shows requests to `/prices/latest`,
   `/indicators`, or `/fx-gold/history` — and demonstrate
   the Live/Demo switch behavior from the platform side: switch to Demo
   (clearly labeled simulated data), switch back to Live — no stale values.
4. Grafana (`http://localhost:3000`): Economic Analytics + Pipeline Health
   dashboards.
5. Close with known limitations (short collection window, CBE gaps,
   correlation ≠ causation disclaimer) and demo the **AI Assistant** in
   Live Mode (real Groq-backed answers from the platform's serving data,
   optionally with a chart) and in Demo Mode (labeled predefined
   scenarios).

---

## Shared talking points

- **Live/Demo honesty:** Live never silently falls back to Demo; the API
  labels serving-view data responses with `X-Data-Source`.
- **Testing:** CI runs four workflow jobs (backend pytest incl. a live
  Docker failover exercise, fresh-checkout, frontend, airflow regression
  tests) — quote the green results of the latest run rather than fixed
  totals. Browser acceptance at six viewport widths.
- **Missing observations** are gaps / "N/A", never zeros.
- **AI Assistant:** in Live Mode a real Groq-backed assistant answers from
  the platform's own serving data (allowlisted read-only tools, optional
  charts); in Demo Mode it serves clearly labeled predefined scenarios.
  The Groq API key must be configured on the backend (`GROQ_API_KEY` in
  `.env`) — it is never shown during the presentation and never reaches
  the frontend.

> Checklist 8.11 (presentation rehearsal) can be marked complete only after
> this rehearsal actually takes place with the team.
