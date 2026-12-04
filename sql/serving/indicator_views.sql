-- One row per indicator observation: the monthly CBE CPI index and its
-- computed year-over-year series (source 'official_file'), plus the annual
-- World Bank inflation series (source 'world_bank').
-- period_date is the first day of the month for monthly series (the
-- Grafana time column); for annual series (period_month = 0, the
-- dwh.fact_indicator convention) it is the first day of that year.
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

-- Every project source with its LATEST pipeline run, or `never_run` when the
-- source has no run yet. Built from dwh.dim_source (which seeds all four
-- project sources) so a never-run source stays visible in Pipeline Health
-- instead of silently disappearing. The latest run is chosen exactly like
-- serving.v_pipeline_status: latest started_at, then highest run_id.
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
