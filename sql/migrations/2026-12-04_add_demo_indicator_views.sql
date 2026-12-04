\set ON_ERROR_STOP on

-- Run as the demo PostgreSQL admin that restored the archive with --no-owner.
-- The demo creates reader but has no etl_user. Only the views are installed.
BEGIN;

\ir ../serving/indicator_views.sql

GRANT USAGE ON SCHEMA serving TO reader;
GRANT SELECT ON serving.v_indicator_series, serving.v_source_run_state TO reader;

COMMIT;
