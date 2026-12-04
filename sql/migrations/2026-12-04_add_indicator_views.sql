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

\ir ../serving/indicator_views.sql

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
