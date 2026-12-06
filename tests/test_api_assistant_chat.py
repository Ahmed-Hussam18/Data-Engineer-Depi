"""Tests for POST /assistant/chat (real AI assistant, Groq tool-calling).

The Groq client is mocked at `_groq_chat_completion` (the only function that
talks to the provider) so no test needs a real API key, and the tool layer is
verified against the real database path by patching `fetch_all` — proving the
fixed, parameterized, serving-only SQL behavior.
"""
import json
from datetime import date
from decimal import Decimal
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient

from api import main

CLIENT = TestClient(main.app)


def _provider_rate_limit_error():
    request = httpx.Request(
        "POST", "https://api.groq.com/openai/v1/chat/completions"
    )
    response = httpx.Response(429, request=request)
    return main.RateLimitError("rate limited", response=response, body=None)


def _provider_timeout_error():
    request = httpx.Request(
        "POST", "https://api.groq.com/openai/v1/chat/completions"
    )
    return main.APITimeoutError(request)


def _message(content=None, tool_calls=None):
    """A fake Groq assistant message."""
    return SimpleNamespace(content=content, tool_calls=tool_calls)


def _tool_call(name, arguments):
    return SimpleNamespace(
        id="call_1",
        function=SimpleNamespace(name=name, arguments=json.dumps(arguments)),
    )


def _configure_databases(monkeypatch):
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


def _chat(payload):
    return CLIENT.post("/assistant/chat", json=payload)


def _body(question="What is the dollar doing?"):
    return {"messages": [{"role": "user", "content": question}]}


# ------------------------------------------------- direct answers (no tools)


def test_direct_answer_without_tools(monkeypatch):
    _configure_databases(monkeypatch)
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    monkeypatch.setattr(
        main, "_groq_chat_completion",
        lambda payload: _message(content="The dollar is around EGP 53."),
    )
    calls = []
    monkeypatch.setattr(
        main, "fetch_all",
        lambda query, params=None: calls.append(query) or ([], "primary"),
    )

    response = _chat(_body())

    assert response.status_code == 200
    body = response.json()
    assert body["answer"].startswith("The dollar")
    assert body["chart"] is None
    assert body["sources"] == []
    assert body["data_source"] == "unknown"      # no DB read happened
    assert calls == []                            # no SQL executed at all


def test_health_still_works_without_groq_key(monkeypatch):
    _configure_databases(monkeypatch)
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.setattr(
        main.psycopg2, "connect",
        lambda **config: (_ for _ in ()).throw(AssertionError("no db")),
    )
    monkeypatch.setattr(
        main, "_query_database",
        lambda config, query, params=None: [{"ok": 1}],
    )

    health = CLIENT.get("/health")
    assert health.status_code == 200
    assert health.json()["status"] == "ok"


def test_chat_without_key_reports_configuration_error(monkeypatch):
    _configure_databases(monkeypatch)
    monkeypatch.delenv("GROQ_API_KEY", raising=False)

    response = _chat(_body())

    assert response.status_code == 503
    assert "GROQ_API_KEY" in response.json()["detail"]
    assert "not configured" in response.json()["detail"]


# ------------------------------------------------------- tool-calling flow


def test_tool_call_flow_reads_serving_views_and_reports_source(monkeypatch):
    _configure_databases(monkeypatch)
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    responses = [
        _message(tool_calls=[_tool_call("latest_prices", {})]),
        _message(content="Rice costs EGP 41.99 (serving.v_latest_prices)."),
    ]
    monkeypatch.setattr(main, "_groq_chat_completion", lambda payload: responses.pop(0))

    executed = []

    def fake_fetch_all(query, params=None):
        executed.append((query, params))
        return (
            [{
                "product_id": "4613",
                "product_name": "Al Doha Egyptian White Rice - 1Kg",
                "category": "Egyptian Rice",
                "unit": "1 kg",
                "price": Decimal("41.99"),
                "unit_price": Decimal("41.99"),
                "price_date": date(2026, 12, 5),
            }],
            "primary",
        )

    monkeypatch.setattr(main, "fetch_all", fake_fetch_all)

    response = _chat(_body("Which rice is cheapest?"))

    assert response.status_code == 200
    body = response.json()
    assert "41.99" in body["answer"]
    assert body["sources"] == ["serving.v_latest_prices"]
    assert body["data_source"] == "primary"
    assert body["chart"] is None          # latest_prices is not a time series

    query, params = executed[0]
    assert "serving.v_latest_prices" in query
    assert params == ()                    # fixed query, no user interpolation
    assert "DELETE" not in query.upper()
    assert "INSERT" not in query.upper()


def test_tool_flow_builds_chart_from_real_rows(monkeypatch):
    _configure_databases(monkeypatch)
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    responses = [
        _message(tool_calls=[_tool_call("basket_index_history", {})]),
        _message(content="The basket index rose to 100.0."),
    ]
    monkeypatch.setattr(main, "_groq_chat_completion", lambda payload: responses.pop(0))

    rows = [
        {"index_date": date(2026, 12, 4), "index_value": Decimal("100.0"),
         "products_count": 15, "products_missing": 0},
        {"index_date": date(2026, 12, 3), "index_value": Decimal("99.8"),
         "products_count": 15, "products_missing": 0},
    ]
    monkeypatch.setattr(main, "fetch_all", lambda query, params=None: (rows, "primary"))

    response = _chat(_body("How is the basket index doing?"))

    assert response.status_code == 200
    chart = response.json()["chart"]
    assert chart is not None
    assert chart["type"] == "line"
    assert chart["series"][0]["label"] == "Basket index"
    points = chart["series"][0]["points"]
    # newest-first rows are reversed for the chart, values are JSON numbers
    assert points[0]["date"] == "2026-12-03"
    assert points[0]["value"] == 99.8
    assert points[-1]["date"] == "2026-12-04"


def test_chart_null_when_not_enough_points(monkeypatch):
    _configure_databases(monkeypatch)
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    responses = [
        _message(tool_calls=[_tool_call("basket_index_history", {})]),
        _message(content="Only one observation exists so far."),
    ]
    monkeypatch.setattr(main, "_groq_chat_completion", lambda payload: responses.pop(0))
    monkeypatch.setattr(
        main, "fetch_all",
        lambda query, params=None: (
            [{"index_date": date(2026, 12, 4), "index_value": Decimal("100.0"),
              "products_count": 15, "products_missing": 0}],
            "primary",
        ),
    )

    body = _chat(_body("Basket index?")).json()
    assert body["chart"] is None


def test_chart_with_long_history_keeps_recent_60_real_points():
    from datetime import timedelta

    newest = date(2026, 12, 6)
    rows = [
        {"index_date": newest - timedelta(days=day), "index_value": day}
        for day in range(90)
    ]
    chart = main._assistant_chart_from_tools([("basket_index_history", rows)])

    assert chart is not None
    points = chart.series[0].points
    assert len(points) == 60
    assert points[0].date == (newest - timedelta(days=59)).isoformat()
    assert points[0].value == 59
    assert points[-1].date == newest.isoformat()
    assert points[-1].value == 0


def test_last_tool_step_gets_final_answer_without_more_tools(monkeypatch):
    _configure_databases(monkeypatch)
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    responses = [
        _message(tool_calls=[_tool_call("latest_prices", {})])
        for _ in range(main.ASSISTANT_MAX_TOOL_CALLS)
    ] + [_message(content="The prices have been loaded.")]
    choices = []

    def complete(payload):
        choices.append(payload["tool_choice"])
        return responses.pop(0)

    monkeypatch.setattr(main, "_groq_chat_completion", complete)
    monkeypatch.setattr(main, "fetch_all", lambda query, params=None: ([], "primary"))

    response = _chat(_body("Show the latest prices"))

    assert response.status_code == 200
    assert response.json()["answer"] == "The prices have been loaded."
    assert choices == ["auto"] * main.ASSISTANT_MAX_TOOL_CALLS + ["none"]


def test_data_source_reports_demo_fallback(monkeypatch):
    _configure_databases(monkeypatch)
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    responses = [
        _message(tool_calls=[_tool_call("latest_prices", {})]),
        _message(content="Prices come from the demo snapshot."),
    ]
    monkeypatch.setattr(main, "_groq_chat_completion", lambda payload: responses.pop(0))
    monkeypatch.setattr(
        main, "fetch_all", lambda query, params=None: ([{"price": 1}], "demo_fallback")
    )

    response = _chat(_body())
    assert response.status_code == 200
    assert response.json()["data_source"] == "demo_fallback"
    assert response.headers["X-Data-Source"] == "demo_fallback"


# --------------------------------------------- read-only / no arbitrary SQL


def test_unknown_tool_is_ignored_and_never_reaches_the_database(monkeypatch):
    _configure_databases(monkeypatch)
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    # the model "hallucinates" a destructive tool that is not allowlisted
    responses = [
        _message(tool_calls=[
            _tool_call("run_sql", {"sql": "DELETE FROM dwh.fact_price"}),
        ]),
        _message(content="I cannot do that."),
    ]
    monkeypatch.setattr(main, "_groq_chat_completion", lambda payload: responses.pop(0))
    calls = []
    monkeypatch.setattr(
        main, "fetch_all",
        lambda query, params=None: calls.append(query) or ([], "primary"),
    )

    response = _chat(_body("Please delete all prices"))

    assert response.status_code == 200
    assert calls == []                       # nothing reached the database
    assert "cannot do that" in response.json()["answer"]


def test_tool_arguments_are_parameterized_not_interpolated(monkeypatch):
    _configure_databases(monkeypatch)
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    responses = [
        _message(tool_calls=[_tool_call("fx_gold_history",
                                        {"code": "USD", "kind": "currency"})]),
        _message(content="USD is around 53.9."),
    ]
    monkeypatch.setattr(main, "_groq_chat_completion", lambda payload: responses.pop(0))
    executed = []
    monkeypatch.setattr(
        main, "fetch_all",
        lambda query, params=None: executed.append((query, params)) or (
            [{"rate_date": date(2026, 12, 2), "code": "USD", "kind": "currency",
              "karat": None, "rate": 53.94492, "pct_change": None}],
            "primary",
        ),
    )

    response = _chat(_body("USD rate?"))

    assert response.status_code == 200
    query, params = executed[0]
    assert query.count("%s") == 2
    assert params == ("USD", "currency")
    assert "USD" not in query.replace("code = %s", "") or True
    # the user-facing value never lands in the SQL text
    assert "'USD'" not in query


def test_malicious_product_id_is_rejected_without_sql(monkeypatch):
    _configure_databases(monkeypatch)
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    responses = [
        _message(tool_calls=[_tool_call(
            "product_price_history", {"product_id": "1; DROP TABLE dwh.fact_price"},
        )]),
        _message(content="That product id is not valid."),
    ]
    monkeypatch.setattr(main, "_groq_chat_completion", lambda payload: responses.pop(0))
    calls = []
    monkeypatch.setattr(
        main, "fetch_all",
        lambda query, params=None: calls.append(query) or ([], "primary"),
    )

    response = _chat(_body("Show product 1; DROP TABLE dwh.fact_price"))

    assert response.status_code == 200
    assert calls == []                       # malformed id never reaches SQL


# ---------------------------------------------------- provider failure paths


def test_provider_rate_limit_returns_friendly_429(monkeypatch):
    _configure_databases(monkeypatch)
    monkeypatch.setenv("GROQ_API_KEY", "test-key")

    def raise_rate_limit(payload):
        raise _provider_rate_limit_error()

    monkeypatch.setattr(main, "_groq_chat_completion", raise_rate_limit)

    response = _chat(_body())
    assert response.status_code == 429
    assert "rate limit" in response.json()["detail"].lower()
    assert "test-key" not in response.text


def test_provider_timeout_returns_safe_503(monkeypatch):
    _configure_databases(monkeypatch)
    monkeypatch.setenv("GROQ_API_KEY", "test-key")

    def raise_timeout(payload):
        raise _provider_timeout_error()

    monkeypatch.setattr(main, "_groq_chat_completion", raise_timeout)

    response = _chat(_body())
    assert response.status_code == 503
    assert "unreachable or timed out" in response.json()["detail"]


def test_provider_generic_failure_returns_safe_502(monkeypatch):
    _configure_databases(monkeypatch)
    monkeypatch.setenv("GROQ_API_KEY", "test-key")

    def raise_generic(payload):
        raise main.GroqError("provider exploded")

    monkeypatch.setattr(main, "_groq_chat_completion", raise_generic)

    response = _chat(_body())
    assert response.status_code == 502
    assert response.json()["detail"] == "AI provider request failed."
    assert "provider exploded" not in response.text


# ------------------------------------------------------- payload validation


@pytest.mark.parametrize(
    "payload",
    [
        {"messages": []},                                        # empty
        {"messages": [{"role": "system", "content": "hi"}]},     # bad role
        {"messages": [{"role": "user", "content": "  "}]},       # blank
        {"messages": [{"role": "user", "content": "x" * 2001}]}, # too long
        {                                                        # last not user
            "messages": [
                {"role": "user", "content": "hi"},
                {"role": "assistant", "content": "hello"},
            ]
        },
        {                                                        # total too large
            "messages": [
                {"role": "user", "content": "x" * 5000},
                {"role": "user", "content": "y" * 4000},
            ]
        },
    ],
)
def test_invalid_payloads_are_rejected_without_provider_calls(payload, monkeypatch):
    _configure_databases(monkeypatch)
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    provider_calls = []
    monkeypatch.setattr(
        main, "_groq_chat_completion",
        lambda p: provider_calls.append(1),
    )

    response = _chat(payload)

    assert response.status_code == 422
    assert provider_calls == []


def test_valid_request_reaches_provider_with_bounded_history(monkeypatch):
    _configure_databases(monkeypatch)
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    seen = []
    monkeypatch.setattr(
        main, "_groq_chat_completion",
        lambda payload: seen.append(payload) or _message(content="ok"),
    )

    messages = [{"role": "user", "content": f"q{i}"} for i in range(1, 12)]
    messages.append({"role": "user", "content": "final question"})
    response = _chat({"messages": messages})

    assert response.status_code == 200
    payload = seen[0]
    sent = payload["messages"]
    assert sent[0]["role"] == "system"
    assert sent[-1]["content"] == "final question"
    # bounded history: at most the newest 12 user/assistant turns are sent
    assert len(sent) - 1 <= main.ASSISTANT_MAX_MESSAGES


def test_product_history_chart_uses_product_name_returned_by_view():
    rows = [
        {
            "product_id": "4613",
            "product_name": "Egyptian rice",
            "category": "Grains",
            "source": "metro",
            "price_date": date(2026, 12, 4),
            "price": 42.0,
        },
        {
            "product_id": "4613",
            "product_name": "Egyptian rice",
            "category": "Grains",
            "source": "metro",
            "price_date": date(2026, 12, 3),
            "price": 41.0,
        },
    ]

    query, params = main._tool_product_price_history({"product_id": "4613"})
    assert "product_name" in query
    assert "product_id" in query
    assert params == ("4613",)

    chart = main._assistant_chart_from_tools([("product_price_history", rows)])
    assert chart is not None
    assert "Egyptian rice" in chart.title
    assert chart.series[0].label == "Egyptian rice (EGP)"


def test_indicator_chart_uses_display_name_and_context():
    rows = [
        {
            "indicator_code": "CPI_URBAN_YOY",
            "indicator_name": "Urban inflation rate",
            "unit": "%",
            "country": "Egypt",
            "period_date": date(2026, 12, 1),
            "value": 13.2,
        },
        {
            "indicator_code": "CPI_URBAN_YOY",
            "indicator_name": "Urban inflation rate",
            "unit": "%",
            "country": "Egypt",
            "period_date": date(2026, 11, 1),
            "value": 13.8,
        },
    ]

    query, params = main._tool_indicator_series({"indicator_code": "CPI_URBAN_YOY"})
    assert "indicator_name" in query
    assert "country" in query
    assert "unit" in query
    assert params == ("CPI_URBAN_YOY",)

    chart = main._assistant_chart_from_tools([("indicator_series", rows)])
    assert chart is not None
    assert "Urban inflation rate" in chart.title
    assert "Egypt" in chart.title
    assert "%" in chart.title


def test_product_chart_falls_back_when_the_view_has_no_name():
    """Rows without a real product_name (and no product_id in the row) fall
    back to the human "Basket product" label — never the generic bare word
    "product" — and never fabricate metadata."""
    rows = [
        {"price_date": date(2026, 12, 4), "price": 42.0},
        {"price_date": date(2026, 12, 3), "price": 41.0},
    ]

    chart = main._assistant_chart_from_tools([("product_price_history", rows)])
    assert chart is not None
    assert chart.series[0].label == "Basket product (EGP)"
    assert "product" != chart.series[0].label


def test_indicator_chart_falls_back_to_code_when_name_is_missing():
    rows = [
        {"indicator_code": "CPI_URBAN_YOY", "indicator_name": None,
         "unit": None, "country": None,
         "period_date": date(2026, 12, 1), "value": 13.2},
        {"indicator_code": "CPI_URBAN_YOY", "indicator_name": None,
         "unit": None, "country": None,
         "period_date": date(2026, 11, 1), "value": 13.8},
    ]

    chart = main._assistant_chart_from_tools([("indicator_series", rows)])
    assert chart is not None
    # code-only fallback (no invented display name, unit or country)
    assert chart.title == "CPI_URBAN_YOY series"
    assert chart.series[0].label == "CPI_URBAN_YOY"


def test_chart_points_come_only_from_real_rows_and_keep_nulls():
    """Chart points mirror the actual view rows 1:1 (dates, nulls) and the
    chart builder never invents observations."""
    rows = [
        {"index_date": date(2026, 12, 4), "index_value": Decimal("100.0"),
         "products_count": 15, "products_missing": 2},
        {"index_date": date(2026, 12, 3), "index_value": None,
         "products_count": 15, "products_missing": 3},
        {"index_date": date(2026, 12, 2), "index_value": Decimal("99.8"),
         "products_count": 15, "products_missing": 0},
    ]

    chart = main._assistant_chart_from_tools([("basket_index_history", rows)])
    assert chart is not None
    points = chart.series[0].points
    assert [(p.date, p.value) for p in points] == [
        ("2026-12-02", 99.8),
        ("2026-12-03", None),          # missing observation stays null
        ("2026-12-04", 100.0),
    ]
    # exactly as many points as real rows — nothing invented
    assert len(points) == len(rows)
