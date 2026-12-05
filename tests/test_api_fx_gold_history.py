"""Tests for GET /fx-gold/history.

Two layers are covered, with the same conventions as
tests/test_api_pipeline_indicators.py:
- Endpoint functions called directly with a patched psycopg2.connect, so the
  REAL fetch_all() failover behavior is exercised (same convention as
  tests/test_demo_failover.py). A recording cursor additionally captures the
  SQL text and bound parameters for the filter/parameterization assertions.
- HTTP-layer tests via fastapi.testclient.TestClient for the response-model
  contract (numeric JSON types matching the frontend FxGoldPoint model) and
  validation errors.

Everything is offline: no database, no network, no Docker.
"""
from datetime import date
from decimal import Decimal

import psycopg2
import psycopg2.errors
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from api import main

# ------------------------------------------------------------------ fakes


class RecordingCursor:
    """Returns canned rows and records every (query, params) executed."""

    def __init__(self, rows):
        self.rows = rows

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False

    def execute(self, query, params=None):
        EXECUTED_QUERIES.append((query, params))

    def fetchall(self):
        return self.rows


class RecordingConnection:
    def __init__(self, rows):
        self.rows = rows
        self.readonly = False

    def set_session(self, readonly=False):
        self.readonly = readonly

    def cursor(self, cursor_factory=None):
        return RecordingCursor(self.rows)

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
        return RecordingConnection(self.rows)


def monkeypatch_connect(monkeypatch, host_errors, rows):
    EXECUTED_QUERIES.clear()
    recorder = RecordingConnect(host_errors, rows)
    monkeypatch.setattr(main.psycopg2, "connect", recorder)
    return recorder


def connection_refused():
    return psycopg2.OperationalError("connection refused")


def undefined_table_error():
    class _PgError(psycopg2.errors.UndefinedTable):
        pgcode = "42P01"

    return _PgError('relation "serving.v_fx_gold_daily" does not exist')


# ------------------------------------------------------- endpoint fixtures


def fx_row(source="CBE_official", code="USD", kind="currency", karat=None,
           rate_date=date(2026, 12, 1), rate=Decimal("50.40"),
           pct_change=Decimal("0.0800")):
    """A row exactly as serving.v_fx_gold_daily returns it."""
    return {"source": source, "code": code, "kind": kind, "karat": karat,
            "rate_date": rate_date, "rate": rate, "pct_change": pct_change}


def fx_fixture_rows():
    """Currency and gold rows, as the ordered endpoint query returns them."""
    return [
        fx_row(code="USD", rate_date=date(2026, 12, 1),
               rate=Decimal("50.40"), pct_change=None),  # series start
        fx_row(code="USD", rate_date=date(2026, 12, 2),
               rate=Decimal("50.80"), pct_change=Decimal("0.0079365")),
        fx_row(code="EUR", rate_date=date(2026, 12, 2),
               rate=Decimal("59.10"), pct_change=Decimal("0.0017")),
        fx_row(code="GOLD24", kind="gold", karat=24,
               rate_date=date(2026, 12, 2), rate=Decimal("7120.00"),
               pct_change=Decimal("0.0113")),
        fx_row(code="GOLD21", kind="gold", karat=21,
               rate_date=date(2026, 12, 2), rate=Decimal("6230.00"),
               pct_change=Decimal("0.0113")),
    ]


CLIENT = TestClient(main.app)

# (query, params) pairs executed during the current test; reset per test in
# monkeypatch_connect.
EXECUTED_QUERIES: list = []


@pytest.fixture(autouse=True)
def _reset_query_ledger():
    EXECUTED_QUERIES.clear()
    yield


# ============================================ GET /fx-gold/history: data


def test_fx_gold_history_returns_currency_and_gold_rows(monkeypatch):
    configure_databases(monkeypatch)
    rows = fx_fixture_rows()
    recorder = monkeypatch_connect(
        monkeypatch, {"primary-db": None, "demo-postgres": None}, rows)

    response = FakeResponse()
    result = main.get_fx_gold_history(response)

    assert result == rows                       # rows passed through as-is
    assert response.headers["X-Data-Source"] == "primary"
    assert recorder.hosts == ["primary-db"]     # primary-first honored

    kinds = {row["kind"] for row in result}
    assert kinds == {"currency", "gold"}
    currency = next(r for r in result if r["kind"] == "currency")
    assert currency["karat"] is None            # currencies carry no karat
    gold = next(r for r in result if r["kind"] == "gold")
    assert gold["karat"] in (18, 21, 24)
    assert result[0]["pct_change"] is None      # first day of the USD series


def test_fx_gold_history_x_data_source_demo_on_fallback(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(
        monkeypatch,
        {"primary-db": connection_refused(), "demo-postgres": None},
        fx_fixture_rows(),
    )

    response = FakeResponse()
    main.get_fx_gold_history(response)

    assert response.headers["X-Data-Source"] == "demo_fallback"


def test_fx_gold_history_empty_result(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None}, [])

    response = FakeResponse()
    result = main.get_fx_gold_history(response)

    assert result == []
    assert response.headers["X-Data-Source"] == "primary"


def test_fx_gold_history_503_when_both_databases_unavailable(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(
        monkeypatch,
        {"primary-db": connection_refused(), "demo-postgres": connection_refused()},
        [],
    )

    with pytest.raises(HTTPException) as error:
        main.get_fx_gold_history(FakeResponse())

    assert error.value.status_code == 503


def test_fx_gold_history_non_availability_error_surfaced(monkeypatch):
    """A real defect (missing view/permission/query error) is surfaced as 500
    instead of silently serving the demo snapshot."""
    configure_databases(monkeypatch)
    monkeypatch_connect(
        monkeypatch,
        {"primary-db": undefined_table_error(), "demo-postgres": None},
        [],
    )

    with pytest.raises(HTTPException) as error:
        main.get_fx_gold_history(FakeResponse())

    assert error.value.status_code == 500


# ================================================== filters (SQL building)


def captured_query():
    """The single (query, params) pair recorded for the last request."""
    assert len(EXECUTED_QUERIES) == 1
    return EXECUTED_QUERIES[0]


def test_no_filters_reads_the_whole_view_without_where(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None},
                        fx_fixture_rows())

    main.get_fx_gold_history(FakeResponse())

    query, params = captured_query()
    assert "serving.v_fx_gold_daily" in query
    assert "WHERE" not in query
    assert params is None
    # deterministic ordering: chronological first, then code/karat
    assert "ORDER BY rate_date ASC, code ASC, karat ASC NULLS FIRST" in query


def test_filter_code(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None}, [])

    main.get_fx_gold_history(FakeResponse(), code="USD")

    query, params = captured_query()
    assert "code = %s" in query
    assert params == ("USD",)


def test_filter_kind(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None}, [])

    main.get_fx_gold_history(FakeResponse(), kind="gold")

    query, params = captured_query()
    assert "kind = %s" in query
    assert params == ("gold",)


def test_filter_karat_with_explicit_gold_kind(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None}, [])

    main.get_fx_gold_history(FakeResponse(), kind="gold", karat="24")

    query, params = captured_query()
    assert "karat = %s" in query
    assert params == ("gold", 24)               # karat bound as an integer


def test_filter_from_date_and_to_date(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None}, [])

    main.get_fx_gold_history(
        FakeResponse(), from_date="2026-01-01", to_date="2026-06-30")

    query, params = captured_query()
    assert "rate_date >= %s" in query
    assert "rate_date <= %s" in query
    assert params == (date(2026, 1, 1), date(2026, 6, 30))


def test_combined_filters_are_anded_with_ordered_params(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None}, [])

    main.get_fx_gold_history(
        FakeResponse(), code="USD", kind="currency",
        from_date="2026-01-01", to_date="2026-12-31")

    query, params = captured_query()
    where = query.split("WHERE", 1)[1]
    assert "code = %s" in where
    assert "kind = %s" in where
    assert "rate_date >= %s" in where
    assert "rate_date <= %s" in where
    assert where.count("%s") == 4
    assert params == ("USD", "currency", date(2026, 1, 1), date(2026, 12, 31))


def test_sql_is_parameterized_never_interpolated(monkeypatch):
    """User-supplied filter values must never appear in the SQL text: they
    are bound through %s placeholders only."""
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None}, [])

    main.get_fx_gold_history(
        FakeResponse(), code="USD", kind="gold", karat="24",
        from_date="2026-01-01", to_date="2026-06-30")

    query, params = captured_query()
    # none of the user-supplied values leak into the SQL text
    assert "USD" not in query
    assert "'gold'" not in query
    assert "24 = " not in query
    assert "2026-01-01" not in query
    assert "2026-06-30" not in query
    assert query.count("%s") == 5
    assert params == ("USD", "gold", 24, date(2026, 1, 1), date(2026, 6, 30))


# ============================================== filters (validation, 400)


@pytest.mark.parametrize("bad_kind", ["metals", "GOLD", "Currency", ""])
def test_invalid_kind_returns_400(monkeypatch, bad_kind):
    configure_databases(monkeypatch)
    with pytest.raises(HTTPException) as error:
        main.get_fx_gold_history(FakeResponse(), kind=bad_kind)
    assert error.value.status_code == 400
    assert "kind" in error.value.detail
    assert EXECUTED_QUERIES == []               # rejected before any DB call


def test_karat_without_kind_returns_400():
    with pytest.raises(HTTPException) as error:
        main.get_fx_gold_history(FakeResponse(), karat="24")
    assert error.value.status_code == 400
    assert "kind=gold" in error.value.detail


def test_karat_with_currency_kind_returns_400():
    with pytest.raises(HTTPException) as error:
        main.get_fx_gold_history(FakeResponse(), kind="currency", karat="24")
    assert error.value.status_code == 400


@pytest.mark.parametrize("bad_karat", ["22", "0", "-21", "twenty_one"])
def test_invalid_karat_returns_400(bad_karat):
    with pytest.raises(HTTPException) as error:
        main.get_fx_gold_history(FakeResponse(), kind="gold", karat=bad_karat)
    assert error.value.status_code == 400


@pytest.mark.parametrize("bad_code", ["usd", "USDX", "US", "U D", "50"])
def test_invalid_code_format_returns_400(bad_code):
    with pytest.raises(HTTPException) as error:
        main.get_fx_gold_history(FakeResponse(), code=bad_code)
    assert error.value.status_code == 400


@pytest.mark.parametrize("bad_date", ["2026/01/01", "01-01-2026", "not-a-date"])
def test_malformed_from_date_returns_400(bad_date):
    with pytest.raises(HTTPException) as error:
        main.get_fx_gold_history(FakeResponse(), from_date=bad_date)
    assert error.value.status_code == 400
    assert "from_date" in error.value.detail


@pytest.mark.parametrize(
    "bad_date",
    [
        "20261201",       # compact ISO basic format
        "2026-W49-2",     # ISO week-date format
    ],
)
def test_non_extended_iso_from_date_formats_rejected(bad_date):
    """Python's date.fromisoformat() accepts compact ('20261201') and week
    ('2026-W49-2') ISO variants, but the API contract is exactly YYYY-MM-DD:
    both variants must be rejected with HTTP 400 before parsing."""
    with pytest.raises(HTTPException) as error:
        main.get_fx_gold_history(FakeResponse(), from_date=bad_date)
    assert error.value.status_code == 400
    assert "YYYY-MM-DD" in error.value.detail


@pytest.mark.parametrize(
    "bad_date",
    [
        "20261202",       # compact ISO basic format
        "2026-W49-3",     # ISO week-date format
    ],
)
def test_non_extended_iso_to_date_formats_rejected(bad_date):
    with pytest.raises(HTTPException) as error:
        main.get_fx_gold_history(FakeResponse(), to_date=bad_date)
    assert error.value.status_code == 400
    assert "YYYY-MM-DD" in error.value.detail


def test_calendar_invalid_day_still_rejected():
    """The format check passes for 2026-02-30, but calendar validity is still
    enforced by date.fromisoformat()."""
    with pytest.raises(HTTPException) as error:
        main.get_fx_gold_history(FakeResponse(), from_date="2026-02-30")
    assert error.value.status_code == 400


def test_inverted_date_range_returns_400():
    with pytest.raises(HTTPException) as error:
        main.get_fx_gold_history(
            FakeResponse(), from_date="2026-06-30", to_date="2026-01-01")
    assert error.value.status_code == 400
    assert "date range" in error.value.detail


# ============================================ HTTP layer (TestClient)


def test_http_fx_gold_serializes_numbers_not_strings(monkeypatch):
    """The frontend FxGoldPoint contract requires rate/pct_change as JSON
    NUMBERS (rate: number) - never strings - and rate_date as an ISO date
    string."""
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None},
                        fx_fixture_rows())

    response = CLIENT.get("/fx-gold/history")

    assert response.status_code == 200
    body = response.json()
    assert len(body) == 5
    usd_first = body[0]
    assert usd_first["code"] == "USD"
    assert usd_first["kind"] == "currency"
    assert usd_first["karat"] is None
    assert usd_first["rate_date"] == "2026-12-01"
    assert usd_first["pct_change"] is None
    # numbers, not strings:
    assert isinstance(usd_first["rate"], float)
    assert usd_first["rate"] == 50.40
    gold = body[3]
    assert gold["karat"] == 24
    assert isinstance(gold["rate"], float)
    assert gold["rate"] == 7120.00
    assert isinstance(gold["pct_change"], float)
    assert response.headers["X-Data-Source"] == "primary"


def test_http_fx_gold_empty_result(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(monkeypatch, {"primary-db": None, "demo-postgres": None}, [])

    response = CLIENT.get("/fx-gold/history?code=USD")

    assert response.status_code == 200
    assert response.json() == []
    assert response.headers["X-Data-Source"] == "primary"


def test_http_fx_gold_demo_fallback_header(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(
        monkeypatch,
        {"primary-db": connection_refused(), "demo-postgres": None},
        fx_fixture_rows(),
    )

    response = CLIENT.get("/fx-gold/history?kind=gold&karat=21")

    assert response.status_code == 200
    assert response.headers["X-Data-Source"] == "demo_fallback"
    # the fake database returns canned rows for any query, so the FILTER
    # behavior is verified through the executed SQL, not the response body
    query, params = captured_query()
    assert "kind = %s" in query
    assert "karat = %s" in query
    assert params == ("gold", 21)


def test_http_fx_gold_invalid_kind_returns_400(monkeypatch):
    configure_databases(monkeypatch)

    response = CLIENT.get("/fx-gold/history?kind=stocks")

    assert response.status_code == 400
    assert "kind" in response.json()["detail"]


def test_http_fx_gold_inverted_range_returns_400(monkeypatch):
    configure_databases(monkeypatch)

    response = CLIENT.get(
        "/fx-gold/history?from_date=2026-06-30&to_date=2026-01-01")

    assert response.status_code == 400
    assert "date range" in response.json()["detail"]


def test_http_fx_gold_503_when_both_databases_unavailable(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(
        monkeypatch,
        {"primary-db": connection_refused(), "demo-postgres": connection_refused()},
        [],
    )

    response = CLIENT.get("/fx-gold/history")

    assert response.status_code == 503


def test_http_fx_gold_500_on_non_availability(monkeypatch):
    configure_databases(monkeypatch)
    monkeypatch_connect(
        monkeypatch,
        {"primary-db": undefined_table_error(), "demo-postgres": None},
        [],
    )

    response = CLIENT.get("/fx-gold/history")

    assert response.status_code == 500
    assert "primary" in response.json()["detail"]
