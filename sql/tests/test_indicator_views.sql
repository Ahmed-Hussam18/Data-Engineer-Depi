-- test_indicator_views.sql
-- Regression test for serving.v_indicator_series and serving.v_source_run_state
-- (created by sql/70_serving_indicators.sql / the 2026-12-04 migration).
--
-- RUN ONLY IN A DISPOSABLE INITIALIZED DATABASE (e.g. created from the
-- sql/00..65 chain, like eco_r2_audit) - never against the active project
-- database. All inserted rows are rolled back.
--
-- Covers:
--   1. both views exist
--   2. monthly period_date = first day of that month
--   3. annual period_date = first day of that year (period_month = 0)
--   4. CBE (official_file) and World Bank (world_bank) series are visible
--   5. a source without any pipeline run is classified never_run
--   6. reader can SELECT from both serving views
--   7. reader still CANNOT read dwh.fact_indicator or ops.pipeline_runs
--   8. NULL values (World Bank gaps) pass through as NULL, never zero
--   9. PRE-dim_date-coverage fixtures (monthly 2005-07, annual 1960) survive:
--      the views must never join dwh.dim_date, which only covers 2020+ and
--      would silently drop these historical indicator records

\set ON_ERROR_STOP on
\echo '== indicator views test: start =='
BEGIN;

-- ------------------------------------------------------------- fixtures
-- Test indicator codes are unique (TEST_ prefix) so this never collides
-- with real loaded data in the disposable database.

WITH ins AS (
    INSERT INTO dwh.dim_indicator (indicator_code, indicator_name, unit, frequency)
    VALUES ('TEST_CPI_INDEX', 'Test CPI index (2018/19 = 100)', 'index', 'monthly')
    RETURNING indicator_key
)
INSERT INTO dwh.fact_indicator
    (indicator_key, source_key, country, period_year, period_month, value)
SELECT i.indicator_key, s.source_key, 'EGY', f.period_year, f.period_month, f.value
FROM ins i
JOIN dwh.dim_source s ON s.source_name = 'official_file'
CROSS JOIN (VALUES
    (2026, 4, 287.0::numeric),      -- monthly, previous year exists
    (2026, 5, 290.0::numeric),
    (2025, 4, 249.8::numeric),      -- the YOY base month
    (2005, 7, 61.3::numeric)        -- BEFORE dim_date coverage (starts 2020)
) AS f(period_year, period_month, value);

WITH ins AS (
    INSERT INTO dwh.dim_indicator (indicator_code, indicator_name, unit, frequency)
    VALUES ('TEST_WB_INFLATE', 'Test World Bank inflation (annual %)', '%', 'annual')
    RETURNING indicator_key
)
INSERT INTO dwh.fact_indicator
    (indicator_key, source_key, country, period_year, period_month, value)
SELECT i.indicator_key, s.source_key, 'EGY', f.period_year, 0, f.value
FROM ins i
JOIN dwh.dim_source s ON s.source_name = 'world_bank'
CROSS JOIN (VALUES
    (1960, 5.0::numeric),           -- BEFORE dim_date coverage (starts 2020)
    (2024, 10.1::numeric),          -- annual rows carry period_month = 0
    (2025, 6.5::numeric),
    (2026, NULL::numeric)           -- World Bank gap: NULL stays NULL
) AS f(period_year, value);

-- A source that has never run (new dim_source row, no pipeline_runs entry).
INSERT INTO dwh.dim_source (source_name, source_type)
VALUES ('test_never_run_source', 'api');

-- --------------------------------------------------- 1. both views exist
DO $$
BEGIN
    IF to_regclass('serving.v_indicator_series') IS NULL THEN
        RAISE EXCEPTION 'serving.v_indicator_series does not exist';
    END IF;
    IF to_regclass('serving.v_source_run_state') IS NULL THEN
        RAISE EXCEPTION 'serving.v_source_run_state does not exist';
    END IF;
END $$;

-- ---------------------------------------- 2/3. monthly + annual period_date
DO $$
DECLARE
    v_monthly DATE;
    v_annual  DATE;
    v_freq    TEXT;
BEGIN
    SELECT period_date, frequency INTO v_monthly, v_freq
    FROM serving.v_indicator_series
    WHERE indicator_code = 'TEST_CPI_INDEX'
      AND period_year = 2026 AND period_month = 4;

    ASSERT v_monthly = DATE '2026-04-01',
        'Monthly period_date must be the first day of that month, got ' || v_monthly;
    ASSERT v_freq = 'monthly', 'Monthly series must keep frequency monthly';

    SELECT period_date INTO v_annual
    FROM serving.v_indicator_series
    WHERE indicator_code = 'TEST_WB_INFLATE' AND period_year = 2024;

    ASSERT v_annual = DATE '2024-01-01',
        'Annual period_date must be the first day of that year, got ' || v_annual;
END $$;

-- --------------------------- 4. CBE and World Bank series are both visible
DO $$
DECLARE
    v_cbe_rows  INTEGER;
    v_wb_rows   INTEGER;
    v_null_gap  NUMERIC;
BEGIN
    SELECT COUNT(*) INTO v_cbe_rows
    FROM serving.v_indicator_series
    WHERE source = 'official_file' AND indicator_code = 'TEST_CPI_INDEX';
    ASSERT v_cbe_rows = 4, 'Expected 4 test CBE rows, got ' || v_cbe_rows;

    SELECT COUNT(*) INTO v_wb_rows
    FROM serving.v_indicator_series
    WHERE source = 'world_bank' AND indicator_code = 'TEST_WB_INFLATE';
    ASSERT v_wb_rows = 4, 'Expected 4 test World Bank rows, got ' || v_wb_rows;

    -- 8. a missing World Bank value stays NULL (never zero)
    SELECT value INTO v_null_gap
    FROM serving.v_indicator_series
    WHERE indicator_code = 'TEST_WB_INFLATE' AND period_year = 2026;
    ASSERT v_null_gap IS NULL,
        'A World Bank gap must stay NULL, got ' || COALESCE(v_null_gap::text, 'NULL');
END $$;

-- --------- 9. pre-dim_date-coverage fixtures must survive (2005-07, 1960)
-- dim_date starts in 2020: any accidental JOIN to dwh.dim_date would drop
-- these rows. The views must return them with the correct period_date.
DO $$
DECLARE
    v_monthly_date DATE;
    v_monthly_freq TEXT;
    v_annual_date  DATE;
    v_annual_freq  TEXT;
BEGIN
    SELECT period_date, frequency
    INTO v_monthly_date, v_monthly_freq
    FROM serving.v_indicator_series
    WHERE indicator_code = 'TEST_CPI_INDEX'
      AND period_year = 2005 AND period_month = 7;

    IF v_monthly_date IS NULL THEN
        RAISE EXCEPTION 'The 2005-07 CBE row was dropped: the view likely '
            'joins dwh.dim_date (coverage starts 2020)';
    END IF;
    ASSERT v_monthly_date = DATE '2005-07-01',
        '2005-07 period_date must be DATE 2005-07-01, got ' || v_monthly_date;
    ASSERT v_monthly_freq = 'monthly', '2005-07 must stay frequency monthly';

    SELECT period_date, frequency
    INTO v_annual_date, v_annual_freq
    FROM serving.v_indicator_series
    WHERE indicator_code = 'TEST_WB_INFLATE'
      AND period_year = 1960;

    IF v_annual_date IS NULL THEN
        RAISE EXCEPTION 'The 1960 World Bank row was dropped: the view likely '
            'joins dwh.dim_date (coverage starts 2020)';
    END IF;
    ASSERT v_annual_date = DATE '1960-01-01',
        '1960 period_date must be DATE 1960-01-01, got ' || v_annual_date;
    ASSERT v_annual_freq = 'annual', '1960 must stay frequency annual';
END $$;

-- ------------------------------------- 5. never-run source classification
DO $$
DECLARE
    v_state TEXT;
    v_dag   TEXT;
BEGIN
    SELECT run_state, dag_id INTO v_state, v_dag
    FROM serving.v_source_run_state
    WHERE source = 'test_never_run_source';

    ASSERT v_state = 'never_run',
        'A source without runs must be classified never_run, got ' || v_state;
    ASSERT v_dag IS NULL, 'A never-run source must have no dag_id';
END $$;

-- ------------------------------------- 6. reader can SELECT both views
SET ROLE reader;
DO $$
DECLARE
    v_n INTEGER;
BEGIN
    SELECT COUNT(*) INTO v_n FROM serving.v_indicator_series;
    ASSERT v_n >= 8, 'reader must be able to read v_indicator_series';
    SELECT COUNT(*) INTO v_n FROM serving.v_source_run_state;
    ASSERT v_n >= 5, 'reader must be able to read v_source_run_state';
END $$;

-- ------------------------- 7. reader still cannot touch dwh / ops directly
DO $$
BEGIN
    PERFORM 1 FROM dwh.fact_indicator;
    RAISE EXCEPTION 'reader unexpectedly read dwh.fact_indicator';
EXCEPTION
    WHEN insufficient_privilege THEN NULL;   -- expected: still locked out
END $$;

DO $$
BEGIN
    PERFORM 1 FROM ops.pipeline_runs;
    RAISE EXCEPTION 'reader unexpectedly read ops.pipeline_runs';
EXCEPTION
    WHEN insufficient_privilege THEN NULL;   -- expected: still locked out
END $$;

RESET ROLE;

\echo 'PASS: indicator views exist, period_date math is correct (incl. pre-dim_date-coverage 2005-07 and 1960), CBE and World Bank series are visible, never_run is classified, and reader access boundaries hold.'
ROLLBACK;
\echo '== indicator views test: PASSED (all test rows rolled back) =='
