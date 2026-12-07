# Phase 6 — Final Presentation Rehearsal Guide

> Prepared for the five team roles defined in
> `docs/Egypt_Economic_Platform_Master_Checklist.md` (§0 role key).
> Rehearse in this order; total ≈ 25–30 minutes.

**Before the rehearsal:** `git clone` (or `git pull` on `main`), then
`cp .env.example .env` and `docker compose up -d --build`. Wait ~2 minutes and
confirm every service is healthy with `docker compose ps` (full walkthrough:
`docs/TEAM_SETUP.md`). All Airflow DAGs start paused — unpause in the UI
(`http://localhost:8080`) when a live collection run is part of the demo.

Start the React frontend in a separate terminal from the repository root:

```bash
cd frontend
npm ci
npm run dev
```

Open the dashboard at <http://localhost:5173>.

---

## 1. R2 — Scraping & Cleaning Lead (Ali Ahmed farag)

**Owns:** Metro Markets scraper, `cleaning.py`, staging, `records_rejected`,
responsible-scraping compliance (`src/connectors/static_site.py`,
`src/common/cleaning.py`, `src/transform/static_site_staging.py`,
`dags/metro_daily.py`, `tests/test_static_site.py`, `tests/test_cleaning.py`).

**Demo (≈5 min):**
1. Show `docs/sources.md` §15 — the documented written permission from Metro
   Markets and the safeguards (responsible scraping).
2. Open Airflow (`http://localhost:8080`) → `metro_daily` → Grid: show the
   8-task template (`start_run → extract_and_validate → upload_raw → transform
   → quality_gate → load → post_load_checks → finish_run`).
3. Open the frontend **Commodity Prices** page: live basket prices, search and
   category filtering, one product's history with 30D/90D/1Y.
4. Point at `ops.records_rejected` evidence: rows the quality gate rejected
   never reach staging (query via `docker compose exec postgres psql -U
   $POSTGRES_USER -d eco -c "SELECT * FROM ops.records_rejected LIMIT 5"`).

## 2. R1 — Ingestion Lead (ahmed el sayed)

**Owns:** FX/Gold + World Bank APIs, official CBE file, `raw_store`
(`src/connectors/{base,fx_gold,world_bank,official_file}.py`,
`src/common/raw_store.py`, `docs/role1_ingestion.md`).

**Demo (≈5 min):**
1. Show the three API/file connectors and the raw store (raw JSON/HTML/Excel
   preserved as received).
2. Airflow → `fx_gold_daily`, `world_bank_weekly`, `official_file_monthly`
   (explain the manual-only CBE policy: the DAG stays paused until a new
   workbook is placed).
3. Frontend **Overview** → USD/EGP and Gold 21K KPIs come from
   `GET /fx-gold/history` (show `curl http://localhost:8000/fx-gold/history?code=USD`).
4. Mention the resumable historical backfill (1,006 days of FX/gold history).

## 3. R3 — Warehouse & SQL Lead (Amr nabil)

**Owns:** ERD, all DDL, SCD2, UPSERT, basket index, serving views
(`sql/*.sql`, `docs/warehouse.md`, `docs/erd/`).

**Demo (≈5 min):**
1. Walk the ERD (`docs/erd`): dimensions (`dim_product` is SCD Type 2) and
   facts (`fact_price`, `fact_gold_fx`, `fact_indicator`).
2. Show a `serving` view straight from SQL:
   `docker compose exec postgres psql -U $POSTGRES_USER -d eco -c
   "SELECT * FROM serving.v_basket_index ORDER BY index_date"`.
3. Explain the basket price index (base = 100) and the fixed 15-product
   basket, including the documented product replacement (1671 → 2895).
4. Emphasize: **serving views are the API contract** — the backend never reads
   staging/dwh directly.

## 4. R4 — Orchestration & Quality Lead (kareem shehata)

**Owns:** Airflow DAGs, retries/logging, quality gate, `ops` schema, optional
Azure raw upload (`dags/`, `src/quality/checks.py`, `src/common/ops_log.py`,
`src/common/blob_upload.py`, `docs/r4_airflow_quality.md`).

**Demo (≈5 min):**
1. Airflow UI: retries per DAG (metro 1, official_file 2), logging, and the
   `ops.pipeline_runs` audit trail.
2. Show the pre-load `quality_gate` and post-load checks failing safely
   (rejected records are logged, bad data never loads).
3. Optional: the Azure `upload_raw` task (skipped automatically when
   `AZURE_STORAGE_ACCOUNT` is empty).
4. Show the automatic demo-backup failover evidence
   (`docs/demo_failover.md`) — the primary→demo→primary transition is proven
   in CI (`test` job) and must not be re-run destructively during the demo.

## 5. R5 — Platform & DevOps Lead (Ahmed)

**Owns:** repo, Docker Compose, FastAPI, Grafana, CI, README
(`docker-compose.yml`, `api/main.py`, `grafana/`, `.github/workflows/ci.yml`).

**Demo (≈5–7 min):**
1. `docker compose up -d --build` starts the backend services from a clean
   checkout (evidence: checklist 8.9). Start React using the steps above.
2. GitHub Actions CI: four jobs (test incl. live failover, fresh-checkout,
   frontend, airflow-tests) all green on `main`.
3. Frontend tour: **Overview** (6 KPIs, Economic Trends, prices + data
   sources), **Compare & Analyze** (select up to 4 series, base-100
   normalization), the Live/Demo switch in the header (switch to Demo →
   clearly labeled simulated data; switch back to Live — no stale values).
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
  labels the serving database on every response (`X-Data-Source`).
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
