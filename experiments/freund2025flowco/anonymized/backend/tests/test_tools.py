"""Tests for the deterministic tool steps (tool_1 execute, tool_1 select, tool_2 execute)."""
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import processes as P  # noqa: E402
import runner  # noqa: E402
from state import Project  # noqa: E402

SAMPLE = os.path.join(os.path.dirname(__file__), "..", "..", "sample_data", "sales.csv")


def project():
    p = Project()
    p.set_dataset("sales.csv", open(SAMPLE, "rb").read())
    g = {
        "nodes": [
            {"id": "clean", "label": "clean", "code": "def run(inputs, df):\n    return df.dropna()"},
            {"id": "agg", "label": "agg", "code": "def run(inputs, df):\n    d = inputs['clean'].groupby('region').revenue.sum().reset_index()\n    fig, ax = plt.subplots(); ax.bar(d.region, d.revenue)\n    return d"},
            {"id": "bad", "label": "bad", "code": "def run(inputs, df):\n    return inputs['clean']['nope']"},
            {"id": "after_bad", "label": "after", "code": "def run(inputs, df):\n    return 1"},
        ],
        "edges": [{"source": "clean", "target": "agg"}, {"source": "clean", "target": "bad"}, {"source": "bad", "target": "after_bad"}],
    }
    P.p1_compose(p, g)
    return p


def test_topo_order_rejects_cycles():
    g = {"nodes": [{"id": "a"}, {"id": "b"}], "edges": [{"source": "a", "target": "b"}, {"source": "b", "target": "a"}]}
    with pytest.raises(runner.GraphError):
        runner.topo_order(g)


def test_pipeline_execution_records_outputs_errors_and_charts():
    p = project()
    res = P.p2_execute(p)
    st = {r["node"]: r["status"] for r in res["nodes"]}
    assert st == {"clean": "ok", "agg": "ok", "bad": "error", "after_bad": "skipped"}
    assert len(res["charts"]) == 1 and res["errors"][0]["node"] == "bad"
    agg = next(r for r in res["nodes"] if r["node"] == "agg")
    assert agg["output"]["kind"] == "table" and agg["output"]["shape"][0] == 4


def test_query_tests_and_probes_run_against_outputs():
    p = project()
    P.p2_execute(p)
    q = runner.run_query(p, "result = outputs['agg'].revenue.sum()")
    assert q["status"] == "ok" and q["result"]["kind"] == "value"
    t = runner.run_tests(p, [{"id": "t1", "code": "def test(outputs, df):\n    assert len(outputs['agg']) == 5, 'n'"}])
    assert t["tests"][0]["status"] == "fail"
    pr = runner.run_probes(p, [{"id": "p1", "code": "def probe(pipeline, df, outputs):\n    o = pipeline(df.head(50))\n    return {'verdict': 'robust', 'metrics': {'n': len(o['clean'])}}"}])
    assert pr["probes"][0]["verdict"] == "robust"


def test_apply_ops_is_deterministic_and_keeps_dag():
    g = {"nodes": [{"id": "a", "label": "A", "x": 0, "y": 0}], "edges": []}
    ops = [
        {"op": "add_node", "id": "b", "label": "B", "spec": "s"},
        {"op": "add_edge", "source": "a", "target": "b"},
        {"op": "add_edge", "source": "b", "target": "a"},
        {"op": "rename_node", "id": "a", "label": "Alpha"},
        {"op": "remove_node", "id": "zzz"},
    ]
    g2, log = P.p5_apply_ops(g, ops)
    assert [n["id"] for n in g2["nodes"]] == ["a", "b"]
    assert g2["edges"] == [{"source": "a", "target": "b"}]
    assert "cycle" in log[2] and g2["nodes"][0]["label"] == "Alpha"
    assert g["nodes"][0]["label"] == "A"  # input not mutated


def test_check_code_requires_function():
    assert P.check_code("```python\ndef run(inputs, df):\n    return 1\n```", "run").startswith("def run")
    with pytest.raises(ValueError):
        P.check_code("x = 1", "run")
    with pytest.raises(SyntaxError):
        P.check_code("def run(:", "run")


def test_repair_strategy_is_categorical():
    p = project()
    with pytest.raises(ValueError):
        P.p7_repair(p, "anything")
