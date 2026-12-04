-- 70_serving_indicators.sql
-- Owner: R3 (Warehouse & SQL Lead)
-- Serving views for the economic-indicator series (CBE monthly CPI and the
-- World Bank annual inflation series), read by Grafana with the `reader`
-- role (SELECT on serving only). Views run with their owner's rights
-- (etl_user), so they can read dwh/ops without exposing those schemas.
--
-- IMPORTANT: these views intentionally do NOT join dwh.dim_date. dim_date
-- covers 2020-01-01 onwards, while the CBE CPI series begins in 2005-07 - a
-- dim_date join would silently drop 2005-2019. The period is exposed as
-- period_year / period_month plus a period_date built with make_date().

SET ROLE etl_user;
\ir serving/indicator_views.sql
RESET ROLE;
