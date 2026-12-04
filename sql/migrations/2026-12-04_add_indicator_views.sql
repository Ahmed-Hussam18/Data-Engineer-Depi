\set ON_ERROR_STOP on

-- 2026-12-04_add_indicator_views.sql
-- Applies the indicator serving views to an EXISTING database (fresh
-- installs get the same views from sql/70_serving_indicators.sql, which the
-- first-start init script runs in name order).
-- Follows the established migration conventions: ON_ERROR_STOP, one
-- transaction, statements run as the etl_user table owner, and hard
-- assertions that roll everything back on any violation.
-- reader keeps exactly its existing rights: SELECT on serving, and NO
-- access to dwh or ops.

BEGIN;
SET LOCAL ROLE etl_user;

CREATE OR REPLACE VIEW serving.v_indicator_series AS
SELECT s.source_name  AS source,
       i.indicator_code,
       i.indicator_name,
       i.unit,
       i.frequency,
       f.country,
       f.period_year,
       f.period_month,
       CASE WHEN f.period_month BETWEEN 1 AND 12
            THEN make_date(f.period_year, f.period_month, 1)
            ELSE make_date(f.period_year, 1, 1)
       END          AS period_date,
       f.value
FROM dwh.fact_indicator f
JOIN dwh.dim_source     s ON s.source_key     = f.source_key
JOIN dwh.dim_indicator  i ON i.indicator_key  = f.indicator_key;

CREATE OR REPLACE VIEW serving.v_source_run_state AS
SELECT s.source_name AS source,
       pr.dag_id,
       pr.run_date,
       pr.status,
       COALESCE(pr.status, 'never_run') AS run_state,
       pr.started_at,
       pr.finished_at,
       pr.records_count,
       pr.error_message
FROM dwh.dim_source s
LEFT JOIN LATERAL (
    SELECT p.dag_id, p.run_date, p.status, p.started_at, p.finished_at,
           p.records_count, p.error_message
    FROM ops.pipeline_runs p
    WHERE p.source = s.source_name
    ORDER BY p.started_at DESC, p.run_id DESC
    LIMIT 1
) pr ON TRUE;

GRANT SELECT ON serving.v_indicator_series, serving.v_source_run_state TO reader;

DO $assert$
BEGIN
    IF to_regclass('serving.v_indicator_series') IS NULL
       OR to_regclass('serving.v_source_run_state') IS NULL THEN
        RAISE EXCEPTION 'Both indicator serving views must exist';
    END IF;
    IF NOT has_table_privilege('reader', 'serving.v_indicator_series', 'SELECT')
       OR NOT has_table_privilege('reader', 'serving.v_source_run_state', 'SELECT') THEN
        RAISE EXCEPTION 'reader must be able to SELECT both new serving views';
    END IF;
    IF has_schema_privilege('reader', 'dwh', 'USAGE')
       OR has_table_privilege('reader', 'dwh.fact_indicator', 'SELECT') THEN
        RAISE EXCEPTION 'reader must not gain access to the dwh schema';
    END IF;
    IF has_schema_privilege('reader', 'ops', 'USAGE')
       OR has_table_privilege('reader', 'ops.pipeline_runs', 'SELECT') THEN
        RAISE EXCEPTION 'reader must not gain access to the ops schema';
    END IF;
END
$assert$;

COMMIT;
