import logging
import os
from contextlib import closing
from datetime import date, datetime
from decimal import Decimal

import psycopg2
from fastapi import FastAPI, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel

logger = logging.getLogger(__name__)

app = FastAPI(
    title="Egypt Economic Intelligence Platform",
    description="API for Egyptian economic data and indicators.",
    version="0.2.0",
)

# --------------------------------------------------------------------- CORS
# The development frontend runs on http://localhost:5173. Origins are
# configurable through CORS_ALLOWED_ORIGINS (comma-separated) so deployments
# can extend the list without code changes. No wildcard origins: an explicit
# list is required, and a "*" configuration fails fast instead of silently
# opening the API. Credentials are not enabled: the API is read-only and
# stateless, so no cookies travel with cross-origin requests.
# X-Data-Source is both an allowed REQUEST header and an EXPOSED RESPONSE
# header, so browser JavaScript can read which database served the data.
CORS_ALLOWED_ORIGINS_ENV = "CORS_ALLOWED_ORIGINS"
DEFAULT_CORS_ORIGINS = ("http://localhost:5173",)


def _allowed_origins() -> list[str]:
    """Origins allowed by CORS, parsed from the environment.

    Falls back to the development frontend origin when the variable is unset
    or contains no usable entries. A wildcard configuration is rejected:
    the platform must never open itself to every origin by accident.
    """
    raw = os.getenv(CORS_ALLOWED_ORIGINS_ENV, "")
    origins = [origin.strip() for origin in raw.split(",") if origin.strip()]
    if not origins:
        origins = list(DEFAULT_CORS_ORIGINS)
    if "*" in origins:
        raise ValueError(
            f"{CORS_ALLOWED_ORIGINS_ENV} must list explicit origins; "
            "'*' is not allowed"
        )
    return origins


app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins(),
    allow_credentials=False,
    allow_methods=["GET", "OPTIONS"],
    allow_headers=["X-Data-Source"],
    expose_headers=["X-Data-Source"],
)

HEALTH_QUERY = "SELECT 1 FROM serving.v_latest_prices LIMIT 1"

# SQLSTATEs that represent genuine database unavailability (task 7.9 reviewer
# feedback): admin shutdown, crash recovery pending, and connection-capacity
# exhaustion. Schema (42P01), permission (42501), authentication (28P01) and
# query errors are deliberately NOT in this set - they must surface instead of
# silently activating the older demo snapshot.
AVAILABILITY_SQLSTATES = frozenset({"57P01", "57P02", "57P03", "53300"})


def _is_availability_failure(exc: Exception) -> bool:
    """True only for connection/availability failures.

    Server-side errors are classified by SQLSTATE: connection-class codes
    (08xxx) and the shutdown/unavailability states above mean the database is
    genuinely unavailable and the demo fallback may serve. A missing view,
    insufficient privileges, an invalid password, or a query error must
    surface instead. Connection-layer failures (refused, timeout, lost) carry
    no SQLSTATE and are treated as availability failures.
    """
    if not isinstance(exc, psycopg2.Error):
        return False
    pgcode = getattr(exc, "pgcode", None)
    if pgcode:
        return pgcode.startswith("08") or pgcode in AVAILABILITY_SQLSTATES
    return isinstance(exc, (psycopg2.OperationalError, psycopg2.InterfaceError))


def _database_targets():
    """Return the primary database followed by the optional demo snapshot.

    The demo fallback target is added only when DEMO_DB_HOST is explicitly
    configured (Demo Failover mode); the default stack needs only the primary.
    """
    connect_timeout = max(1, int(os.getenv("DB_CONNECT_TIMEOUT_SECONDS", "3")))
    primary = {
        "host": os.getenv("DB_HOST", "localhost"),
        "port": int(os.getenv("DB_PORT", "5432")),
        "dbname": os.getenv("DB_NAME", "eco"),
        "user": os.getenv("DB_USER", "reader"),
        "password": os.getenv("DB_PASSWORD"),
        "connect_timeout": connect_timeout,
    }
    targets = [("primary", primary)]

    demo_host = os.getenv("DEMO_DB_HOST")
    if demo_host:
        demo = {
            "host": demo_host,
            "port": int(os.getenv("DEMO_DB_PORT", "5432")),
            "dbname": os.getenv("DEMO_DB_NAME", primary["dbname"]),
            "user": os.getenv("DEMO_DB_USER", primary["user"]),
            "password": os.getenv("DEMO_DB_PASSWORD", primary["password"]),
            "connect_timeout": connect_timeout,
        }
        targets.append(("demo_fallback", demo))

    return targets


def _query_database(connection_config, query: str, params=None):
    """Run one read-only query against a single database target."""
    with closing(psycopg2.connect(**connection_config)) as connection:
        connection.set_session(readonly=True)
        with connection.cursor(cursor_factory=RealDictCursor) as cursor:
            cursor.execute(query, params)
            return [dict(row) for row in cursor.fetchall()]


def fetch_all(query: str, params=None):
    """Read from primary first, then the demo snapshot on genuine unavailability.

    Returns (rows, source_name) so callers can label the response with the
    database that actually served the request. Blocked/schema/permission/query
    errors surface instead of silently serving older snapshot data.

    Falls back to the demo database ONLY on availability failures:
    connection refused/timeout/lost, SQLSTATE class 08 (connection
    exceptions), and server shutdown/unavailability states (57P01, 57P02,
    57P03, 53300).
    """
    last_availability_error = None
    for target_name, connection_config in _database_targets():
        try:
            rows = _query_database(connection_config, query, params)
            return rows, target_name
        except psycopg2.Error as exc:
            if not _is_availability_failure(exc):
                # Schema/permission/authentication/query errors are real
                # defects: surface them instead of silently serving the
                # older demo snapshot while Grafana stays on the primary.
                logger.error(
                    "Non-availability database error from %s (%s); surfacing instead of falling back",
                    target_name,
                    type(exc).__name__,
                )
                raise HTTPException(
                    status_code=500,
                    detail=f"Database query failed on {target_name} ({type(exc).__name__})",
                ) from exc
            last_availability_error = exc
            logger.warning(
                "Read from %s database unavailable (%s); trying the next configured target",
                target_name,
                type(exc).__name__,
            )

    raise HTTPException(
        status_code=503,
        detail="No configured database could serve this request",
    ) from last_availability_error


@app.get("/health")
def health_check():
    """Report primary/fallback readiness; keep the API healthy when demo data is available.

    Schema/permission/query errors are surfaced as HTTP 500 instead of being
    silently reinterpreted as an availability failure that activates the demo
    snapshot.
    """
    targets = _database_targets()
    availability = {}
    for target_name, connection_config in targets:
        try:
            _query_database(connection_config, HEALTH_QUERY)
            availability[target_name] = True
        except psycopg2.Error as exc:
            if not _is_availability_failure(exc):
                logger.error(
                    "Non-availability database error from %s (%s); surfacing instead of reporting the target unavailable",
                    target_name,
                    type(exc).__name__,
                )
                raise HTTPException(
                    status_code=500,
                    detail=f"Database query failed on {target_name} ({type(exc).__name__})",
                ) from exc
            logger.debug("Database health probe failed (%s)", type(exc).__name__)
            availability[target_name] = False

    primary_available = availability.get("primary", False)
    demo_available = availability.get("demo_fallback", False)

    if not primary_available and not demo_available:
        raise HTTPException(
            status_code=503,
            detail="Primary and demo fallback databases are unavailable",
        )

    using_fallback = not primary_available and demo_available
    return {
        "status": "degraded" if using_fallback else "ok",
        "active_database": "demo_fallback" if using_fallback else "primary",
        "primary_available": primary_available,
        "demo_fallback_configured": len(targets) > 1,
        "demo_fallback_available": demo_available,
    }


@app.get("/prices/latest")
def get_latest_prices(response: Response):
    rows, source = fetch_all(
        """
        SELECT *
        FROM serving.v_latest_prices
        ORDER BY product_id, source
        """
    )
    response.headers["X-Data-Source"] = source
    return rows


@app.get("/products/{product_id}/history")
def get_product_history(product_id: str, response: Response):
    rows, source = fetch_all(
        """
        SELECT *
        FROM serving.v_product_history
        WHERE product_id = %s
        ORDER BY price_date, source
        """,
        (product_id,),
    )
    response.headers["X-Data-Source"] = source
    return rows


@app.get("/index")
def get_index(response: Response):
    rows, source = fetch_all(
        """
        SELECT *
        FROM serving.v_basket_index
        ORDER BY index_date
        """
    )
    response.headers["X-Data-Source"] = source
    return rows


@app.get("/pipeline/status")
def get_pipeline_status(response: Response):
    rows, source = fetch_all(
        """
        SELECT *
        FROM serving.v_pipeline_status
        ORDER BY source
        """
    )
    response.headers["X-Data-Source"] = source
    return rows


# --------------------------------------------------------------------------
# Response contracts (Pydantic v2). Types mirror the actual database columns
# of serving.v_source_run_state and serving.v_indicator_series exactly:
# NULL database values map to None and are never replaced with defaults.
# --------------------------------------------------------------------------


class PipelineSourceRun(BaseModel):
    """One configured data source with its latest pipeline run.

    `display_name` comes from the authoritative source metadata below
    (docs/sources.md + the actual DAG definitions), not from the database.
    Frequency semantics are explicit: `data_frequency` describes the
    underlying data, `ingestion_frequency` is the configured ingestion
    schedule (None when no schedule is actively advertised), and
    `collection_mode` is `scheduled` or `manual`. All three metadata fields
    are nullable: a source that exists in dwh.dim_source but has no entry in
    SOURCE_METADATA must not fail response validation - unknown metadata is
    consistently represented as null, never fabricated. A source that has
    never run carries `run_state = 'never_run'` with every run attribute
    null.
    """

    source: str
    display_name: str
    data_frequency: str | None = None
    ingestion_frequency: str | None = None
    collection_mode: str | None = None
    run_state: str
    dag_id: str | None = None
    run_date: date | None = None
    status: str | None = None
    started_at: datetime | None = None
    finished_at: datetime | None = None
    records_count: int | None = None
    error_message: str | None = None


class IndicatorObservation(BaseModel):
    """One observation of an economic indicator series.

    `period_month` follows the dwh.fact_indicator convention: 1-12 for
    monthly series (CBE CPI), 0 for annual series (World Bank). `period_date`
    is the first day of the period (already computed by the serving view,
    deliberately without joining dwh.dim_date, whose coverage starts in
    2020 while CBE data reaches back to 2005). `value` stays None when the
    source has no observation - missing values are never fabricated.

    Serialization note: `value` is a Decimal and is serialized as a JSON
    STRING (Pydantic v2 standard for Decimal) to preserve the exact
    NUMERIC(18,6) warehouse precision - e.g. "61.3" instead of 61.3. The
    frontend converts with Number(value).
    """

    period_year: int
    period_month: int
    period_date: date
    value: Decimal | None = None


class IndicatorSeries(BaseModel):
    """One economic indicator series with its observations in chronological
    order.

    `data_frequency` is the frequency of the underlying economic data
    (monthly for the CBE series, annual for the World Bank series) - it is
    NOT the ingestion schedule. `collection_mode` states how the data is
    collected (CBE: manual file; World Bank: scheduled API).
    """

    source: str
    indicator_code: str
    indicator_name: str | None = None
    unit: str | None = None
    data_frequency: str
    collection_mode: str | None = None
    country: str
    observations: list[IndicatorObservation]


# Source metadata, derived from the authoritative project docs
# (docs/sources.md) and the actual DAG definitions (dags/*.py). Frequency
# semantics are explicit:
#   data_frequency      = frequency of the underlying DATA
#   ingestion_frequency = configured ingestion schedule; None when no
#                         schedule is actively advertised
#   collection_mode     = "scheduled" or "manual"
#   fx_gold       -> fx_gold_daily,         "0 6 * * *"  daily, scheduled;
#                    data is daily
#   world_bank    -> world_bank_weekly,     "0 6 * * 0"  weekly, scheduled;
#                    the DATA itself is annual
#   static_site   -> metro_daily,           "0 6 * * *"  daily, scheduled;
#                    data is daily
#   official_file -> official_file_monthly, "0 6 1 * *"  monthly DAG, but
#                    the DAG is PAUSED and collection is manual-only by
#                    default (docs/sources.md, task 7.9): no ingestion
#                    frequency is advertised, collection_mode = manual
SOURCE_METADATA = {
    "fx_gold": {
        "display_name": "FX & Gold Rates (fawazahmed0 Currency API)",
        "data_frequency": "daily",
        "ingestion_frequency": "daily",
        "collection_mode": "scheduled",
    },
    "world_bank": {
        "display_name": "World Bank Annual Inflation",
        "data_frequency": "annual",
        "ingestion_frequency": "weekly",
        "collection_mode": "scheduled",
    },
    "static_site": {
        "display_name": "Metro Markets - Fixed Basket Prices",
        "data_frequency": "daily",
        "ingestion_frequency": "daily",
        "collection_mode": "scheduled",
    },
    "official_file": {
        "display_name": "CBE Monthly Consumer Price Index (manual file)",
        "data_frequency": "monthly",
        "ingestion_frequency": None,
        "collection_mode": "manual",
    },
}


@app.get("/pipeline/sources", response_model=list[PipelineSourceRun])
def get_pipeline_sources(response: Response):
    """All configured data sources with their latest pipeline run.

    Backed by serving.v_source_run_state: every source in dwh.dim_source is
    always returned - a source with no run yet carries run_state =
    'never_run' instead of silently disappearing from monitoring.
    """
    rows, source = fetch_all(
        """
        SELECT source, dag_id, run_date, status, run_state,
               started_at, finished_at, records_count, error_message
        FROM serving.v_source_run_state
        ORDER BY source
        """
    )
    response.headers["X-Data-Source"] = source
    return [
        {
            **row,
            **SOURCE_METADATA.get(
                row["source"],
                {
                    "display_name": row["source"],
                    "data_frequency": None,
                    "ingestion_frequency": None,
                    "collection_mode": None,
                },
            ),
        }
        for row in rows
    ]


@app.get("/indicators", response_model=list[IndicatorSeries])
def get_indicators(response: Response):
    """The available economic indicator series, grouped per indicator.

    Series identity is (source, indicator_code, country) - two countries
    under the same indicator are separate series. Each series carries its
    observations in chronological order. Monthly CBE series
    (CPI_URBAN_INDEX, CPI_URBAN_YOY) and the annual World Bank series
    (FP.CPI.TOTL.ZG) stay in separate series objects.

    For the monthly CBE series, a bounded monthly time spine covers the
    observed range: months the CBE source never published (the documented
    2007-09..2008-06 and 2009-09..2010-06 gaps) are returned as NULL
    observations instead of silently disappearing. No values are fabricated
    and no periods outside the observed range are generated.
    """
    rows, source = fetch_all(
        """
        SELECT source, indicator_code, indicator_name, unit, frequency,
               country, period_year, period_month, period_date, value
        FROM serving.v_indicator_series
        ORDER BY indicator_code, source, country, period_year, period_month
        """
    )
    response.headers["X-Data-Source"] = source

    series: dict[tuple[str, str, str], dict] = {}
    for row in rows:
        key = (row["source"], row["indicator_code"], row["country"])
        if key not in series:
            series[key] = {
                "source": row["source"],
                "indicator_code": row["indicator_code"],
                "indicator_name": row["indicator_name"],
                "unit": row["unit"],
                "data_frequency": row["frequency"],
                "collection_mode": SOURCE_METADATA.get(row["source"], {}).get(
                    "collection_mode"
                ),
                "country": row["country"],
                "observations": [],
            }
        series[key]["observations"].append(
            {
                "period_year": row["period_year"],
                "period_month": row["period_month"],
                "period_date": row["period_date"],
                "value": row["value"],
            }
        )
    return [_with_cbe_monthly_spine(s) for s in series.values()]


def _with_cbe_monthly_spine(series: dict) -> dict:
    """Fill the observed range of a monthly CBE series with a month spine.

    The CBE source documentation (docs/sources.md) records months that are
    absent from the fact table rather than stored as NULL (2007-09..2008-06
    and 2009-09..2010-06). This helper returns those months as NULL
    observations so the missing periods stay visible in the API - without
    fabricating a single numeric value and without extending the series
    beyond its observed first/last month.

    Only the CBE monthly series (source = official_file) are spined; annual
    World Bank series and every other series pass through unchanged.
    """
    if series["source"] != "official_file" or series["data_frequency"] != "monthly":
        return series

    observed = {
        (o["period_year"], o["period_month"]): o
        for o in series["observations"]
    }
    if not observed:
        return series

    start_year, start_month = min(observed)
    end_year, end_month = max(observed)

    filled: list[dict] = []
    year, month = start_year, start_month
    while (year, month) <= (end_year, end_month):
        observation = observed.get((year, month))
        if observation is None:
            # Documented source gap: keep the period visible with a NULL
            # value. The period_date uses the same make_date rule as the
            # serving view. The numeric value is never invented.
            observation = {
                "period_year": year,
                "period_month": month,
                "period_date": date(year, month, 1),
                "value": None,
            }
        filled.append(observation)
        month += 1
        if month > 12:
            year, month = year + 1, 1

    series["observations"] = filled
    return series
