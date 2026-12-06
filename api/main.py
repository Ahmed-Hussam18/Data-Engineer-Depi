import json
import logging
import os
import re
from contextlib import closing
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

import psycopg2
from fastapi import FastAPI, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from groq import (
    APIConnectionError,
    APITimeoutError,
    GroqError,
    RateLimitError,
)
from psycopg2.extras import RealDictCursor
from pydantic import BaseModel, ValidationError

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
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["X-Data-Source", "Content-Type"],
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
#   official_file -> monthly processing when the DAG is enabled; workbook collection is manual.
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
        "ingestion_frequency": "monthly",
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

# --------------------------------------------------------------------------
# FX & gold history (GET /fx-gold/history)
# --------------------------------------------------------------------------


class FxGoldPoint(BaseModel):
    """One daily FX/gold observation, mirroring serving.v_fx_gold_daily and
    the frontend FxGoldPoint contract (frontend/src/domain/models.ts).

    `rate` and `pct_change` are floats so they serialize as JSON numbers
    (the frontend contract is `rate: number`) - never as strings. `pct_change`
    is null on the first day of each series, exactly as the serving view
    computes it with LAG. `karat` is null for currencies and 24/21/18 for
    gold.
    """

    source: str
    code: str
    kind: Literal["currency", "gold"]
    karat: int | None = None
    rate_date: date
    rate: float
    pct_change: float | None = None


VALID_GOLD_KARATS = (18, 21, 24)


ISO_DATE_RE = re.compile(r"\d{4}-\d{2}-\d{2}")


def _parse_fx_history_date(value: str, label: str) -> date:
    """Parse a YYYY-MM-DD date filter, raising HTTP 400 on invalid input.

    The format is checked FIRST: Python's date.fromisoformat() also accepts
    other ISO variants (compact '20261201', week dates '2026-W49-2'), but the
    documented API contract is the exact YYYY-MM-DD form. Calendar validity
    (e.g. 2026-02-30) is then enforced by fromisoformat itself.
    """
    if ISO_DATE_RE.fullmatch(value) is None:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid {label}: '{value}' is not a YYYY-MM-DD date",
        )
    try:
        return date.fromisoformat(value)
    except ValueError as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid {label}: '{value}' is not an ISO date (YYYY-MM-DD)",
        ) from exc


def _fx_history_filters(
    code: str | None,
    kind: str | None,
    karat: str | None,
    from_date: str | None,
    to_date: str | None,
) -> tuple[list[str], list]:
    """Validate the /fx-gold/history filters and build a parameterized WHERE.

    Returns (conditions, params) for the serving.v_fx_gold_daily query. All
    user-supplied values are bound through %s placeholders - never
    interpolated into the SQL text.

    Raises HTTP 400 for: malformed dates, an inverted date range, an unknown
    kind, karat values outside the minted set, karat combined with a
    non-gold kind, karat without an explicit gold kind, and codes that are
    not 3-letter uppercase currency symbols.
    """
    conditions: list[str] = []
    params: list = []

    if code is not None:
        if re.fullmatch(r"[A-Z]{3}", code) is None:
            raise HTTPException(
                status_code=400,
                detail=(
                    "Invalid code filter: expected a 3-letter uppercase "
                    f"currency code (e.g. USD, XAU), got '{code}'"
                ),
            )
        conditions.append("code = %s")
        params.append(code)

    if kind is not None:
        if kind not in ("currency", "gold"):
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Invalid kind filter: '{kind}' - expected 'currency' "
                    "or 'gold'"
                ),
            )
        conditions.append("kind = %s")
        params.append(kind)

    parsed_karat: int | None = None
    if karat is not None:
        try:
            parsed_karat = int(karat)
        except ValueError as exc:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid karat filter: '{karat}' is not an integer",
            ) from exc
        if parsed_karat not in VALID_GOLD_KARATS:
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Invalid karat filter: {parsed_karat} - the source mints "
                    "only 18, 21 and 24 karat gold"
                ),
            )
        if kind is None:
            raise HTTPException(
                status_code=400,
                detail=(
                    "The karat filter requires kind=gold: karat only applies "
                    "to gold series"
                ),
            )
        if kind != "gold":
            raise HTTPException(
                status_code=400,
                detail=(
                    f"Incompatible filter combination: karat applies to gold "
                    f"series only, but kind='{kind}' was requested"
                ),
            )
        conditions.append("karat = %s")
        params.append(parsed_karat)

    parsed_from: date | None = None
    if from_date is not None:
        parsed_from = _parse_fx_history_date(from_date, "from_date")
        conditions.append("rate_date >= %s")
        params.append(parsed_from)

    parsed_to: date | None = None
    if to_date is not None:
        parsed_to = _parse_fx_history_date(to_date, "to_date")
        conditions.append("rate_date <= %s")
        params.append(parsed_to)

    if parsed_from is not None and parsed_to is not None and parsed_from > parsed_to:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Invalid date range: from_date ({parsed_from}) is after "
                f"to_date ({parsed_to})"
            ),
        )

    return conditions, params


@app.get("/fx-gold/history", response_model=list[FxGoldPoint])
def get_fx_gold_history(
    response: Response,
    code: str | None = None,
    kind: str | None = None,
    karat: str | None = None,
    from_date: str | None = None,
    to_date: str | None = None,
):
    """Historical daily FX & gold rates (EGP), with optional filters.

    Backed by serving.v_fx_gold_daily: one row per currency/karat per day
    (USD, EUR, GBP, SAR and gold 24/21/18 karat), each with its day-over-day
    percentage change. Ordered chronologically, then deterministically by
    code and karat. All filters are optional and combinable; every user-
    supplied value is bound through SQL placeholders - never interpolated.
    """
    conditions, params = _fx_history_filters(code, kind, karat, from_date, to_date)

    query = """
        SELECT source, code, kind, karat, rate_date, rate, pct_change
        FROM serving.v_fx_gold_daily
    """
    if conditions:
        query += " WHERE " + " AND ".join(conditions)
    query += """
        ORDER BY rate_date ASC, code ASC, karat ASC NULLS FIRST, kind ASC
    """

    rows, source = fetch_all(query, tuple(params) if params else None)
    response.headers["X-Data-Source"] = source
    return rows

# --------------------------------------------------------------------------
# AI Assistant — POST /assistant/chat (Groq tool-calling, serving-views only)
# --------------------------------------------------------------------------

GROQ_MODEL_ENV = "GROQ_MODEL"
GROQ_MODEL_DEFAULT = "openai/gpt-oss-120b"
GROQ_TIMEOUT_SECONDS = float(os.getenv("GROQ_TIMEOUT_SECONDS", "30"))
ASSISTANT_MAX_MESSAGES = 12
ASSISTANT_MAX_MESSAGE_CHARS = 2000
ASSISTANT_MAX_TOTAL_CHARS = 8000
ASSISTANT_MAX_TOOL_CALLS = 3
ASSISTANT_MAX_ROWS = 90
ASSISTANT_TOOL_ROW_LIMIT = 30

ASSISTANT_SYSTEM_PROMPT = (
    "You are the AI assistant of the Egypt Economic Intelligence Platform. "
    "You answer questions about Egyptian staple food prices, the food basket "
    "index, USD/EGP, gold rates and inflation (CBE CPI and World Bank). "
    "Rules:\n"
    "1. Answer ONLY from the tool results (real platform data). Never invent "
    "or estimate numbers.\n"
    "2. Reply in the same language the user used (Arabic or English).\n"
    "3. Be concise and clear; explain what the numbers mean; keep facts and "
    "your interpretation clearly separate.\n"
    "4. Name the serving view(s) that provided the data.\n"
    "5. If data is missing, null or incomplete, say so explicitly - never "
    "fabricate values.\n"
    "6. Never claim correlation proves causation; short windows are "
    "indicative only.\n"
    "7. Politely refuse anything outside these Egyptian economic topics."
)

# Fixed, parameterized SQL only - the model can never write SQL. Every query
# reads the `serving` schema through the existing read-only fetch_all() path
# (primary-first with availability-only demo fallback).
ASSISTANT_TOOL_VIEWS = {
    "latest_prices": "serving.v_latest_prices",
    "product_price_history": "serving.v_product_history",
    "basket_index_history": "serving.v_basket_index",
    "fx_gold_history": "serving.v_fx_gold_daily",
    "indicator_series": "serving.v_indicator_series",
    "fx_gold_vs_basket_summary": "serving.v_fx_gold_vs_index",
}

ASSISTANT_TOOL_SCHEMAS = [
    {
        "type": "function",
        "function": {
            "name": "latest_prices",
            "description": (
                "Latest price for every product in the 15-product food "
                "basket (EGP, package price and per-unit price)."
            ),
            "parameters": {"type": "object", "properties": {}, "required": []},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "product_price_history",
            "description": (
                "Daily price history (EGP, newest first) for one basket "
                "product id, e.g. 4613 or 25799. Get valid ids from "
                "latest_prices first."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "product_id": {
                        "type": "string",
                        "description": "Basket product id (digits/letters)",
                    }
                },
                "required": ["product_id"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "basket_index_history",
            "description": (
                "Food basket price index history (base = 100 on the first "
                "day all 15 products had a price). Newest first."
            ),
            "parameters": {"type": "object", "properties": {}, "required": []},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "fx_gold_history",
            "description": (
                "Daily EGP rate history (newest first) for one currency "
                "(USD, EUR, GBP, SAR) or one gold karat (XAU, karat "
                "18/21/24)."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "code": {
                        "type": "string",
                        "description": "USD, EUR, GBP, SAR or XAU",
                    },
                    "kind": {"type": "string", "enum": ["currency", "gold"]},
                    "karat": {
                        "type": "integer",
                        "description": "Required when kind=gold: 18, 21 or 24",
                    },
                },
                "required": ["code", "kind"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "indicator_series",
            "description": (
                "Economic indicator observations: CPI_URBAN_INDEX (monthly "
                "index), CPI_URBAN_YOY (monthly year-over-year %) or "
                "FP.CPI.TOTL.ZG (World Bank annual %)."
            ),
            "parameters": {
                "type": "object",
                "properties": {
                    "indicator_code": {
                        "type": "string",
                        "enum": [
                            "CPI_URBAN_INDEX",
                            "CPI_URBAN_YOY",
                            "FP.CPI.TOTL.ZG",
                        ],
                    }
                },
                "required": ["indicator_code"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "fx_gold_vs_basket_summary",
            "description": (
                "Basket index next to USD/EGP and 21k gold (EGP/gram) for "
                "the same dates, newest first."
            ),
            "parameters": {"type": "object", "properties": {}, "required": []},
        },
    },
]


class AssistantNotConfiguredError(Exception):
    """GROQ_API_KEY is missing - chat cannot work, the rest of the API can."""


def _groq_api_key() -> str:
    return os.getenv("GROQ_API_KEY", "").strip()


def _groq_model() -> str:
    model = os.getenv(GROQ_MODEL_ENV, "").strip()
    return model or GROQ_MODEL_DEFAULT


def _groq_chat_completion(payload: dict):
    """Run one Groq chat completion. Isolated so tests can patch it.

    Returns the assistant MESSAGE (content + optional tool_calls) — the same
    shape the endpoint consumes.
    """
    from groq import Groq

    # Disable SDK retries so the three-call tool loop has a predictable time bound.
    client = Groq(
        api_key=_groq_api_key(), timeout=GROQ_TIMEOUT_SECONDS, max_retries=0
    )
    completion = client.chat.completions.create(**payload)
    return completion.choices[0].message


def _tool_latest_prices(_args: dict):
    return (
        "SELECT product_id, product_name, category, unit, price, unit_price, "
        "price_date FROM serving.v_latest_prices ORDER BY price LIMIT 40"
    ), ()


def _tool_product_price_history(args: dict):
    product_id = str(args.get("product_id", ""))
    if re.fullmatch(r"[A-Za-z0-9_-]{1,40}", product_id) is None:
        raise ValueError("invalid product_id")
    return (
        "SELECT product_id, product_name, category, source, price_date, "
        "price, unit_price, pct_change "
        "FROM serving.v_product_history WHERE product_id = %s "
        "ORDER BY price_date DESC LIMIT " + str(ASSISTANT_MAX_ROWS),
        (product_id,),
    )


def _tool_basket_index_history(_args: dict):
    return (
        "SELECT index_date, index_value, products_count, products_missing "
        "FROM serving.v_basket_index ORDER BY index_date DESC LIMIT 120"
    ), ()


def _tool_fx_gold_history(args: dict):
    code = str(args.get("code", "")).upper()
    kind = str(args.get("kind", ""))
    if code not in ("USD", "EUR", "GBP", "SAR", "XAU"):
        raise ValueError("unknown code")
    if kind not in ("currency", "gold"):
        raise ValueError("unknown kind")
    query = (
        "SELECT rate_date, code, kind, karat, rate, pct_change "
        "FROM serving.v_fx_gold_daily WHERE code = %s AND kind = %s"
    )
    params: list = [code, kind]
    if kind == "gold":
        karat = int(args.get("karat", 24))
        if karat not in (18, 21, 24):
            raise ValueError("karat must be 18, 21 or 24")
        query += " AND karat = %s"
        params.append(karat)
    query += " ORDER BY rate_date DESC LIMIT " + str(ASSISTANT_MAX_ROWS)
    return query, tuple(params)


def _tool_indicator_series(args: dict):
    code = str(args.get("indicator_code", ""))
    if code not in ("CPI_URBAN_INDEX", "CPI_URBAN_YOY", "FP.CPI.TOTL.ZG"):
        raise ValueError("unknown indicator_code")
    return (
        (
            "SELECT source, indicator_code, indicator_name, unit, country, "
            "period_date, value FROM serving.v_indicator_series "
            "WHERE indicator_code = %s "
            "ORDER BY period_date DESC LIMIT 120"
        ),
        (code,),
    )


def _tool_fx_gold_vs_basket_summary(_args: dict):
    return (
        "SELECT index_date, index_value, usd_egp, gold21_egp_per_gram "
        "FROM serving.v_fx_gold_vs_index ORDER BY index_date DESC LIMIT 60"
    ), ()


ASSISTANT_TOOL_BUILDERS = {
    "latest_prices": _tool_latest_prices,
    "product_price_history": _tool_product_price_history,
    "basket_index_history": _tool_basket_index_history,
    "fx_gold_history": _tool_fx_gold_history,
    "indicator_series": _tool_indicator_series,
    "fx_gold_vs_basket_summary": _tool_fx_gold_vs_basket_summary,
}


def _execute_assistant_tool(name: str, arguments: dict):
    """Run one allowlisted read-only tool through fetch_all()."""
    builder = ASSISTANT_TOOL_BUILDERS.get(name)
    if builder is None:
        raise KeyError(f"unknown assistant tool '{name}'")
    query, params = builder(arguments)
    rows, source = fetch_all(query, params)
    return rows, source


def _compact_rows(rows: list, limit: int = ASSISTANT_TOOL_ROW_LIMIT) -> list:
    """JSON-safe rows for the model: ISO dates, floats, bounded size."""
    compact = []
    for row in rows[:limit]:
        item = {}
        for key, value in dict(row).items():
            if isinstance(value, (date, datetime)):
                item[key] = value.isoformat()
            elif isinstance(value, Decimal):
                item[key] = float(value)
            else:
                item[key] = value
        compact.append(item)
    return compact


class ChatMessageIn(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class ChatRequest(BaseModel):
    messages: list[ChatMessageIn]


class AssistantChartPoint(BaseModel):
    date: str
    value: float | None = None


class AssistantChartSeries(BaseModel):
    label: str
    points: list[AssistantChartPoint]


class AssistantChart(BaseModel):
    type: Literal["line", "bar"]
    title: str
    series: list[AssistantChartSeries]


class ChatResponse(BaseModel):
    answer: str
    chart: AssistantChart | None = None
    sources: list[str] = []
    data_source: str = "unknown"


def _validate_chat_payload(payload: ChatRequest) -> list[dict]:
    """Extra content rules beyond the Pydantic field types."""
    messages = [m.model_dump() for m in payload.messages]
    if not 1 <= len(messages) <= ASSISTANT_MAX_MESSAGES:
        raise HTTPException(
            status_code=422,
            detail=(
                "messages must contain between 1 and "
                f"{ASSISTANT_MAX_MESSAGES} entries"
            ),
        )
    for message in messages:
        content = message["content"].strip()
        if not content:
            raise HTTPException(
                status_code=422, detail="messages must not contain empty text"
            )
        if len(content) > ASSISTANT_MAX_MESSAGE_CHARS:
            raise HTTPException(
                status_code=422,
                detail=(
                    "each message is limited to "
                    f"{ASSISTANT_MAX_MESSAGE_CHARS} characters"
                ),
            )
    if sum(len(m["content"]) for m in messages) > ASSISTANT_MAX_TOTAL_CHARS:
        raise HTTPException(
            status_code=422,
            detail=(
                "total conversation is limited to "
                f"{ASSISTANT_MAX_TOTAL_CHARS} characters"
            ),
        )
    if messages[-1]["role"] != "user":
        raise HTTPException(
            status_code=422,
            detail="the last message must come from the user",
        )
    return messages


def _assistant_chart_from_tools(tool_results: list) -> AssistantChart | None:
    """Build a chart ONLY from actual tool rows; invalid shapes -> None."""
    time_series_tools = {
        "product_price_history",
        "basket_index_history",
        "fx_gold_history",
        "indicator_series",
        "fx_gold_vs_basket_summary",
    }
    used = [(n, r) for (n, r) in tool_results if n in time_series_tools]
    if len(used) != 1:
        return None
    name, rows = used[0]
    # Keep the most recent 60 actual observations before reversing to chart order.
    rows = list(reversed(rows[:60]))  # stored newest-first; charts go oldest-first

    def _points(date_key: str, value_key: str) -> list[AssistantChartPoint]:
        return [
            AssistantChartPoint(
                date=row[date_key].isoformat()
                if isinstance(row[date_key], (date, datetime))
                else str(row[date_key]),
                value=float(row[value_key]) if row[value_key] is not None else None,
            )
            for row in rows
        ]

    chart: AssistantChart | None = None
    if name == "fx_gold_vs_basket_summary":
        chart = AssistantChart(
            type="line",
            title="Basket index vs USD/EGP vs Gold 21k (EGP)",
            series=[
                AssistantChartSeries(
                    label="Basket index", points=_points("index_date", "index_value")
                ),
                AssistantChartSeries(
                    label="USD / EGP", points=_points("index_date", "usd_egp")
                ),
                AssistantChartSeries(
                    label="Gold 21k (EGP/g)",
                    points=_points("index_date", "gold21_egp_per_gram"),
                ),
            ],
        )
    elif name == "basket_index_history":
        chart = AssistantChart(
            type="line",
            title="Food basket index (base = 100)",
            series=[
                AssistantChartSeries(
                    label="Basket index", points=_points("index_date", "index_value")
                )
            ],
        )
    elif name == "product_price_history":
        first = dict(rows[0]) if rows else {}
        product = str(
            first.get("product_name") or first.get("product_id") or "Basket product"
        )
        chart = AssistantChart(
            type="line",
            title=f"{product} - price history (EGP)",
            series=[
                AssistantChartSeries(
                    label=f"{product} (EGP)", points=_points("price_date", "price")
                )
            ],
        )
    elif name == "fx_gold_history":
        first = dict(rows[0]) if rows else {}
        code = str(first.get("code", ""))
        if first.get("kind") == "gold":
            label = f"Gold {first.get('karat')}k (EGP/g)"
        else:
            label = f"{code} / EGP"
        chart = AssistantChart(
            type="line",
            title=f"{label} - daily rate",
            series=[AssistantChartSeries(label=label, points=_points("rate_date", "rate"))],
        )
    elif name == "indicator_series":
        first = dict(rows[0]) if rows else {}
        indicator = str(
            first.get("indicator_name") or first.get("indicator_code") or "Economic indicator"
        )
        context = [
            str(value)
            for value in (first.get("country"), first.get("unit"))
            if value
        ]
        label = "{} ({})".format(indicator, ", ".join(context)) if context else indicator
        chart = AssistantChart(
            type="line",
            title=f"{label} series",
            series=[
                AssistantChartSeries(
                    label=label, points=_points("period_date", "value")
                )
            ],
        )

    if chart is None:
        return None
    # chart validation: sane sizes; single-series charts are valid
    try:
        if not (1 <= len(chart.series) <= 3):
            return None
        for series in chart.series:
            if not (2 <= len(series.points) <= 60):
                return None
            for point in series.points:
                date.fromisoformat(point.date)
                if point.value is not None and not (
                    -1e12 <= point.value <= 1e12
                ):
                    return None
        return chart
    except (ValueError, TypeError):
        return None


@app.post("/assistant/chat", response_model=ChatResponse)
def post_assistant_chat(request: ChatRequest, response: Response):
    """Real AI assistant grounded in the platform's own serving views.

    The model may call a small allowlisted set of read-only tools (fixed
    parameterized SQL over `serving` views through the existing
    primary/demo-fallback fetch_all() path). The model can never write SQL,
    and user text is never interpolated into queries. Groq failures surface
    as safe HTTP errors - never as fabricated answers.
    """
    if not _groq_api_key():
        raise HTTPException(
            status_code=503,
            detail=(
                "AI assistant is not configured: the GROQ_API_KEY environment "
                "variable is missing. Set it in .env and restart the API."
            ),
        )
    messages = _validate_chat_payload(request)

    payload = {
        "model": _groq_model(),
        "messages": [
            {"role": "system", "content": ASSISTANT_SYSTEM_PROMPT}
        ]
        + [
            {"role": message["role"], "content": message["content"]}
            for message in messages
        ],
        "tools": ASSISTANT_TOOL_SCHEMAS,
        "tool_choice": "auto",
        "temperature": 0.2,
        "max_tokens": 1024,
    }

    tool_results: list = []
    sources: list[str] = []
    data_source = "unknown"
    answer = ""
    try:
        for _ in range(ASSISTANT_MAX_TOOL_CALLS):
            message = _groq_chat_completion(payload)
            tool_calls = getattr(message, "tool_calls", None)
            if not tool_calls:
                answer = message.content or ""
                break
            payload["messages"].append(
                {
                    "role": "assistant",
                    "content": message.content or "",
                    "tool_calls": [
                        {
                            "id": call.id,
                            "type": "function",
                            "function": {
                                "name": call.function.name,
                                "arguments": call.function.arguments,
                            },
                        }
                        for call in tool_calls
                    ],
                }
            )
            for call in tool_calls:
                name = call.function.name
                try:
                    arguments = json.loads(call.function.arguments or "{}")
                    if not isinstance(arguments, dict):
                        raise TypeError("tool arguments must be an object")
                    rows, source = _execute_assistant_tool(name, arguments)
                except (KeyError, ValueError, TypeError) as tool_error:
                    tool_results.append((name, []))
                    payload["messages"].append(
                        {
                            "role": "tool",
                            "tool_call_id": call.id,
                            "content": json.dumps(
                                {"error": f"tool {name} rejected: {tool_error}"}
                            ),
                        }
                    )
                    continue
                tool_results.append((name, rows))
                sources.append(ASSISTANT_TOOL_VIEWS[name])
                data_source = source
                payload["messages"].append(
                    {
                        "role": "tool",
                        "tool_call_id": call.id,
                        "content": json.dumps(_compact_rows(rows)),
                    }
                )
        if not answer and payload["messages"][-1]["role"] == "tool":
            # The last permitted tool step still needs one model response to
            # turn its results into an answer, without allowing another tool.
            payload["tool_choice"] = "none"
            message = _groq_chat_completion(payload)
            if not getattr(message, "tool_calls", None):
                answer = message.content or ""
        if not answer:
            answer = (
                "I could not complete the analysis within the allowed tool "
                "steps. Please rephrase the question."
            )
    except RateLimitError:
        raise HTTPException(
            status_code=429,
            detail=(
                "AI provider rate limit reached (Groq free tier). "
                "Please try again in a short while."
            ),
        ) from None
    except (APITimeoutError, APIConnectionError):
        raise HTTPException(
            status_code=503,
            detail=(
                "AI provider is unreachable or timed out. "
                "Please try again shortly."
            ),
        ) from None
    except GroqError as provider_error:
        logger.error("Groq request failed: %s", provider_error)
        raise HTTPException(
            status_code=502, detail="AI provider request failed."
        ) from None

    chart = None
    try:
        chart = _assistant_chart_from_tools(tool_results)
    except (ValidationError, ValueError, TypeError):
        chart = None

    response.headers["X-Data-Source"] = data_source
    return ChatResponse(
        answer=answer,
        chart=chart,
        sources=sorted(set(sources)),
        data_source=data_source,
    )
