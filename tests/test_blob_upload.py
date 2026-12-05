import gzip
import json

from src.common import blob_upload


def test_upload_is_skipped_without_account(monkeypatch):
    monkeypatch.delenv("AZURE_STORAGE_ACCOUNT", raising=False)
    assert blob_upload.upload_raw("fx_gold", run_id=1) == 0


def test_cloud_failure_is_logged_not_raised(monkeypatch):
    monkeypatch.setenv("AZURE_STORAGE_ACCOUNT", "testaccount")
    logged = []

    def boom(*args):
        raise RuntimeError("cloud down")

    monkeypatch.setattr(blob_upload, "_upload", boom)
    monkeypatch.setattr(blob_upload.ops_log, "log_quality",
                        lambda *args, **kwargs: logged.append(args))
    assert blob_upload.upload_raw("fx_gold", run_id=5) == 0
    assert logged[0][2] == "raw_upload"      # check_name
    assert logged[0][5] is False             # passed


def test_success_is_logged_as_passed(monkeypatch):
    monkeypatch.setenv("AZURE_STORAGE_ACCOUNT", "testaccount")
    logged = []
    monkeypatch.setattr(blob_upload, "_upload", lambda *args: 2)
    monkeypatch.setattr(blob_upload.ops_log, "log_quality",
                        lambda *args, **kwargs: logged.append(args))
    assert blob_upload.upload_raw("static_site", run_id=6) == 2
    assert logged[0][5] is True


def test_gzip_jsonl_roundtrip():
    rows = [{"id": 1, "payload": {"name": "جبنة"}}, {"id": 2, "payload": None}]
    lines = gzip.decompress(blob_upload._to_gzip_jsonl(rows)).decode("utf-8").splitlines()
    assert [json.loads(line) for line in lines] == rows