"""hello_dag is a SAMPLE DAG: manual runs only, never scheduled automatically.

Regression tests (Phase 4, task P4-7). They run inside the Airflow image
(CI `airflow-tests` job) and skip cleanly in environments without Airflow,
following the same convention as tests/test_captcha_retry.py.
"""
import pytest

pytest.importorskip("airflow", reason="DAG tests need Airflow")

from dags.hello_dag import dag as hello_dag


def test_hello_dag_imports_and_is_never_scheduled():
    """The sample DAG imports cleanly and has no automatic schedule."""
    assert hello_dag.dag_id == "hello_dag"
    # Airflow 2.11 exposes the schedule via schedule_interval; None means the
    # DAG is manual-only (UI/CLI trigger) and never runs on a timetable.
    assert hello_dag.schedule_interval is None
    assert hello_dag.catchup is False


def test_hello_dag_keeps_extract_and_load_tasks():
    task_ids = {task.task_id for task in hello_dag.tasks}
    assert task_ids == {"extract", "load"}


def test_hello_dag_dependency_extract_then_load():
    extract = hello_dag.get_task("extract")
    load = hello_dag.get_task("load")
    assert load.upstream_task_ids == {"extract"}
    assert extract.downstream_task_ids == {"load"}


def test_hello_dag_keeps_sample_identity_and_defaults():
    """Everything except the schedule stays exactly as before."""
    assert hello_dag.tags == ["test"]
    assert hello_dag.start_date is not None
    assert hello_dag.default_args["retries"] == 3
