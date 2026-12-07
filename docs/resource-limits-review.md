# Docker Resource Limits Review (Phase 4, task P4-8)

**Decision: no fixed CPU/memory limits are introduced yet.** The evidence
currently available is an idle-snapshot only, which is not a representative
production-peak measurement. This document records the review, the evidence,
and how the team can collect the measurements needed before limits are
justified.

## What was evaluated

| Service | Role | Notes |
|---|---|---|
| `postgres` | primary database | read/write for ETL, serves API + Grafana (via `db-router`) |
| `demo-postgres` | optional failover snapshot (`demo-failover` profile) | intentionally **not** constrained without evidence |
| `db-router` | HAProxy TCP router for Grafana's DB connection | tiny footprint |
| `airflow-webserver` / `airflow-scheduler` / `airflow-init` | Airflow UI, scheduler, one-shot bootstrap | all inherit the shared `x-airflow-common` anchor — a limit added there affects **all three**, including the one-shot init |
| `api` | FastAPI | thin over `serving` views; the AI assistant adds bounded Groq calls (≤4 provider requests per chat) |
| `grafana` | dashboards | provisioned read-only |

## Available evidence (2026-12-07, idle snapshot)

Host: 15.7 GB RAM / 12 logical CPUs. Docker Desktop VM (WSL2) allocates
**7.6 GiB** to the engine. Measured with `docker stats --no-stream` while the
stack was up **and idle** (no DAG run, no scraping, no backfill, no demo
traffic):

| Container | CPU % | Memory usage |
|---|---|---|
| eco_airflow_web | 0.25% | 869.8 MiB |
| eco_airflow_scheduler | 3.63% | 636.1 MiB |
| eco_grafana | 2.57% | 454.7 MiB |
| eco_postgres | 1.37% | 84.6 MiB |
| eco_api | 0.21% | 73.3 MiB |
| eco_demo_postgres | 0.00% | 29.9 MiB |
| eco_db_router | 0.07% | 17.5 MiB |

Total project usage ≈ 2.1 GiB of the 7.6 GiB engine limit. One unrelated
container (`ecommerce_postgres`, not part of this project) was also running.

## Why fixed limits are NOT justified yet

1. **The snapshot is idle.** The real memory/c CPU peaks happen during a
   pipeline run (`metro_daily` crawl + transform + load) and during Grafana
   dashboards rendering long ranges — none of that was active.
2. **Airflow workers spike.** Airflow is the only component with a known
   bursty profile; an idle snapshot understates it. The shared
   `x-airflow-common` anchor also means one setting would hit `airflow-init`
   (a short-lived bootstrap job) together with the scheduler/webserver — the
   values need per-service overrides, not a blanket anchor limit.
3. **Postgres memory is workload-driven** (shared_buffers, connection
   count, query size) — the current 84.6 MiB idle value says nothing about a
   backfill or a large dashboard range query.
4. Wrong limits can cause OOM kills inside Postgres or Airflow mid-run and
   **corrupt an in-flight load**, which is a worse outcome than the original
   LOW-priority audit finding.

## How to collect representative measurements (before introducing limits)

1. Start the normal stack (`docker compose up -d`) with all DAGs unpaused.
2. Trigger (or wait for) a real `metro_daily` run and run
   `docker stats --no-stream` every ~30 s for the whole run; save the output
   (e.g. `docker stats --no-stream >> artifacts/resource-samples.txt`).
3. Repeat during: an `fx_gold_daily` run, a Grafana session rendering the
   Economic Analytics dashboard over "Last 1 year", and a typical assistant
   chat (Live Mode).
4. Take the observed **peak** per service, add ~50% headroom, and only then
   set `mem_limit`/`cpus` per service (in the service block, or per-service
   overrides that keep the `airflow-init` bootstrap job unconstrained).
5. Re-measure after any limit change and confirm no service is OOM-killed or
   CPU-throttled during a real run (`docker inspect --format
   '{{.State.OOMKilled}}' <container>`).

## Related notes

- Docker Compose v2 syntax for limits is `mem_limit` / `cpus` (single-host
  deployment; `deploy.resources` applies to Swarm and is not used here).
- The lowest-risk interim protection is the existing 127.0.0.1 port binding
  and the fact that all services share one developer workstation — there is
  no multi-tenant exposure to protect against.
