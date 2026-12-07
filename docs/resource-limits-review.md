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

1. **The snapshot is idle.** The real memory and CPU peaks happen during a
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
4. Wrong limits can interrupt an **active Airflow task or database
   operation** mid-run; the failed work then needs retries and
   reconciliation (re-running the task/pipeline and reconciling any partial
   writes) before the pipeline is consistent again — a worse outcome than
   the original LOW-priority audit finding.

## How to collect representative measurements (before introducing limits)

**Controlled measurement procedure — never as part of routine work or a
documentation task:**

1. Keep **all DAGs paused** by default. Do **not** unpause every DAG
   together.
2. Only run measurements inside an **explicitly approved measurement
   window**, authorized by the team/owner.
3. Run **one selected, approved DAG at a time** as a controlled manual run
   from the Airflow UI/CLI. Do **not** enable recurring schedules merely to
   measure resource usage.
4. Collect `docker stats --no-stream` samples throughout the selected
   workload (e.g. every ~30 s during the whole run, saved to a file).
5. Measure the other workloads **separately** (an `fx_gold_daily` run, a
   Grafana session rendering long ranges, a typical assistant chat) — do
   not mix workloads in one window.
6. Take the observed **peak** per service, add ~50% headroom, and only then
   set `mem_limit`/`cpus` per service (in the service block, or per-service
   overrides that keep the `airflow-init` bootstrap job unconstrained).
7. Re-measure after any limit change and confirm no service is OOM-killed or
   CPU-throttled during a real run (`docker inspect --format
   '{{.State.OOMKilled}}' <container>`).

## Related notes

- Docker Compose v2 syntax for limits is `mem_limit` / `cpus` (single-host
  deployment; `deploy.resources` applies to Swarm and is not used here).
- Binding all published ports to `127.0.0.1` limits **network exposure**
  (nothing is reachable from other machines); it does **not** protect the
  host from CPU/RAM exhaustion by the containers themselves — that is what
  resource limits would be for, once justified by measurements.
- There is no multi-tenant exposure to protect against in the current
  local-development posture.
