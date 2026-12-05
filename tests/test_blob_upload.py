"""Tests for src/common/blob_upload.py: run-date selection and the Azure hook/blob path.

PostgreSQL and Azure are replaced by small fakes, so no database or network is needed.
The fake blob client refuses upload_blob() without overwrite=True (idempotent uploads).
"""

import gzip
import json
from datetime import date, datetime
from zoneinfo import ZoneInfo

import pytest

from src.common import blob_upload

CAIRO = ZoneInfo("Africa/Cairo")
RUN_STARTED = datetime(2026, 12, 5, 23, 58, tzinfo=CAIRO)   # the run begins before midnight
RUN_ROW = (date(2026, 12, 5), RUN_STARTED, None)
LATE = datetime(2026, 12, 5, 23, 59, tzinfo=CAIRO)


class FakeBlobClient:
    def __init__(self, store, container, name):
        self.store, self.key = store, (container, name)

    def upload_blob(self, data, overwrite=False):
        assert overwrite is True, "upload_blob must be called with overwrite=True"
        self.store[self.key] = data.read() if hasattr(data, "read") else data


class FakeServiceClient:
    def __init__(self, store):
        self.store = store

    def get_blob_client(self, container, blob):
        return FakeBlobClient(self.store, container, blob)


class FakeHook:
    def __init__(self, fail_create=None):
        self.store, self.containers, self.fail_create = {}, [], fail_create

    def create_container(self, name):
        if self.fail_create:
            raise self.fail_create
        self.containers.append(name)

    def get_conn(self):
        return FakeServiceClient(self.store)


class FakeCursor:
    """Answers the run lookup and the raw-table queries the way PostgreSQL would."""

    def __init__(self, run_row, tables, runs=None):
        self.run_row, self.tables, self.runs, self._rows = (
            run_row, tables, runs, []
        )

    def __enter__(self):
        return self

    def __exit__(self, *exc_info):
        return False

    def execute(self, sql, params=()):
        if "FROM ops.pipeline_runs" in sql:
            if self.runs is not None:
                (run_id,) = params
                target = next((r for r in self.runs if r["run_id"] == run_id), None)
                if target is None:
                    self._rows = []
                else:
                    ended_at = min(
                        (
                            r["started_at"]
                            for r in self.runs
                            if r["source"] == target["source"]
                            and r["started_at"] > target["started_at"]
                        ),
                        default=None,
                    )
                    self._rows = [
                        (target["run_date"], target["started_at"], ended_at)
                    ]
            elif self.run_row:
                row = (
                    self.run_row
                    if len(self.run_row) == 3
                    else (*self.run_row, None)
                )
                self._rows = [row]
            else:
                self._rows = []
            return
        for table, columns in blob_upload.RAW_TABLES.items():
            if f"FROM {table} " in sql:
                assert "collected_at >= %s" in sql, sql
                if "collected_at < %s" in sql:
                    source, since, until = params
                    self._rows = [
                        tuple(row[c] for c in columns)
                        for row in self.tables.get(table, [])
                        if row["source"] == source
                        and since <= row["collected_at"] < until
                    ]
                else:
                    source, since = params
                    self._rows = [
                        tuple(row[c] for c in columns)
                        for row in self.tables.get(table, [])
                        if row["source"] == source and row["collected_at"] >= since
                    ]
                return
        raise AssertionError(f"unexpected SQL: {sql}")

    def fetchone(self):
        return self._rows[0] if self._rows else None

    def fetchall(self):
        return list(self._rows)


class FakeConn:
    def __init__(self, cursor):
        self._cursor = cursor

    def __enter__(self):
        return self

    def __exit__(self, *exc_info):
        return False

    def cursor(self):
        return self._cursor


def api_row(row_id, collected_at, source="fx_gold"):
    return {"id": row_id, "source": source, "endpoint": "https://example.test/latest",
            "http_status": 200, "payload": {"rates": {"EGP": 48.5}}, "collected_at": collected_at}


def file_row(row_id, path, collected_at, source="official_file"):
    size = path.stat().st_size if path.exists() else 0
    return {"id": row_id, "source": source, "file_name": path.name, "file_path": str(path),
            "sha256": "abc123", "size_bytes": size, "collected_at": collected_at}


def prepare(monkeypatch, tables, hook, run_row=RUN_ROW, runs=None):
    """Configure Azure env vars and replace PostgreSQL/Azure."""
    monkeypatch.setenv("AZURE_STORAGE_ACCOUNT", "testaccount")
    monkeypatch.setenv("AZURE_RAW_CONTAINER", "raw")
    cursor = FakeCursor(run_row, tables, runs=runs)
    monkeypatch.setattr(blob_upload, "_get_hook", lambda: hook)
    monkeypatch.setattr(blob_upload.ops_log, "get_conn", lambda: FakeConn(cursor))
    logged = []
    monkeypatch.setattr(blob_upload.ops_log, "log_quality",
                        lambda *args, **kwargs: logged.append(args))
    return logged     # each call: (run_id, source, check, severity, phase, passed, value, details)


def read_rows(data):
    return [json.loads(line) for line in gzip.decompress(data).decode("utf-8").splitlines()]


def test_upload_is_skipped_without_account(monkeypatch):
    monkeypatch.delenv("AZURE_STORAGE_ACCOUNT", raising=False)
    assert blob_upload.upload_raw("fx_gold", run_id=1) == 0


def test_rows_and_folder_follow_the_run_not_the_clock(monkeypatch):
    """Regression: extraction ends before Cairo midnight, the upload starts after it."""

    def wall_clock_is_forbidden():
        raise AssertionError("upload_raw must not use the date when the task starts")

    tables = {"raw.api_responses": [
        api_row(1, datetime(2026, 12, 5, 6, 0, tzinfo=CAIRO)),    # earlier run of the same day
        api_row(2, LATE),                                         # collected by this run
        api_row(3, datetime(2026, 12, 6, 0, 1, tzinfo=CAIRO)),    # this run, after midnight
    ]}
    hook = FakeHook()
    logged = prepare(monkeypatch, tables, hook)
    monkeypatch.setattr(blob_upload.ops_log, "cairo_today", wall_clock_is_forbidden)

    assert blob_upload.upload_raw("fx_gold", run_id=7) == 1
    name = "fx_gold/2026-12-05/run-7/api_responses.jsonl.gz"
    assert list(hook.store) == [("raw", name)]
    assert [row["id"] for row in read_rows(hook.store[("raw", name)])] == [2, 3]
    assert logged[0][5] is True


def test_azure_path_uploads_tables_and_the_official_file(monkeypatch, tmp_path):
    xls = tmp_path / "cpi--monthly_.xls"
    xls.write_bytes(b"fake-xls-bytes")
    hook = FakeHook()
    logged = prepare(monkeypatch, {"raw.files": [file_row(5, xls, LATE)]}, hook)

    assert blob_upload.upload_raw("official_file", run_id=9) == 2
    prefix = "official_file/2026-12-05/run-9"
    registry = ("raw", f"{prefix}/files.jsonl.gz")
    workbook = ("raw", f"{prefix}/files/cpi--monthly_.xls")
    assert hook.containers == ["raw"]
    assert set(hook.store) == {registry, workbook}
    assert hook.store[workbook] == b"fake-xls-bytes"
    assert read_rows(hook.store[registry])[0]["file_name"] == "cpi--monthly_.xls"
    assert logged[0][2:5] == ("raw_upload", "warning", "pre_load")
    assert logged[0][5] is True and logged[0][6] == 2
    assert prefix in logged[0][7]


def test_missing_official_file_is_reported(monkeypatch, tmp_path):
    ghost = tmp_path / "gone.xls"        # registered in raw.files but not on the volume
    hook = FakeHook()
    logged = prepare(monkeypatch, {"raw.files": [file_row(5, ghost, LATE)]}, hook)

    assert blob_upload.upload_raw("official_file", run_id=9) == 1    # only the registry blob
    assert logged[0][5] is False
    assert "gone.xls" in logged[0][7]


def test_cloud_failure_is_reported_not_raised(monkeypatch):
    hook = FakeHook(fail_create=OSError("network down"))
    logged = prepare(monkeypatch, {"raw.api_responses": [api_row(1, LATE)]}, hook)

    assert blob_upload.upload_raw("fx_gold", run_id=7) == 0
    assert logged[0][2:5] == ("raw_upload", "warning", "pre_load")
    assert logged[0][5] is False
    assert "OSError" in logged[0][7] and "network down" in logged[0][7]
    assert hook.store == {}


def test_unknown_run_is_reported_not_raised(monkeypatch):
    logged = prepare(monkeypatch, {}, FakeHook(), run_row=None)

    assert blob_upload.upload_raw("fx_gold", run_id=99) == 0
    assert logged[0][5] is False and "UploadError" in logged[0][7]


def test_empty_run_is_reported_as_not_passed(monkeypatch):
    logged = prepare(monkeypatch, {}, FakeHook())

    assert blob_upload.upload_raw("fx_gold", run_id=7) == 0
    assert logged[0][5] is False and "no raw rows" in logged[0][7]


def test_a_failing_status_log_does_not_stop_the_pipeline(monkeypatch):
    hook = FakeHook()
    prepare(monkeypatch, {"raw.api_responses": [api_row(1, LATE)]}, hook)

    def database_down(*args, **kwargs):
        raise OSError("database down")

    monkeypatch.setattr(blob_upload.ops_log, "log_quality", database_down)
    assert blob_upload.upload_raw("fx_gold", run_id=7) == 1


def test_programming_errors_are_not_swallowed(monkeypatch):
    hook = FakeHook(fail_create=TypeError("a bug, not a cloud problem"))
    prepare(monkeypatch, {"raw.api_responses": [api_row(1, LATE)]}, hook)

    with pytest.raises(TypeError):
        blob_upload.upload_raw("fx_gold", run_id=7)


def test_gzip_jsonl_roundtrip():
    rows = [{"id": 1, "payload": {"name": "جبنة"}}, {"id": 2, "payload": None}]
    assert read_rows(blob_upload._to_gzip_jsonl(rows)) == rows

def test_retry_older_run_excludes_newer_run_rows(monkeypatch):
    """Retrying upload_raw for an older run excludes rows from later runs."""
    t_run7 = datetime(2026, 12, 5, 6, 0, tzinfo=CAIRO)
    t_other = datetime(2026, 12, 5, 12, 0, tzinfo=CAIRO)
    t_run8 = datetime(2026, 12, 6, 6, 0, tzinfo=CAIRO)
    runs = [
        {"run_id": 7, "source": "fx_gold", "run_date": date(2026, 12, 5),
         "started_at": t_run7},
        {"run_id": 8, "source": "fx_gold", "run_date": date(2026, 12, 6),
         "started_at": t_run8},
        {"run_id": 9, "source": "static_site", "run_date": date(2026, 12, 5),
         "started_at": t_other},
    ]
    tables = {"raw.api_responses": [
        api_row(1, datetime(2026, 12, 5, 6, 1, tzinfo=CAIRO)),
        api_row(2, datetime(2026, 12, 5, 23, 59, tzinfo=CAIRO)),
        api_row(3, t_run8),
        api_row(4, datetime(2026, 12, 6, 6, 1, tzinfo=CAIRO)),
    ]}
    hook = FakeHook()
    logged = prepare(monkeypatch, tables, hook, runs=runs)
    assert blob_upload.upload_raw("fx_gold", run_id=7) == 1
    assert blob_upload.upload_raw("fx_gold", run_id=8) == 1
    blob7 = ("raw", "fx_gold/2026-12-05/run-7/api_responses.jsonl.gz")
    blob8 = ("raw", "fx_gold/2026-12-06/run-8/api_responses.jsonl.gz")
    assert [r["id"] for r in read_rows(hook.store[blob7])] == [1, 2]
    assert [r["id"] for r in read_rows(hook.store[blob8])] == [3, 4]
    assert logged[0][5] is True and logged[1][5] is True
