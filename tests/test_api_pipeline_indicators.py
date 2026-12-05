"""Tests for the CORS configuration and the new pipeline/indicator endpoints.

Two layers are covered:
- Endpoint functions called directly with a patched psycopg2.connect, so the
  REAL fetch_all() failover behavior is exercised (same convention as
  tests/test_demo_failover.py).
- HTTP-layer tests via fastapi.testclient.TestClient for CORS semantics and
  JSON serialization contracts (Pydantic response models).

Everything is offline: no database, no network, no Docker.
"""
from datetime import UTC, date, datetime
from decimal import Decimal

import psycopg2
import psycopg2.errors
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from api import main

# ------------------------------------------------------------------ fakes


class FakeCursor:
    def __init__(self, rows):
        self.rows = rows

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False

    def execute(self, query, params=None):
        self.query = query

    def fetchall(self):
        return self.rows


class FakeConnection:
    def __init__(self, rows):
        self.rows = rows
        self.readonly = False

    def set_session(self, readonly=False):
        self.readonly = readonly

    def cursor(self, cursor_factory=None):
        return FakeCursor(self.rows)

    def close(self):
        pass


class FakeResponse:
    """Minimal stand-in for fastapi.Response for direct endpoint calls."""

    def __init__(self):
        self.headers = {}


def configure_databases(monkeypatch):
    monkeypatch.setenv("DB_HOST", "primary-db")
    monkeypatch.setenv("DB_PORT", "5432")
    monkeypatch.setenv("DB_NAME", "eco")
    monkeypatch.setenv("DB_USER", "reader")
    monkeypatch.setenv("DB_PASSWORD", "primary-password")
    monkeypatch.setenv("DEMO_DB_HOST", "demo-postgres")
    monkeypatch.setenv("DEMO_DB_PORT", "5432")
    monkeypatch.setenv("DEMO_DB_NAME", "eco")
    monkeypatch.setenv("DEMO_DB_USER", "reader")
    monkeypatch.setenv("DEMO_DB_PASSWORD", "demo-password")


class RecordingConnect:
    """Fake psycopg2.connect: records hosts, raises per-host errors, and
    returns a configurable result row list."""

    def __init__(self, host_errors, rows):
        self.host_errors = host_errors
        self.rows = rows
        self.hosts = []

    def __call__(self, **config):
        self.hosts.append(config["host"])
        exc = self.host_errors.get(config["host"])
        if exc is not None:
            raise exc
        return FakeConnection(self.rows)


def monkeypatch_connect(monkeypatch, host_errors, rows):
    recorder = RecordingConnect(host_errors, rows)
    monkeypatch.setattr(main.psycopg2, "connect", recorder)
    return recorder


def connection_refused():
    return psycopg2.OperationalError("connection refused")


def undefined_table_error():
    class _PgError(psycopg2.errors.UndefinedTable):
        pgcode = "42P01"

    return _PgError('relation "serving.v_indicator_series" does not exist')


# ------------------------------------------------------- endpoint fixtures


def source_row(source="fx_gold", dag_id="fx_gold_daily", run_state="success",
               run_date=date(2026, 12, 5), status="success",
               started_at=datetime(2026, 12, 5, 4, 0, tzinfo=UTC),
               finished_at=datetime(2026, 12, 5, 4, 0, 10, tzinfo=UTC),
               records_count=7, error_message=None):
    """A row exactly as serving.v_source_run_state returns it."""
    return {"source": source, "dag_id": dag_id, "run_date": run_date,
            "status": status, "run_state": run_state,
            "started_at": started_at, "finished_at": finished_at,
            "records_count": records_count, "error_message": error_message}


def never_run_row(source="static_site"):
    return source_row(source=source, dag_id=None, run_state="never_run",
                      run_date=None, status=None, started_at=None,
                      finished_at=None, records_count=None)


def indicator_row(source="official_file", code="CPI_URBAN_INDEX",
                  name="Consumer price index, urban Egypt (2018/19 = 100)",
                  unit="index", frequency="monthly", year=2026, month=4,
                  value=Decimal("287.0"), country="EGY"):
    """A row exactly as serving.v_indicator_series returns it."""
    period_date = date(year, month, 1) if 1 <= month <= 12 else date(year, 1, 1)
    return {"source": source, "indicator_code": code, "indicator_name": name,
            "unit": unit, "frequency": frequency, "country": country,
            "period_year": year, "period_month": month,
            "period_date": period_date, "value": value}


CLIENT = TestClient(main.app)


def patch_fetch_all(monkeypatch, rows, source="primary"):
    monkeypatch.setattr(main, "fetch_all",
                        lambda query, params=None: (rows, source))


# ==================================================== GET /pipeline/sources


def test_pipeline_sources_returns_all_sources_with_metadata(monkeypatch):
    configure_databases(monkeypatch)
    rows = [source_row("fx_gold"), source_row("world_bank", dag_id="world_bank_weekly"),
            never_run_row("static_site"), source_row("official_file", dag_id="official_file_monthly")]
    recorder = monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None}, rows)

    response = FakeResponse()
    result = main.get_pipeline_sources(response)

    assert [item["source"] for item in result] == ["fx_gold", "world_bank", "static_site", "official_file"]
    by_source = {item["source"]: item for item in result}
    assert by_source["fx_gold"]["display_name"] == \
        main.SOURCE_METADATA["fx_gold"]["display_name"]
    assert by_source["fx_gold"]["data_frequency"] == "daily"
    assert by_source["fx_gold"]["ingestion_frequency"] == "daily"
    assert by_source["fx_gold"]["collection_mode"] == "scheduled"
    assert by_source["world_bank"]["data_frequency"] == "annual"
    assert by_source["world_bank"]["ingestion_frequency"] == "weekly"
    assert by_source["world_bank"]["collection_mode"] == "scheduled"
    assert by_source["static_site"]["data_frequency"] == "daily"
    assert by_source["official_file"]["data_frequency"] == "monthly"
    # CBE collection is manual-only by default (docs/sources.md, task 7.9):
    # the monthly DAG exists but is paused, so no ingestion frequency is
    # advertised and the mode is manual - never "scheduled".
    assert by_source["official_file"]["ingestion_frequency"] is None
    assert by_source["official_file"]["collection_mode"] == "manual"
    assert by_source["world_bank"]["run_state"] == "success"
    assert response.headers["X-Data-Source"] == "primary"
    assert recorder.hosts == ["primary-db"]


def test_pipeline_sources_official_file_is_manual_collection(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None},
                        [source_row("official_file", dag_id="official_file_monthly")])

    result = main.get_pipeline_sources(FakeResponse())

    item = result[0]
    assert item["data_frequency"] == "monthly"
    assert item["ingestion_frequency"] is None
    assert item["collection_mode"] == "manual"


def test_pipeline_sources_unknown_source_metadata_stays_null(monkeypatch):
    """A source that exists in dwh.dim_source but has no SOURCE_METADATA
    entry must not fail response validation: the identifier stays visible
    and unknown metadata is consistently null - never fabricated."""
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None},
                        [never_run_row("test_unknown_source")])

    result = main.get_pipeline_sources(FakeResponse())

    assert len(result) == 1
    item = result[0]
    assert item["source"] == "test_unknown_source"     # identifier remains
    assert item["run_state"] == "never_run"
    assert item["display_name"] == "test_unknown_source"  # fallback: the id
    assert item["data_frequency"] is None
    assert item["ingestion_frequency"] is None
    assert item["collection_mode"] is None


def test_pipeline_sources_never_run_preserved(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None},
                        [never_run_row("static_site")])

    result = main.get_pipeline_sources(FakeResponse())

    assert len(result) == 1
    item = result[0]
    assert item["run_state"] == "never_run"
    assert item["status"] is None
    assert item["dag_id"] is None
    assert item["records_count"] is None
    assert item["display_name"] == main.SOURCE_METADATA["static_site"]["display_name"]


def test_pipeline_sources_x_data_source_demo_on_fallback(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(
        monkeypatch,
        {"primary-db": connection_refused(), "demo-postgres": None},
        [source_row("fx_gold")],
    )

    response = FakeResponse()
    main.get_pipeline_sources(response)

    assert response.headers["X-Data-Source"] == "demo_fallback"


def test_pipeline_sources_503_when_both_databases_unavailable(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(
        monkeypatch,
        {"primary-db": connection_refused(), "demo-postgres": connection_refused()},
        [],
    )

    with pytest.raises(HTTPException) as error:
        main.get_pipeline_sources(FakeResponse())

    assert error.value.status_code == 503


def test_pipeline_sources_non_availability_error_surfaced(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(
        monkeypatch,
        {"primary-db": undefined_table_error(), "demo-postgres": None},
        [],
    )

    with pytest.raises(HTTPException) as error:
        main.get_pipeline_sources(FakeResponse())

    assert error.value.status_code == 500


# ======================================================== GET /indicators


def indicator_fixture_rows():
    """Rows as the ordered v_indicator_series query returns them.

    Compact on purpose: the monthly-CBE spine behavior has its own dedicated
    tests with fixtures built around the documented missing ranges.
    """
    return [
        indicator_row(code="CPI_URBAN_INDEX", year=2026, month=4,
                      value=Decimal("287.0")),
        indicator_row(code="CPI_URBAN_YOY", year=2026, month=4,
                      name="Urban CPI, year-over-year change (computed)",
                      unit="%", value=Decimal("14.8919")),
        indicator_row(source="world_bank", code="FP.CPI.TOTL.ZG",
                      name="Inflation, consumer prices (annual %)", unit="%",
                      frequency="annual", year=1960, month=0,
                      value=Decimal("0.332829")),
        indicator_row(source="world_bank", code="FP.CPI.TOTL.ZG",
                      name="Inflation, consumer prices (annual %)", unit="%",
                      frequency="annual", year=2026, month=0, value=None),
    ]


def test_indicators_grouped_by_series_chronological(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None},
                        indicator_fixture_rows())

    result = main.get_indicators(FakeResponse())

    assert len(result) == 3  # one series per (source, indicator_code, country)
    codes = [s["indicator_code"] for s in result]
    assert codes == ["CPI_URBAN_INDEX", "CPI_URBAN_YOY", "FP.CPI.TOTL.ZG"]

    cpi = result[0]
    assert cpi["data_frequency"] == "monthly"
    assert cpi["collection_mode"] == "manual"     # CBE: manual-only by default
    assert [o["period_date"] for o in cpi["observations"]] == [date(2026, 4, 1)]
    assert [o["value"] for o in cpi["observations"]] == [Decimal("287.0")]

    wb = result[2]
    assert wb["data_frequency"] == "annual"
    assert wb["collection_mode"] == "scheduled"   # World Bank: scheduled API
    assert [o["period_year"] for o in wb["observations"]] == [1960, 2026]
    assert [o["period_month"] for o in wb["observations"]] == [0, 0]


def test_indicators_country_is_part_of_series_identity(monkeypatch):
    """Same source and indicator code for two countries: two separate
    series - observations are never merged across countries."""
    rows = [
        indicator_row(code="TEST_INDEX", year=2026, month=1, country="EGY"),
        indicator_row(code="TEST_INDEX", year=2026, month=1, country="ARE",
                      name="Test index (ARE)"),
    ]
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None}, rows)

    result = main.get_indicators(FakeResponse())

    assert len(result) == 2
    countries = {s["country"] for s in result}
    assert countries == {"EGY", "ARE"}
    for series in result:
        assert len(series["observations"]) == 1
        assert series["observations"][0]["period_year"] == 2026


@pytest.mark.parametrize(
    "first_observed,last_observed,expected_missing",
    [
        # documented CBE gap 1: 2007-09 .. 2008-06 (docs/sources.md)
        (date(2007, 8, 1), date(2008, 7, 1),
         [(2007, 9), (2007, 10), (2007, 11), (2007, 12),
          (2008, 1), (2008, 2), (2008, 3), (2008, 4), (2008, 5), (2008, 6)]),
        # documented CBE gap 2: 2009-09 .. 2010-06 (docs/sources.md)
        (date(2009, 8, 1), date(2010, 7, 1),
         [(2009, 9), (2009, 10), (2009, 11), (2009, 12),
          (2010, 1), (2010, 2), (2010, 3), (2010, 4), (2010, 5), (2010, 6)]),
    ],
)
def test_indicators_missing_cbe_periods_visible_as_null(
        monkeypatch, first_observed, last_observed, expected_missing):
    """Both documented CBE source gaps (docs/sources.md) are absent from the
    fact table. The monthly spine must return every month of each gap as a
    NULL observation, keep the real boundary observations unchanged, and
    never generate periods outside the observed range."""
    first_ym = (first_observed.year, first_observed.month)
    last_ym = (last_observed.year, last_observed.month)
    rows = [
        indicator_row(code="CPI_URBAN_INDEX", year=first_ym[0],
                      month=first_ym[1], value=Decimal("100.4")),
        indicator_row(code="CPI_URBAN_INDEX", year=last_ym[0],
                      month=last_ym[1], value=Decimal("110.9")),
    ]
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None}, rows)

    result = main.get_indicators(FakeResponse())

    cpi = result[0]
    observations = cpi["observations"]
    # exactly 12 monthly observations across the fixture range
    assert len(observations) == 12
    assert (observations[0]["period_year"], observations[0]["period_month"]) == first_ym
    assert (observations[-1]["period_year"], observations[-1]["period_month"]) == last_ym

    # the documented gap is present in full, as NULL observations
    missing = [
        (o["period_year"], o["period_month"]) for o in observations
        if o["value"] is None
    ]
    assert missing == expected_missing
    assert len(missing) == 10

    # real boundary observations remain unchanged, in place
    assert observations[0]["value"] == Decimal("100.4")
    assert observations[-1]["value"] == Decimal("110.9")

    # correct period_date for the first gap month and the boundary months
    assert observations[1]["period_date"] == date(
        expected_missing[0][0], expected_missing[0][1], 1)
    assert observations[0]["period_date"] == first_observed
    assert observations[-1]["period_date"] == last_observed

    # no periods generated outside the observed range
    for o in observations:
        assert first_observed <= o["period_date"] <= last_observed


def test_indicators_yoy_spine_is_independent_of_index_spine(monkeypatch):
    """CPI index and CPI YoY keep separate spines over their own observed
    ranges, and World Bank annual series are never spined."""
    rows = [
        indicator_row(code="CPI_URBAN_YOY", year=2007, month=8,
                      name="YoY", unit="%", value=Decimal("8.4")),
        indicator_row(code="CPI_URBAN_YOY", year=2008, month=7,
                      name="YoY", unit="%", value=Decimal("12.1")),
        indicator_row(source="world_bank", code="FP.CPI.TOTL.ZG",
                      name="Inflation, consumer prices (annual %)", unit="%",
                      frequency="annual", year=1960, month=0,
                      value=Decimal("0.332829")),
    ]
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None}, rows)

    result = main.get_indicators(FakeResponse())

    yoy = result[0]
    assert len(yoy["observations"]) == 12   # 2007-08 .. 2008-07 spined
    nulls = [o for o in yoy["observations"] if o["value"] is None]
    assert len(nulls) == 10

    wb = result[1]
    assert wb["data_frequency"] == "annual"
    assert len(wb["observations"]) == 1     # annual series: never spined
    assert wb["observations"][0]["value"] == Decimal("0.332829")


def test_indicators_no_periods_outside_observed_range(monkeypatch):
    """The spine must not extend the series before its first or after its
    last observed month."""
    rows = [indicator_row(code="CPI_URBAN_INDEX", year=2026, month=4,
                          value=Decimal("287.0"))]
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None}, rows)

    result = main.get_indicators(FakeResponse())

    cpi = result[0]
    assert len(cpi["observations"]) == 1
    assert (cpi["observations"][0]["period_year"],
            cpi["observations"][0]["period_month"]) == (2026, 4)


def test_indicators_null_values_preserved(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None},
                        indicator_fixture_rows())

    result = main.get_indicators(FakeResponse())

    wb = result[2]
    assert wb["observations"][1]["value"] is None  # 2026 World Bank gap


def test_indicators_x_data_source_primary_and_fallback(monkeypatch):
    configure_databases(monkeypatch)

    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None},
                        indicator_fixture_rows())
    response = FakeResponse()
    main.get_indicators(response)
    assert response.headers["X-Data-Source"] == "primary"

    monkeypatch_connect(
        monkeypatch,
        {"primary-db": connection_refused(), "demo-postgres": None},
        indicator_fixture_rows(),
    )
    response = FakeResponse()
    main.get_indicators(response)
    assert response.headers["X-Data-Source"] == "demo_fallback"


def test_indicators_empty_result_returns_empty_list(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None}, [])

    assert main.get_indicators(FakeResponse()) == []


def test_indicators_non_availability_error_surfaced(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(
        monkeypatch,
        {"primary-db": undefined_table_error(), "demo-postgres": None},
        [],
    )

    with pytest.raises(HTTPException) as error:
        main.get_indicators(FakeResponse())

    assert error.value.status_code == 500


# ============================================ HTTP layer (TestClient) + CORS


def test_http_pipeline_sources_serializes_contract(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None},
                        [source_row("fx_gold")])

    response = CLIENT.get("/pipeline/sources")

    assert response.status_code == 200
    body = response.json()
    assert len(body) == 1
    item = body[0]
    assert item["source"] == "fx_gold"
    assert item["display_name"] == main.SOURCE_METADATA["fx_gold"]["display_name"]
    assert item["data_frequency"] == "daily"
    assert item["ingestion_frequency"] == "daily"
    assert item["collection_mode"] == "scheduled"
    assert item["run_state"] == "success"
    assert item["run_date"] == "2026-12-05"                    # date -> ISO
    assert item["started_at"].startswith("2026-12-05T04:00:00")  # timestamptz -> ISO
    assert item["records_count"] == 7
    assert response.headers["X-Data-Source"] == "primary"


def test_http_indicators_serializes_decimal_null_and_dates(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None},
                        indicator_fixture_rows())

    response = CLIENT.get("/indicators")

    assert response.status_code == 200
    body = response.json()
    assert len(body) == 3
    cpi = body[0]
    assert cpi["observations"][0] == {
        "period_year": 2026, "period_month": 4,
        "period_date": "2026-04-01", "value": "287.0",
    }
    assert cpi["data_frequency"] == "monthly"
    assert cpi["collection_mode"] == "manual"
    wb = body[2]
    assert wb["data_frequency"] == "annual"
    assert wb["observations"][1]["value"] is None           # gap stays null
    assert wb["observations"][0]["period_date"] == "1960-01-01"


def test_http_indicators_empty_result(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None}, [])

    response = CLIENT.get("/indicators")

    assert response.status_code == 200
    assert response.json() == []


def test_http_pipeline_sources_unknown_source_returns_200_with_null_metadata(monkeypatch):
    """Response-model validation must not fail for an unknown source: the
    endpoint returns HTTP 200 with the source identifier and null metadata."""
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None},
                        [never_run_row("test_unknown_source")])

    response = CLIENT.get("/pipeline/sources")

    assert response.status_code == 200
    body = response.json()
    assert len(body) == 1
    item = body[0]
    assert item["source"] == "test_unknown_source"
    assert item["run_state"] == "never_run"
    assert item["data_frequency"] is None
    assert item["ingestion_frequency"] is None
    assert item["collection_mode"] is None


def test_http_indicators_returns_x_data_source_header(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None},
                        indicator_fixture_rows())

    response = CLIENT.get("/indicators")

    assert response.status_code == 200
    assert response.headers["X-Data-Source"] == "primary"


def test_http_pipeline_sources_503(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(
        monkeypatch,
        {"primary-db": connection_refused(), "demo-postgres": connection_refused()},
        [],
    )

    response = CLIENT.get("/pipeline/sources")

    assert response.status_code == 503


def test_http_pipeline_sources_500_on_non_availability(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(
        monkeypatch,
        {"primary-db": undefined_table_error(), "demo-postgres": None},
        [],
    )

    response = CLIENT.get("/pipeline/sources")

    assert response.status_code == 500
    assert "primary" in response.json()["detail"]


# ---------------------------------------------------------------- CORS


def test_cors_allows_configured_frontend_origin(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None}, [source_row("fx_gold")])

    response = CLIENT.get("/pipeline/sources",
                          headers={"Origin": "http://localhost:5173"})

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert response.headers["x-data-source"] == "primary"


def test_cors_exposes_data_source_header(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None}, [source_row("fx_gold")])

    response = CLIENT.get("/pipeline/sources",
                          headers={"Origin": "http://localhost:5173"})

    exposed = response.headers["access-control-expose-headers"]
    assert "x-data-source" in exposed.lower()


def test_cors_preflight_allowed_origin(monkeypatch):
    response = CLIENT.options(
        "/pipeline/sources",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "GET",
        },
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"
    assert "GET" in response.headers["access-control-allow-methods"]
    assert "x-data-source" in response.headers["access-control-allow-headers"].lower()


def test_cors_preflight_with_content_type_header(monkeypatch):
    """Content-Type is a CORS-safelisted request header (starlette
    SAFELISTED_HEADERS), so a preflight requesting it must be granted
    automatically, alongside the explicitly allowed X-Data-Source."""
    response = CLIENT.options(
        "/pipeline/sources",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "GET",
            "Access-Control-Request-Headers": "content-type, x-data-source",
        },
    )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"
    allowed = response.headers["access-control-allow-headers"].lower()
    assert "content-type" in allowed
    assert "x-data-source" in allowed


def test_cors_rejects_unapproved_origin_on_simple_request(monkeypatch):
    response = CLIENT.get("/pipeline/sources",
                          headers={"Origin": "http://evil.example"})

    # The response is served, but without any CORS grant: a browser would
    # block the result, so no data crosses to the unapproved origin.
    assert "access-control-allow-origin" not in response.headers


def test_cors_preflight_rejects_unapproved_origin(monkeypatch):
    response = CLIENT.options(
        "/pipeline/sources",
        headers={
            "Origin": "http://evil.example",
            "Access-Control-Request-Method": "GET",
        },
    )

    assert response.status_code == 400
    assert "access-control-allow-origin" not in response.headers


def test_cors_origins_configurable_from_environment(monkeypatch):
    monkeypatch.setenv("CORS_ALLOWED_ORIGINS",
                       "http://a.example, http://b.example")
    assert main._allowed_origins() == ["http://a.example", "http://b.example"]


def test_cors_default_origin_is_the_development_frontend(monkeypatch):
    monkeypatch.delenv("CORS_ALLOWED_ORIGINS", raising=False)
    assert main._allowed_origins() == ["http://localhost:5173"]


def test_cors_wildcard_is_rejected(monkeypatch):
    monkeypatch.setenv("CORS_ALLOWED_ORIGINS", "*")
    with pytest.raises(ValueError):
        main._allowed_origins()
