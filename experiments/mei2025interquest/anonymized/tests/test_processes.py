"""End-to-end walk through processes 1–5 with the fake model provider (no network)."""
import os
import sys
import tempfile
import time
import unittest

TMP = tempfile.mkdtemp()
os.environ["DATA_DIR"] = TMP
os.environ["LLM_PROVIDER"] = "fake"
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import llm, pipeline, seed, store, tools  # noqa: E402

SQL = "Revenue per region.\n```sql\nSELECT c.region_code, SUM(oi.qty*oi.unit_price_cents)/100.0 AS revenue FROM orders o JOIN customers c ON c.id=o.customer_id JOIN order_items oi ON oi.order_id=o.id GROUP BY 1\n```"
ENTRY = {"kind": "column", "title": "Prices in cents", "content": "unit_price_cents is in cents; divide by 100.", "tables": ["order_items", "nope"], "sql_hint": "unit_price_cents/100.0"}


def first_id(prompt):
    import re
    return re.search(r"\[(k_[0-9a-f]+)\]", prompt).group(1)


llm.FAKE_HANDLERS.update({
    "generate_knowledge": lambda p, s: {"entries": [ENTRY, {**ENTRY, "kind": "join", "title": "orders-customers", "sql_hint": ""}]},
    "translate_intent": lambda p, s: {"summary": "revenue by region", "metrics": ["revenue"], "dimensions": ["region"], "filters": [], "time_range": "", "expected_output": "one row per region"},
    "match_tables": lambda p, s: {"matches": [{"table": t, "relevance": 0.9, "reason": "x"} for t in ("orders", "customers", "order_items")] + [{"table": "ghost", "relevance": 1, "reason": "invented"}]},
    "match_feedback": lambda p, s: {"matches": [{"table": "orders", "relevance": 0.8, "reason": "x"}]},
    "select_knowledge": lambda p, s: {"selected": [{"entry_id": first_id(p), "reason": "units"}, {"entry_id": "k_missing", "reason": "bad"}]},
    "select_relevant_knowledge": lambda p, s: {"selected": [{"entry_id": first_id(p), "reason": "units"}]},
    "generate_candidates": lambda p, s: {"candidates": [SQL, SQL, "no sql here", "Bad\n```sql\nDROP TABLE orders\n```"]},
    "critique_entry": lambda p, s: {"entry_id": "whatever", "issues": ["vague"], "instructions": "be precise"},
    "draft_revision": lambda p, s: {**ENTRY, "content": "unit_price_cents holds cents; revenue = qty*unit_price_cents*(1-discount_pct)/100."},
    "apply_revision": lambda p, s: {"updated_entries": []},
    "draft_new_entry": lambda p, s: {"kind": "rule", "title": "Exclude cancelled", "content": "status C = cancelled", "tables": ["orders"], "sql_hint": "status <> 'C'"},
    "expand_entry": lambda p, s: {"entries": [{"kind": "rule", "title": "Exclude cancelled orders", "content": "status C cancelled, R returned", "tables": ["orders"], "sql_hint": "status NOT IN ('C','R')"}]},
    "revise_from_feedback": lambda p, s: {"updated_entries": [{"id": first_id(p), **ENTRY, "content": "updated from feedback"}]},
    "generate_learned_entries": lambda p, s: {"entries": [{"kind": "rule", "title": "Exclude test accounts", "content": "is_test=1 rows are fake", "tables": ["customers"], "sql_hint": "is_test = 0"}, {"kind": "rule", "title": "Weak", "content": "meh", "tables": [], "sql_hint": ""}]},
    "score_candidates": lambda p, s: {"scores": [{"index": 0, "score": 0.9, "reason": "good"}, {"index": 1, "score": 0.2, "reason": "vague"}]},
})


def wait(job):
    for _ in range(200):
        if job.status != "running":
            break
        time.sleep(0.02)
    if job.status != "done":
        raise AssertionError(f"job failed: {job.error} {job.steps}")
    return job.result


class Processes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        path = os.path.join(TMP, "sample.db")
        seed.build(path)
        store.load()
        store.state["source"] = tools.open_source(path, "sample")

    def test_all(self):
        # P1
        res = wait(pipeline.run_p1(["orders", "customers", "order_items", "products", "regions"]))
        self.assertEqual(res["entries"], 2)
        self.assertEqual(store.state["kb"][0]["tables"], ["order_items"])  # unknown table removed
        self.assertEqual(len(store.state["profiles"]), 5)
        # P2
        run_id = wait(pipeline.run_p2("revenue by region?"))["run_id"]
        run = store.state["runs"][run_id]
        self.assertNotIn("ghost", [m["table"] for m in run["r7"]])
        self.assertEqual(len(run["r8"]), 1)
        self.assertEqual(len(run["r9"]), 3)  # the candidate without SQL is dropped
        self.assertFalse(run["r10"][2]["ok"])  # DROP refused
        self.assertTrue(run["r12"]["ok"])
        self.assertEqual(run["r12"]["agreement"], 2)
        self.assertEqual(len(run["r12"]["rows"]), 4)
        # P3
        r = wait(pipeline.run_p3_start(run_id))
        self.assertEqual(r["r17"]["id"], r["r15"]["entry_id"])
        draft = {**r["r17"], "content": "human edited"}
        wait(pipeline.run_p3_finish(draft))
        self.assertEqual(store.kb_by_id()[draft["id"]]["content"], "human edited")
        # P4
        r = wait(pipeline.run_p4_start(run_id))
        before = len(store.state["kb"])
        wait(pipeline.run_p4_finish({**r["r19"], "id": None}))
        self.assertEqual(len(store.state["kb"]), before + 1)
        # P5
        n_versions = len(store.state["kb_versions"])
        p5 = wait(pipeline.run_p5(run_id, {"verdict": "incorrect", "comment": "exclude test accounts"}))
        self.assertEqual(p5["r24"], [0])
        titles = [e["title"] for e in store.state["kb"]]
        self.assertIn("Exclude test accounts", titles)
        self.assertNotIn("Weak", titles)
        self.assertEqual(len(store.state["kb_versions"]), n_versions + 2)
        orders = next(p for p in store.state["profiles"] if p["table"] == "orders")
        self.assertEqual(orders["feedback_notes"][-1]["verdict"], "incorrect")
        self.assertEqual(store.state["usage"][run["r8"][0]["entry_id"]]["bad"], 1)
        # revert keeps history
        store.revert_kb(1)
        self.assertEqual(len(store.state["kb"]), 2)


class Tools(unittest.TestCase):
    def test_extract_sql_guards(self):
        with self.assertRaises(ValueError):
            tools.extract_sql("```sql\nSELECT 1; DELETE FROM x\n```")
        self.assertEqual(tools.extract_sql("x\n```sql\nWITH a AS (SELECT 1) SELECT * FROM a;\n```"), "WITH a AS (SELECT 1) SELECT * FROM a")

    def test_scores(self):
        kb = [{"id": "a", "kind": "metric", "content": "x", "sql_hint": ""}, {"id": "b", "kind": "rule", "content": "y" * 300, "sql_hint": ""}]
        s = tools.score_entries(["a", "b"], kb, {"a": {"uses": 3, "good": 0, "bad": 3}})
        self.assertEqual(tools.pick_weakest(s)["entry_id"], "a")


if __name__ == "__main__":
    unittest.main()
