"""Offsite copy of the raw layer to Azure Blob Storage (R4).

Blob layout (container AZURE_RAW_CONTAINER, default "raw"):
    <source>/<run_date>/run-<run_id>/<table>.jsonl.gz    raw rows collected during this run
    <source>/<run_date>/run-<run_id>/files/<file_name>   the official file itself (raw.files)

Which rows are uploaded and which folder they go to come from the pipeline run
(ops.pipeline_runs: run_date, started_at, bounded by the next same-source run),
never from the clock when this task
starts. A run that crosses Cairo midnight therefore uploads exactly what it
collected. A task retry rewrites the same blobs (overwrite), so it is idempotent.

The step is OPTIONAL (skipped when AZURE_STORAGE_ACCOUNT is not set). Cloud, network,
database and configuration problems never fail the pipeline: the raw rows are already
safe in PostgreSQL, so they are logged as a "raw_upload" warning in ops.quality_results.
Programming errors are NOT swallowed: a bug stays visible as a failed task.
"""

import contextlib
import gzip
import importlib
import json
import logging
import os
from pathlib import Path

from src.common import ops_log

log = logging.getLogger(__name__)

RAW_TABLES = {
    "raw.api_responses": ("id", "source", "endpoint", "http_status", "payload", "collected_at"),
    "raw.html_pages": ("id", "source", "url", "http_status", "html", "collected_at"),
    "raw.files": ("id", "source", "file_name", "file_path", "sha256", "size_bytes", "collected_at"),
}


class UploadError(Exception):
    """The raw rows of the run cannot be selected (no run_id, or unknown run)."""


def _expected_errors():
    """Failures that must not stop the pipeline: cloud, network, database, configuration.

    The tuple is narrow on purpose (ruff BLE001): TypeError, AttributeError and other
    programming errors are not in it, so they are not hidden.
    """
    errors = [OSError, ValueError, ImportError, UploadError]
    for module_name, class_name in (
        ("azure.core.exceptions", "AzureError"),
        ("airflow.exceptions", "AirflowException"),
        ("psycopg2", "Error"),
    ):
        with contextlib.suppress(ImportError):    # that library is not installed here
            errors.append(getattr(importlib.import_module(module_name), class_name))
    return tuple(errors)


def _get_hook():
    # imported here so unit tests and parsers work without the Azure provider
    from airflow.providers.microsoft.azure.hooks.wasb import WasbHook

    return WasbHook()                      # connection id: wasb_default


def _run_window(cur, run_id):
    """Cairo date, start time, and next same-source run start (if any) for this run."""
    if run_id is None:
        raise UploadError("run_id is required to select the raw rows of this run")
    cur.execute(
        "SELECT r.run_date, r.started_at, "
        "(SELECT MIN(n.started_at) FROM ops.pipeline_runs n "
        "WHERE n.source = r.source AND n.started_at > r.started_at) "
        "FROM ops.pipeline_runs r WHERE r.run_id = %s",
        (run_id,),
    )
    row = cur.fetchone()
    if row is None:
        raise UploadError(f"run_id {run_id} not found in ops.pipeline_runs")
    return row


def _rows(cur, table, columns, source, started_at, ended_at=None):
    if ended_at is None:
        cur.execute(
            f"SELECT {', '.join(columns)} FROM {table} "
            "WHERE source = %s AND collected_at >= %s ORDER BY id",
            (source, started_at),
        )
    else:
        cur.execute(
            f"SELECT {', '.join(columns)} FROM {table} "
            "WHERE source = %s AND collected_at >= %s AND collected_at < %s "
            "ORDER BY id",
            (source, started_at, ended_at),
        )
    return [dict(zip(columns, row)) for row in cur.fetchall()]


def _to_gzip_jsonl(rows):
    text = "\n".join(json.dumps(r, default=str, ensure_ascii=False) for r in rows)
    return gzip.compress(text.encode("utf-8"))


def _collect(source, run_id):
    """Read the raw rows this run collected.

    Returns (prefix, uploads, files): uploads = [(blob_name, gzip_bytes)] and
    files = [(blob_name, local_path)] for the official files registered in raw.files.
    """
    uploads, files = [], []
    with ops_log.get_conn() as conn, conn.cursor() as cur:
        run_date, started_at, ended_at = _run_window(cur, run_id)
        prefix = f"{source}/{run_date}/run-{run_id}"
        for table, columns in RAW_TABLES.items():
            rows = _rows(cur, table, columns, source, started_at, ended_at)
            if not rows:
                continue
            uploads.append((f"{prefix}/{table.split('.')[1]}.jsonl.gz", _to_gzip_jsonl(rows)))
            if table == "raw.files":
                files.extend(
                    (f"{prefix}/files/{r['file_name']}", Path(r["file_path"])) for r in rows
                )
    return prefix, uploads, files


def _send(container, uploads, files):
    """Write the blobs. Returns (number of blobs written, names of missing local files)."""
    hook = _get_hook()
    hook.create_container(container)       # private; nothing happens if it already exists
    client = hook.get_conn()
    written, missing = 0, []
    for name, data in uploads:
        client.get_blob_client(container, name).upload_blob(data, overwrite=True)
        written += 1
    for name, path in files:
        if not path.is_file():
            log.warning("raw file not found, not uploaded: %s", path)
            missing.append(path.name)
            continue
        with path.open("rb") as handle:
            client.get_blob_client(container, name).upload_blob(handle, overwrite=True)
        written += 1
    return written, missing


def _log_result(run_id, source, passed, blobs, details):
    try:
        ops_log.log_quality(run_id, source, "raw_upload", "warning", "pre_load",
                            passed, blobs, details)
    except _expected_errors():
        log.warning("could not log the raw_upload result", exc_info=True)


def upload_raw(source, run_id=None):
    """Copy the raw rows collected by one pipeline run. Returns the number of blobs written."""
    if not os.getenv("AZURE_STORAGE_ACCOUNT"):
        log.info("Raw upload skipped: AZURE_STORAGE_ACCOUNT is not set")
        return 0
    container = os.getenv("AZURE_RAW_CONTAINER", "raw")
    try:
        prefix, uploads, files = _collect(source, run_id)
        blobs, missing = _send(container, uploads, files)
    except _expected_errors() as exc:      # a cloud problem must never fail the pipeline
        log.warning("Raw upload failed for %s: %s", source, exc)
        _log_result(run_id, source, False, 0, f"{type(exc).__name__}: {str(exc)[:300]}")
        return 0
    if blobs:
        details = f"{blobs} blob(s) in {container}/{prefix}"
    else:
        details = f"no raw rows found for run {run_id} ({source})"
    if missing:
        details += f"; local file(s) not found: {', '.join(missing)}"
    _log_result(run_id, source, blobs > 0 and not missing, blobs, details)
    return blobs