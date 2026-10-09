"""Deterministic tool steps.

tool_1 – query engine        : execute_candidate, extract_results, compose_answer
tool_2 – knowledge scorer    : score_entries, pick_weakest
tool_3 – knowledge composer  : compose_profiles, attach_feedback, select_above_threshold, merge_into_kb
"""
from __future__ import annotations

import copy
import hashlib
import json
import re
import sqlite3
import time

MAX_ROWS = 500
SAMPLE_VALUES = 6


# ---------------------------------------------------------------- r1 data source
def open_source(path: str, name: str) -> dict:
    """r1: the data source record (path + table list)."""
    con = _connect(path)
    try:
        tables = [r[0] for r in con.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
    finally:
        con.close()
    if not tables:
        raise ValueError("the database has no tables")
    return {"name": name, "path": path, "tables": tables}


def _connect(path: str) -> sqlite3.Connection:
    con = sqlite3.connect(f"file:{path}?mode=ro", uri=True, timeout=5)
    return con


def _q(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


# ---------------------------------------------------------------- P1 tool_3 compose
def compose_profiles(source: dict, tables: list[str]) -> list[dict]:
    """r2* -> r3*: profile each selected table (schema, statistics, sample rows)."""
    con = _connect(source["path"])
    profiles = []
    try:
        for t in tables:
            if t not in source["tables"]:
                raise ValueError(f"unknown table {t}")
            cols = con.execute(f"PRAGMA table_info({_q(t)})").fetchall()
            fks = con.execute(f"PRAGMA foreign_key_list({_q(t)})").fetchall()
            row_count = con.execute(f"SELECT COUNT(*) FROM {_q(t)}").fetchone()[0]
            columns = []
            for c in cols:
                cname, ctype = c[1], c[2]
                distinct, nulls = con.execute(
                    f"SELECT COUNT(DISTINCT {_q(cname)}), SUM({_q(cname)} IS NULL) FROM {_q(t)}").fetchone()
                samples = [r[0] for r in con.execute(
                    f"SELECT {_q(cname)} FROM {_q(t)} WHERE {_q(cname)} IS NOT NULL "
                    f"GROUP BY {_q(cname)} ORDER BY COUNT(*) DESC LIMIT {SAMPLE_VALUES}")]
                col = {"name": cname, "type": ctype or "ANY", "primary_key": bool(c[5]),
                       "distinct": distinct, "nulls": nulls or 0, "samples": samples}
                if (ctype or "").upper() in ("INTEGER", "REAL", "NUMERIC") or ctype == "":
                    mn, mx = con.execute(f"SELECT MIN({_q(cname)}), MAX({_q(cname)}) FROM {_q(t)}").fetchone()
                    col["min"], col["max"] = mn, mx
                columns.append(col)
            sample_rows = [dict(zip([c[1] for c in cols], r))
                           for r in con.execute(f"SELECT * FROM {_q(t)} LIMIT 3")]
            profiles.append({
                "table": t, "row_count": row_count, "columns": columns,
                "foreign_keys": [{"column": f[3], "references": f"{f[2]}.{f[4]}"} for f in fks],
                "sample_rows": sample_rows, "feedback_notes": [], "version": 1,
            })
    finally:
        con.close()
    return profiles


# ---------------------------------------------------------------- P2 tool_1
SQL_BLOCK = re.compile(r"```sql\s*(.*?)```", re.S | re.I)
FORBIDDEN = re.compile(r"\b(insert|update|delete|drop|alter|create|replace|attach|detach|pragma|vacuum)\b", re.I)


def extract_sql(candidate_text: str) -> str:
    m = SQL_BLOCK.search(candidate_text)
    if not m:
        raise ValueError("candidate contains no ```sql block")
    sql = m.group(1).strip().rstrip(";").strip()
    if ";" in sql:
        raise ValueError("only a single statement is allowed")
    if not re.match(r"^(select|with)\b", sql, re.I) or FORBIDDEN.search(sql):
        raise ValueError("only read-only SELECT queries are allowed")
    return sql


def execute_candidate(source: dict, candidate_text: str) -> dict:
    """r9 -> r10: run the SQL written in a candidate (read-only) and keep the executed code."""
    started = time.time()
    try:
        sql = extract_sql(candidate_text)
    except ValueError as e:
        return {"sql": None, "ok": False, "error": str(e), "raw": None}
    con = _connect(source["path"])
    try:
        cur = con.execute(sql)
        cols = [d[0] for d in cur.description or []]
        rows = cur.fetchmany(MAX_ROWS + 1)
        return {"sql": sql, "ok": True, "error": None,
                "raw": {"columns": cols, "rows": [list(r) for r in rows]},
                "ms": round((time.time() - started) * 1000)}
    except sqlite3.Error as e:
        return {"sql": sql, "ok": False, "error": f"SQLite: {e}", "raw": None}
    finally:
        con.close()


def extract_results(executions: list[dict]) -> list[dict]:
    """r10* -> r11*: parse raw execution output into result records."""
    out = []
    for i, ex in enumerate(executions):
        if not ex["ok"]:
            out.append({"candidate": i, "ok": False, "error": ex["error"], "columns": [], "rows": []})
            continue
        rows = ex["raw"]["rows"]
        out.append({"candidate": i, "ok": True, "error": None, "columns": ex["raw"]["columns"],
                    "rows": rows[:MAX_ROWS], "truncated": len(rows) > MAX_ROWS,
                    "signature": _signature(rows[:MAX_ROWS])})
    return out


def _signature(rows: list) -> str:
    norm = sorted(json.dumps([round(v, 4) if isinstance(v, float) else v for v in r], default=str) for r in rows)
    return hashlib.sha1("\n".join(norm).encode()).hexdigest()[:16]


def compose_answer(results: list[dict]) -> dict:
    """r11* -> r12: pick the result most candidates agree on (ties -> earliest candidate)."""
    ok = [r for r in results if r["ok"]]
    if not ok:
        return {"ok": False, "columns": [], "rows": [], "chosen": None, "agreement": 0,
                "candidates": len(results), "error": "; ".join(r["error"] for r in results)}
    groups: dict[str, list[dict]] = {}
    for r in ok:
        groups.setdefault(r["signature"], []).append(r)
    best = max(groups.values(), key=lambda g: (len(g), -g[0]["candidate"]))
    chosen = best[0]
    return {"ok": True, "columns": chosen["columns"], "rows": chosen["rows"],
            "truncated": chosen.get("truncated", False), "chosen": chosen["candidate"],
            "agreement": len(best), "candidates": len(results), "error": None}


# ---------------------------------------------------------------- P3 tool_2
def score_entries(entry_ids: list[str], kb: list[dict], usage: dict) -> list[dict]:
    """r13* -> r14*: quality score in [0,1] from usage feedback and specificity.

    score = (good + 1) / (good + bad + 2)   (Laplace-smoothed approval)
            * 0.8 + 0.2 * min(1, len(content)/240)   (thin entries score lower)
            - 0.1 if no sql_hint and kind in (metric, join)
    """
    by_id = {e["id"]: e for e in kb}
    scores = []
    for eid in entry_ids:
        e = by_id.get(eid)
        if not e:
            continue
        u = usage.get(eid, {"uses": 0, "good": 0, "bad": 0})
        approval = (u["good"] + 1) / (u["good"] + u["bad"] + 2)
        richness = min(1.0, len(e.get("content", "")) / 240)
        s = approval * 0.8 + 0.2 * richness
        if e.get("kind") in ("metric", "join") and not e.get("sql_hint"):
            s -= 0.1
        scores.append({"entry_id": eid, "score": round(max(0.0, min(1.0, s)), 3),
                       "uses": u["uses"], "good": u["good"], "bad": u["bad"]})
    return scores


def pick_weakest(scores: list[dict]) -> dict | None:
    """r14* -> r15: the selected entry with the lowest score."""
    if not scores:
        return None
    w = min(scores, key=lambda s: (s["score"], -s["uses"]))
    return {"entry_id": w["entry_id"], "score": w["score"]}


# ---------------------------------------------------------------- P5 tool_3
def attach_feedback(profiles: list[dict], run: dict, feedback: dict) -> list[dict]:
    """r21 + r6 + r9* + r3* -> r3_2*: fold the human's judgement into the profiles of tables used."""
    used = {m["table"] for m in run.get("r7", [])}
    chosen = run.get("r12", {}).get("chosen")
    sql = None
    if chosen is not None and run.get("r10"):
        sql = run["r10"][chosen].get("sql")
    note = {
        "at": time.time(), "question": run["r6"]["question"], "verdict": feedback["verdict"],
        "comment": feedback.get("comment", ""), "expected": feedback.get("expected", ""), "sql": sql,
    }
    out = copy.deepcopy(profiles)
    for p in out:
        if p["table"] in used:
            p["feedback_notes"] = (p.get("feedback_notes") or []) + [note]
            p["version"] = p.get("version", 1) + 1
    return out


def select_above_threshold(scored: list[dict], threshold: float = 0.7) -> list[int]:
    """r23* -> r24*: indices of candidate entries whose model score passes the threshold."""
    return [s["index"] for s in scored if s["score"] >= threshold]


def merge_into_kb(kb: list[dict], new_entries: list[dict]) -> list[dict]:
    """r4* + selected r22* -> r4*: append entries, skipping near-duplicate titles."""
    out = copy.deepcopy(kb)
    titles = {e["title"].strip().lower() for e in out}
    for e in new_entries:
        if e["title"].strip().lower() in titles:
            continue
        titles.add(e["title"].strip().lower())
        out.append(e)
    return out
