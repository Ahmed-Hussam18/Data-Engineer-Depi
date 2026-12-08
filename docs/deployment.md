# Deployment — Vercel (Frontend + FastAPI) + Neon PostgreSQL

Production deployment of the Egypt Economic Intelligence Platform. Apache
Airflow and Grafana are **not** deployed here; the data warehouse lives in
Neon and is refreshed by running the DAGs elsewhere.

## Architecture

```
Sources -> Connectors -> Raw -> Staging -> DWH -> Serving
                                                  |
                                            FastAPI (Vercel Python Function)
                                                  |
                                   React frontend (Vercel static, Vite)
                                     Neon PostgreSQL (database)
```

## Public URLs

| Service | URL |
|---|---|
| Frontend | https://eeip-frontend.vercel.app |
| Backend API | https://eeip-backend.vercel.app |

## Vercel projects

Team: `aliahmedfarag1-4630s-projects` (Hobby).

### eeip-frontend
- Root Directory: `frontend`
- Framework: Vite
- Build Command: `npm run build`
- Output Directory: `dist`
- SPA rewrite (`frontend/vercel.json`): every path -> `/index.html`
  (`frontend/vercel.json`) so `BrowserRouter` deep links survive a refresh.
- Environment: `VITE_API_BASE_URL` (build-time; redeploy after changing it).

### eeip-backend
- Root Directory: repository root
- Framework: Other (Python functions)
- Entrypoint: `api/index.py` re-exports `app` from the existing `api/main.py`.
- Dependencies: root `requirements.txt` (mirrors `api/requirements.txt`).
- Routing: `vercel.json` rewrites every path to `/api/index`, so the FastAPI
  routes stay exactly `/health`, `/prices/latest`, `/products/{id}/history`,
  `/index`, `/pipeline/status`, `/pipeline/sources`, `/indicators`,
  `/fx-gold/history`, `/assistant/chat`.
- Function `maxDuration`: 60 seconds.

## Neon

- Project: `eeip-production` (id `plain-poetry-56354110`), region `aws-us-east-1`.
- Branch `production` (`br-icy-band-av4er0q1`), database `neondb`.
- Roles (created by SQL, passwords stored outside Git):
  - `reader` — FastAPI only: `USAGE` on `serving`, `SELECT` on serving views.
  - `etl_user` — future ETL: full privileges on `raw/staging/dwh/ops/serving`.
  - `neondb_owner` is a member of `etl_user` so the warehouse scripts can
    `SET ROLE etl_user` where required.
- SSL is required by Neon; libpq negotiates TLS (`sslmode=prefer` default,
  `require` used for reader verification).

## Environment variables (names only)

Backend (`eeip-backend`, Preview + Production):

| Name | Purpose |
|---|---|
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Neon reader connection |
| `DB_CONNECT_TIMEOUT_SECONDS` | `10` (Neon compute wake-up) |
| `CORS_ALLOWED_ORIGINS` | Exact frontend origins, comma-separated |
| `GROQ_API_KEY` | AI Assistant (secret) |
| `GROQ_MODEL`, `GROQ_TIMEOUT_SECONDS` | Assistant provider settings |
| `DEMO_DB_*` | Optional Demo Failover snapshot (not configured) |

Frontend (`eeip-frontend`): `VITE_API_BASE_URL=https://eeip-backend.vercel.app`.

Never place database credentials or `GROQ_API_KEY` in frontend variables.

## Database migration

Source: the local Docker PostgreSQL (`eco_postgres`, database `eco`).
Strategy: **full database restore** (the dump contains schema and data).

1. Verified backup (custom format, outside the repository):
   `pg_dump -Fc` of `eco`; integrity checked with `pg_restore -l`.
2. Target was verified **empty** first (only the `public` schema).
3. Restore into the empty Neon database:
   `pg_restore --no-owner --no-privileges --exit-on-error`.
4. Re-applied grants afterwards (reader = serving-only read; etl_user = ETL).
5. Verification: every table matched the backup snapshot exactly, and the
   reader role could read all serving views but not `dwh`.

Restored snapshot highlights: `dwh.fact_price` 74, `dwh.fact_gold_fx` 7056,
`dwh.fact_indicator` 494, `dwh.dim_product` 16, `ops.pipeline_runs` 16,
11 serving views.

Note: the local Airflow stack keeps ingesting into the source database, so
the source now holds newer rows than the deployed snapshot. Nothing is lost;
a later re-snapshot can refresh Neon.

`sql/tests/demo_data.sql` (mock data) was never loaded.

## Deployment commands

```powershell
# Backend (repository root, linked to eeip-backend)
vercel deploy            # Preview
vercel deploy --prod     # Production

# Frontend (frontend/, linked to eeip-frontend)
vercel deploy --yes
vercel deploy --prod --yes
```

## Verification performed

- Backend: `/health` -> `{"status":"ok","active_database":"primary"}`;
  `/prices/latest` 15 rows; `/index` 4; `/indicators` 3 series;
  `/fx-gold/history` 7056 rows; `X-Data-Source: primary`; CORS allows only
  the configured origins (preflight 200).
- AI Assistant: real Groq request through the deployed UI answered in ~2 s.
- Frontend: all pages load, `/prices` deep link survives refresh, Demo Mode
  works with the backend blocked, no console errors or CORS failures.

## Known limitations

- Hobby functions have a duration cap (configured `maxDuration` 60 s). The
  assistant's worst case is bounded by the client timeout of 150 s
  (`LIVE_ASSISTANT_TIMEOUT_MS`); a very long request could be cut off by the
  platform. Measured requests took ~2 s.
- Vercel Hobby is for non-commercial use.
- Preview deployments are protected by Vercel Authentication; production is
  public.
- `CORS_ALLOWED_ORIGINS` lists exact origins: a new preview URL needs adding
  before browser Live Mode works from it.
- The backend uses a direct Neon endpoint (no pooler). At higher concurrency,
  switch to the pooled endpoint after verifying the read-only session setting.

## Rollback

- Vercel: promote the previous Ready deployment in the dashboard (or
  `vercel promote <url>`); no data is deleted.
- Database: the verified source backup is kept outside the repository; the
  original local database is untouched. A Neon branch can be created from
  the current state before any future change.
