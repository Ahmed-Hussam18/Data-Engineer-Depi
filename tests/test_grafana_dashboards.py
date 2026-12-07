"""Grafana dashboard default time ranges (Phase 4, task P4-9).

Economic Analytics defaults to Last 1 year (the FX/gold backfill covers
2024-03 onwards, so a year shows the meaningful history without a decade of
empty canvas); Pipeline Health keeps its Last 7 days operational window.
Both dashboard JSON files must also stay valid JSON.
"""
import json
from pathlib import Path

DASHBOARDS = Path(__file__).resolve().parents[1] / "grafana" / "dashboards"


def _load(name: str) -> dict:
    return json.loads((DASHBOARDS / name).read_text(encoding="utf-8"))


def test_economic_analytics_defaults_to_last_year():
    dashboard = _load("analytics.json")
    assert dashboard["uid"] == "analytics"
    assert dashboard["time"]["from"] == "now-1y"
    assert dashboard["time"]["to"] == "now"


def test_pipeline_health_keeps_last_7_days():
    dashboard = _load("pipeline-health.json")
    assert dashboard["uid"] == "pipeline-health"
    assert dashboard["time"]["from"] == "now-7d"
    assert dashboard["time"]["to"] == "now"


def test_both_dashboard_files_parse_and_keep_their_panels():
    analytics = _load("analytics.json")
    health = _load("pipeline-health.json")
    assert len(analytics["panels"]) >= 12
    assert len(health["panels"]) >= 4
