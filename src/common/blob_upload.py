"""Offsite copy of the raw layer to Azure Blob Storage (R4).

Blob layout (container AZURE_RAW_CONTAINER, default "raw"):
    <source>/<YYYY-MM-DD>/<table>.jsonl.gz     rows collected on that Cairo day
    <source>/<YYYY-MM-DD>/files/<file_name>    the official file itself (raw.files rows)

Same source + same day = same blob names (overwrite), so running a DAG twice is
idempotent, like the load SQL. The step is OPTIONAL (skipped when
AZURE_STORAGE_ACCOUNT is not set) and NEVER raises: the raw rows are already safe
in PostgreSQL, so a cloud problem is logged as a warning in ops.quality_results
and must not stop the pipeline.
"""

import gzip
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


def _rows(cur, table, columns, source, day):
    cur.execute(
        f"SELECT {', '.join(columns)} FROM {table} "
        "WHERE source = %s AND (collected_at AT TIME ZONE 'Africa/Cairo')::date = %s "
        "ORDER BY id",
        (source, day),
    )
    return [dict(zip(columns, row)) for row in cur.fetchall()]


def _to_gzip_jsonl(rows):
    text = "\n".join(json.dumps(r, default=str, ensure_ascii=False) for r in rows)
    return gzip.compress(text.encode("utf-8"))


def _upload_files(client, container, source, day, rows):
    """Upload the physical official file(s) that raw.files points to."""
    count = 0
    for row in rows:
        path = Path(row["file_path"])
        if not path.is_file():
            log.warning("raw file not found, not uploaded: %s", path)
            continue
        name = f"{source}/{day}/files/{row['file_name']}"
        with path.open("rb") as handle:
            client.get_blob_client(container, name).upload_blob(handle, overwrite=True)
        count += 1
    return count


def _upload(source, container, day):
    # imported here so unit tests and parsers work without the Azure provider
    from airflow.providers.microsoft.azure.hooks.wasb import WasbHook

    hook = WasbHook()                    # connection id: wasb_default
    hook.create_container(container)     # private; nothing happens if it already exists
    client = hook.get_conn()
    written = 0
    with ops_log.get_conn() as conn, conn.cursor() as cur:
        for table, columns in RAW_TABLES.items():
            rows = _rows(cur, table, columns, source, day)
            if not rows:
                continue
            name = f"{source}/{day}/{table.split('.')[1]}.jsonl.gz"
            client.get_blob_client(container, name).upload_blob(
                _to_gzip_jsonl(rows), overwrite=True)
            written += 1
            if table == "raw.files":
                written += _upload_files(client, container, source, day, rows)
    return written


def _log_result(run_id, source, passed, blobs, details):
    try:
        ops_log.log_quality(run_id, source, "raw_upload", "warning", "pre_load",
                            passed, blobs, details)
    except Exception:
        log.warning("could not log the raw_upload result", exc_info=True)


def upload_raw(source, run_id=None, day=None):
    """Copy today's raw rows of one source to Azure. Returns the number of blobs written."""
    if not os.getenv("AZURE_STORAGE_ACCOUNT"):
        log.info("Raw upload skipped: AZURE_STORAGE_ACCOUNT is not set")
        return 0
    container = os.getenv("AZURE_RAW_CONTAINER", "raw")
    day = day or ops_log.cairo_today()
    try:
        blobs = _upload(source, container, day)
    except Exception as exc:             # a cloud problem must never fail the pipeline
        log.warning("Raw upload failed for %s: %s", source, exc)
        _log_result(run_id, source, False, 0, f"{type(exc).__name__}: {str(exc)[:300]}")
        return 0
    if blobs:
        details = f"{blobs} blob(s) in {container}/{source}/{day}"
    else:
        details = f"no raw rows found for {source} on {day}"
    _log_result(run_id, source, blobs > 0, blobs, details)
    return blobs