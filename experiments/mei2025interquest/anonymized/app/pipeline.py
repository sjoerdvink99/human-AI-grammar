"""Model steps (one prompt per operation) and the orchestration of processes 1–5.

Every model step goes through llm.call_model(role, op, prompt, schema).
Each prompt is built only from the representations in the state that precedes the step.
"""
from __future__ import annotations

import copy
import json
import time

from . import jobs, store, tools
from .llm import ModelError, call_model

KINDS = ["table", "column", "metric", "join", "rule", "glossary"]

ENTRY_SCHEMA = {
    "type": "object",
    "properties": {
        "kind": {"type": "string", "enum": KINDS},
        "title": {"type": "string"},
        "content": {"type": "string"},
        "tables": {"type": "array", "items": {"type": "string"}},
        "sql_hint": {"type": "string"},
    },
    "required": ["kind", "title", "content", "tables", "sql_hint"],
}
ENTRY_WITH_ID = {**ENTRY_SCHEMA, "properties": {"id": {"type": "string"}, **ENTRY_SCHEMA["properties"]},
                 "required": ["id"] + ENTRY_SCHEMA["required"]}


def _obj(props: dict, required: list[str] | None = None) -> dict:
    return {"type": "object", "properties": props, "required": required or list(props)}


def _arr(items: dict) -> dict:
    return {"type": "array", "items": items}


# ------------------------------------------------------------------ text renderings for prompts
def profiles_text(profiles: list[dict], full: bool = True) -> str:
    parts = []
    for p in profiles:
        lines = [f"TABLE {p['table']} ({p['row_count']} rows)"]
        for c in p["columns"]:
            extra = ""
            if full:
                rng = f" range {c.get('min')}..{c.get('max')}" if "min" in c else ""
                extra = f" distinct={c['distinct']} nulls={c['nulls']}{rng} top values={json.dumps(c['samples'], default=str)}"
            lines.append(f"  - {c['name']} {c['type']}{' PK' if c.get('primary_key') else ''}{extra}")
        for fk in p.get("foreign_keys", []):
            lines.append(f"  FK {fk['column']} -> {fk['references']}")
        if full and p.get("feedback_notes"):
            lines.append("  Feedback from users on questions that used this table:")
            for n in p["feedback_notes"][-5:]:
                lines.append(f"    * [{n['verdict']}] Q: {n['question']} | comment: {n.get('comment') or '-'}"
                             f" | expected: {n.get('expected') or '-'} | SQL used: {n.get('sql') or '-'}")
        parts.append("\n".join(lines))
    return "\n\n".join(parts)


def kb_text(entries: list[dict]) -> str:
    if not entries:
        return "(knowledge base is empty)"
    return "\n".join(
        f"[{e['id']}] ({e['kind']}; tables: {', '.join(e['tables']) or '-'}) {e['title']}: {e['content']}"
        + (f" | SQL hint: {e['sql_hint']}" if e.get("sql_hint") else "") for e in entries)


def entry_text(e: dict) -> str:
    return json.dumps({k: e.get(k) for k in ("id", "kind", "title", "content", "tables", "sql_hint")}, indent=1)


# ------------------------------------------------------------------ validation of generated entries
def validate_entry(raw: dict, known_tables: set[str], origin: str, keep_id: str | None = None) -> dict:
    """Enforce the r4 record shape where it is produced, not only in the prompt."""
    kind = raw.get("kind") if raw.get("kind") in KINDS else "rule"
    title = str(raw.get("title", "")).strip()[:120]
    content = str(raw.get("content", "")).strip()
    if not title or not content:
        raise ModelError("knowledge entry without title or content")
    tables = [t for t in raw.get("tables", []) if t in known_tables]
    sql_hint = str(raw.get("sql_hint") or "").strip()
    if sql_hint and tools.FORBIDDEN.search(sql_hint):
        sql_hint = ""
    return {"id": keep_id or store.new_id("k"), "kind": kind, "title": title, "content": content,
            "tables": tables, "sql_hint": sql_hint, "origin": origin, "updated_at": time.time()}


def _known_tables() -> set[str]:
    return {p["table"] for p in store.state["profiles"]}


# ================================================================== PROCESS 1
def generate_knowledge(profiles: list[dict]) -> list[dict]:
    """[model_1 generate]~  r3* -> r3* + r4*"""
    prompt = f"""Write the initial knowledge base for a natural-language question answering system over this SQLite database.

Table profiles:
{profiles_text(profiles)}

Produce 8-16 knowledge entries a SQL analyst would need to answer business questions correctly:
- kind "table": what one row of a table represents
- kind "column": meaning, units, encodings or codes of non-obvious columns (e.g. cents vs dollars, status codes)
- kind "join": how tables relate, with the join condition in sql_hint
- kind "metric": definition of a likely business metric with a SQLite expression in sql_hint
- kind "rule": data caveats (filters to apply, test rows, nulls)
- kind "glossary": business terms mapped to columns/values
Use only tables and columns that exist above. "tables" lists the tables an entry concerns. sql_hint may be "".
Return JSON {{"entries": [...]}}."""
    out = call_model("model_1", "generate_knowledge", prompt, _obj({"entries": _arr(ENTRY_SCHEMA)}))
    known = {p["table"] for p in profiles}
    entries = []
    for raw in out["entries"]:
        try:
            entries.append(validate_entry(raw, known, "P1 model_1 generate"))
        except ModelError:
            continue
    if not entries:
        raise ModelError("model produced no valid knowledge entries")
    return entries


def run_p1(tables: list[str]) -> jobs.Job:
    source = store.state["source"]
    if not source:
        raise ValueError("connect a data source first")
    if not tables:
        raise ValueError("select at least one table")

    def body(job: jobs.Job):
        with store.lock:
            store.state["selected"] = list(tables)  # r2*
        profiles = job.step("compose", lambda: tools.compose_profiles(source, tables))
        with store.lock:
            store.state["profiles"] = profiles
            store.state["profiles_version"] = 1
            store.save()
        entries = job.step("generate", lambda: generate_knowledge(profiles))
        version = store.commit_kb(entries, "P1 model_1 generate", f"initial knowledge for {len(tables)} tables")
        return {"kb_version": version, "entries": len(entries)}

    return jobs.start("P1", [("compose", "[tool_3 compose] r2* → r3* table profiles"),
                             ("generate", "[model_1 generate]~ r3* → r4* knowledge")], body)


# ================================================================== PROCESS 2
INTENT_SCHEMA = _obj({
    "summary": {"type": "string"},
    "metrics": _arr({"type": "string"}),
    "dimensions": _arr({"type": "string"}),
    "filters": _arr({"type": "string"}),
    "time_range": {"type": "string"},
    "expected_output": {"type": "string"},
})


def translate_intent(question: str, profiles: list[dict], kb: list[dict]) -> dict:
    """[model_1 translate]  r5 + r3* + r4* -> r6"""
    prompt = f"""Translate the user's question into a structured analysis request.

Question: {question}

Available tables (schema only):
{profiles_text(profiles, full=False)}

Knowledge base:
{kb_text(kb)}

Return JSON with: summary (one sentence restating precisely what is asked), metrics (quantities to compute,
using knowledge-base definitions where one applies), dimensions (group-by attributes), filters (conditions),
time_range ("" if none), expected_output (shape of the answer table, e.g. "one row per region with total revenue")."""
    out = call_model("model_1", "translate_intent", prompt, INTENT_SCHEMA)
    return {"question": question, **{k: out[k] for k in INTENT_SCHEMA["properties"]}}


def intent_text(r6: dict) -> str:
    return json.dumps(r6, indent=1)


def match_tables(request_text: str, profiles: list[dict], op: str = "match_tables") -> list[dict]:
    """[model_2 match]  request + r3* -> r7* (selection into the profiles)"""
    prompt = f"""Which tables are needed for this request? Include tables needed only for joins.

Request:
{request_text}

Tables:
{profiles_text(profiles, full=False)}

Return JSON {{"matches": [{{"table", "relevance" (0-1), "reason"}}]}} covering every table."""
    out = call_model("model_2", op, prompt, _obj({"matches": _arr(_obj({
        "table": {"type": "string"}, "relevance": {"type": "number"}, "reason": {"type": "string"}}))}))
    known = {p["table"] for p in profiles}
    matches = [m for m in out["matches"] if m.get("table") in known]
    matches.sort(key=lambda m: -float(m.get("relevance", 0)))
    picked = [m for m in matches if float(m.get("relevance", 0)) >= 0.4]
    if not picked and matches:
        picked = matches[:1]
    if not picked:
        raise ModelError("matcher returned no known tables")
    seen, uniq = set(), []
    for m in picked:
        if m["table"] not in seen:
            seen.add(m["table"])
            uniq.append({"table": m["table"], "relevance": round(float(m["relevance"]), 2), "reason": m["reason"]})
    return uniq


def select_knowledge(r6: dict, r7: list[dict], kb: list[dict], op: str = "select_knowledge") -> list[dict]:
    """[model_1 select]  r6 + r7* (+ r4*) -> r8* / r13* (selection into the knowledge base)"""
    tables_line = ", ".join(m["table"] for m in r7) if r7 else "(any)"
    prompt = f"""Select the knowledge-base entries that matter for answering this request correctly.

Request:
{intent_text(r6)}

Relevant tables: {tables_line}

Knowledge base:
{kb_text(kb)}

Return JSON {{"selected": [{{"entry_id", "reason"}}]}} with only entries that change how the SQL should be
written or interpreted (definitions, encodings, joins, caveats). It may be empty."""
    out = call_model("model_1", op, prompt, _obj({"selected": _arr(_obj({
        "entry_id": {"type": "string"}, "reason": {"type": "string"}}))}))
    ids = {e["id"] for e in kb}
    seen, sel = set(), []
    for s in out["selected"]:
        if s.get("entry_id") in ids and s["entry_id"] not in seen:
            seen.add(s["entry_id"])
            sel.append({"entry_id": s["entry_id"], "reason": s.get("reason", "")})
    return sel


def generate_candidates(r6: dict, r7: list[dict], r8: list[dict], profiles: list[dict], kb: list[dict], n: int = 3) -> list[str]:
    """[model_1 generate]~  r6 + r7* + r8* -> r9* (candidate solutions in prose with SQL)"""
    tables = {m["table"] for m in r7}
    by_id = {e["id"]: e for e in kb}
    selected_kb = [by_id[s["entry_id"]] for s in r8 if s["entry_id"] in by_id]
    prompt = f"""Write {n} independent candidate solutions for this analysis request against SQLite.

Request:
{intent_text(r6)}

Tables to use:
{profiles_text([p for p in profiles if p['table'] in tables])}

Knowledge to respect:
{kb_text(selected_kb)}

Each candidate is a short paragraph explaining the approach and any assumption, followed by exactly one
```sql fenced block with a single read-only SELECT (or WITH ... SELECT) statement for SQLite.
Make the candidates differ in approach or assumption where the request is ambiguous; give columns readable aliases.
Return JSON {{"candidates": ["<paragraph>\\n```sql\\n...\\n```", ...]}}."""
    out = call_model("model_1", "generate_candidates", prompt, _obj({"candidates": _arr({"type": "string"})}))
    cands = [c for c in out["candidates"] if isinstance(c, str) and tools.SQL_BLOCK.search(c)]
    if not cands:
        raise ModelError("model produced no candidate with a ```sql block")
    return cands[:n]


def run_p2(question: str) -> jobs.Job:
    question = question.strip()
    if not question:
        raise ValueError("write a question first")
    if not store.state["profiles"]:
        raise ValueError("run process 1 (connect data and build knowledge) first")
    run_id = store.new_id("run")

    def body(job: jobs.Job):
        st = store.state
        profiles, kb, source = copy.deepcopy(st["profiles"]), copy.deepcopy(st["kb"]), st["source"]
        run = {"id": run_id, "at": time.time(), "r5": question, "kb_version": len(st["kb_versions"])}
        run["r6"] = job.step("translate", lambda: translate_intent(question, profiles, kb))
        run["r7"] = job.step("match", lambda: match_tables(intent_text(run["r6"]), profiles))
        run["r8"] = job.step("select", lambda: select_knowledge(run["r6"], run["r7"], kb))
        run["r9"] = job.step("generate", lambda: generate_candidates(run["r6"], run["r7"], run["r8"], profiles, kb))
        run["r10"] = job.step("execute", lambda: [tools.execute_candidate(source, c) for c in run["r9"]])
        run["r11"] = job.step("extract", lambda: tools.extract_results(run["r10"]))
        run["r12"] = job.step("compose", lambda: tools.compose_answer(run["r11"]))
        with store.lock:
            for s in run["r8"]:
                u = st["usage"].setdefault(s["entry_id"], {"uses": 0, "good": 0, "bad": 0})
                u["uses"] += 1
            st["runs"][run_id] = run
            store.save()
        return {"run_id": run_id}

    return jobs.start("P2", [
        ("translate", "[model_1 translate] r5 → r6 structured request"),
        ("match", "[model_2 match] r6 + r3* → r7* relevant tables"),
        ("select", "[model_1 select] r7* + r4* → r8* relevant knowledge"),
        ("generate", "[model_1 generate]~ → r9* candidate solutions"),
        ("execute", "[tool_1 execute] r9* → r10* executed SQL"),
        ("extract", "[tool_1 extract] r10* → r11* result records"),
        ("compose", "[tool_1 compose] r11* → r12 answer table"),
    ], body)


# ================================================================== PROCESS 3
def critique_entry(entry: dict, kb: list[dict]) -> dict:
    """[model_1 evaluate]~  r15 + r4* -> r16 (instruction record for improving the entry)"""
    others = [e for e in kb if e["id"] != entry["id"]]
    prompt = f"""Critique this knowledge-base entry of a text-to-SQL system. It was picked because it has the lowest
quality score among the entries relevant to recent questions (low approval in user feedback or too thin).

Entry:
{entry_text(entry)}

Rest of the knowledge base (for consistency and overlap):
{kb_text(others)}

Return JSON {{"entry_id", "issues": [..], "instructions": "how to rewrite it"}}. Look for vagueness, missing
units/codes, missing or wrong sql_hint, contradictions or overlap with other entries."""
    out = call_model("model_1", "critique_entry", prompt, _obj({
        "entry_id": {"type": "string"}, "issues": _arr({"type": "string"}), "instructions": {"type": "string"}}))
    out["entry_id"] = entry["id"]
    return out


def draft_revision(r16: dict, kb: list[dict]) -> dict:
    """[model_1 generate]~  r16 + r4* -> r17 (revised entry draft)"""
    entry = next(e for e in kb if e["id"] == r16["entry_id"])
    prompt = f"""Rewrite this knowledge-base entry following the critique.

Entry:
{entry_text(entry)}

Critique:
{json.dumps(r16, indent=1)}

Other entries (do not duplicate them):
{kb_text([e for e in kb if e['id'] != entry['id']])}

Return the full rewritten entry as JSON with kind, title, content, tables, sql_hint."""
    out = call_model("model_1", "draft_revision", prompt, ENTRY_SCHEMA)
    d = validate_entry(out, _known_tables(), "P3 draft", keep_id=entry["id"])
    return d


def apply_revision(r18: dict, kb: list[dict]) -> list[dict]:
    """[model_1 modify]~  r18 + r4* -> r4_2*: integrate the human-approved revision into the knowledge base."""
    prompt = f"""A human approved this revised knowledge-base entry (id {r18['id']}):
{entry_text(r18)}

Current knowledge base:
{kb_text(kb)}

Update the knowledge base: return the approved entry (keep its id; correct only obvious typos, keep the human's
meaning) and any OTHER existing entries that now contradict or duplicate it, rewritten to be consistent
(keep their ids). Return JSON {{"updated_entries": [...]}}."""
    out = call_model("model_1", "apply_revision", prompt, _obj({"updated_entries": _arr(ENTRY_WITH_ID)}))
    return _apply_updates(kb, out["updated_entries"], "P3 model_1 modify", must_include=r18)


def _apply_updates(kb: list[dict], updates: list[dict], origin: str, must_include: dict | None = None) -> list[dict]:
    known = _known_tables()
    new = copy.deepcopy(kb)
    index = {e["id"]: i for i, e in enumerate(new)}
    for u in updates:
        if u.get("id") not in index:
            continue
        try:
            new[index[u["id"]]] = validate_entry(u, known, origin, keep_id=u["id"])
        except ModelError:
            continue
    if must_include is not None:
        i = index.get(must_include["id"])
        if i is not None and new[i]["origin"] != origin:  # model dropped the approved entry: apply as given
            new[i] = validate_entry(must_include, known, origin, keep_id=must_include["id"])
    return new


def run_p3_start(run_id: str) -> jobs.Job:
    run = store.state["runs"].get(run_id)
    if not run:
        raise ValueError("ask a question first (process 3 starts from its structured request r6)")

    def body(job: jobs.Job):
        kb = copy.deepcopy(store.state["kb"])
        r13 = job.step("select", lambda: select_knowledge(run["r6"], [], kb, op="select_relevant_knowledge"))
        if not r13:
            r13 = [{"entry_id": s["entry_id"], "reason": "used to answer the question"} for s in run.get("r8", [])]
        if not r13:
            raise ValueError("no knowledge entries are relevant to this question; use 'Add knowledge' instead")
        r14 = job.step("score", lambda: tools.score_entries([s["entry_id"] for s in r13], kb, store.state["usage"]))
        r15 = job.step("pick", lambda: tools.pick_weakest(r14))
        entry = next(e for e in kb if e["id"] == r15["entry_id"])
        r16 = job.step("critique", lambda: critique_entry(entry, kb))
        r17 = job.step("draft", lambda: draft_revision(r16, kb))
        return {"run_id": run_id, "r13": r13, "r14": r14, "r15": r15, "r16": r16, "r17": r17, "original": entry}

    return jobs.start("P3", [
        ("select", "[model_1 select] r6 + r4* → r13* relevant knowledge"),
        ("score", "[tool_2 evaluate] r13* → r14* quality scores"),
        ("pick", "[tool_2 select] r14* → r15 weakest entry"),
        ("critique", "[model_1 evaluate]~ r15 → r16 critique / instructions"),
        ("draft", "[model_1 generate]~ r16 → r17 revised draft"),
    ], body)


def run_p3_finish(r18: dict) -> jobs.Job:
    def body(job: jobs.Job):
        kb = copy.deepcopy(store.state["kb"])
        if r18.get("id") not in {e["id"] for e in kb}:
            raise ValueError("the entry being revised no longer exists")
        draft = validate_entry(r18, _known_tables(), "human specify", keep_id=r18["id"])
        new_kb = job.step("modify", lambda: apply_revision(draft, kb))
        v = store.commit_kb(new_kb, "P3 model_1 modify", f"revised '{draft['title']}'")
        return {"kb_version": v}

    return jobs.start("P3", [("modify", "[model_1 modify]~ r18 + r4* → r4_2*")], body)


# ================================================================== PROCESS 4
def draft_new_entry(r6: dict, r13: list[dict], kb: list[dict], profiles: list[dict]) -> dict:
    """[model_1 generate]~  r6 + r4* + r13* -> r19 (proposed new knowledge entry)"""
    by_id = {e["id"]: e for e in kb}
    related = [by_id[s["entry_id"]] for s in r13 if s["entry_id"] in by_id]
    prompt = f"""The knowledge base of a text-to-SQL system may be missing something needed for this request.

Request:
{intent_text(r6)}

Related existing entries:
{kb_text(related)}

Tables (schema only, for valid names):
{profiles_text(profiles, full=False)}

Propose ONE new entry that fills the most important gap (a definition, encoding, join path or caveat not already
covered). Return JSON with kind, title, content, tables, sql_hint."""
    out = call_model("model_1", "draft_new_entry", prompt, ENTRY_SCHEMA)
    return validate_entry(out, {p["table"] for p in profiles}, "P4 draft")


def expand_entry(r20: dict, kb: list[dict], profiles: list[dict]) -> list[dict]:
    """[model_1 expand]~  r20 + r4* -> r4_2*: elaborate the human-specified entry and add it."""
    prompt = f"""A human wrote this new knowledge-base entry:
{entry_text(r20)}

Tables:
{profiles_text(profiles)}

Existing knowledge base:
{kb_text(kb)}

Expand it into a complete, precise entry (fill in units, codes, exact column names and a correct SQLite sql_hint
where useful) keeping the human's meaning, plus at most 2 supporting entries it depends on that are NOT already
in the knowledge base. Return JSON {{"entries": [main entry first, ...]}}."""
    out = call_model("model_1", "expand_entry", prompt, _obj({"entries": _arr(ENTRY_SCHEMA)}))
    known = {p["table"] for p in profiles}
    new = []
    for raw in out["entries"][:3]:
        try:
            new.append(validate_entry(raw, known, "P4 model_1 expand"))
        except ModelError:
            continue
    if not new:
        new = [validate_entry(r20, known, "P4 model_1 expand")]
    return tools.merge_into_kb(kb, new)


def run_p4_start(run_id: str) -> jobs.Job:
    run = store.state["runs"].get(run_id)
    if not run:
        raise ValueError("ask a question first (process 4 starts from its structured request r6)")

    def body(job: jobs.Job):
        kb, profiles = copy.deepcopy(store.state["kb"]), copy.deepcopy(store.state["profiles"])
        r13 = job.step("select", lambda: select_knowledge(run["r6"], [], kb, op="select_relevant_knowledge"))
        r19 = job.step("draft", lambda: draft_new_entry(run["r6"], r13, kb, profiles))
        return {"run_id": run_id, "r13": r13, "r19": r19}

    return jobs.start("P4", [
        ("select", "[model_1 select] r6 + r4* → r13* relevant knowledge"),
        ("draft", "[model_1 generate]~ → r19 proposed entry"),
    ], body)


def run_p4_finish(r20: dict) -> jobs.Job:
    def body(job: jobs.Job):
        kb, profiles = copy.deepcopy(store.state["kb"]), copy.deepcopy(store.state["profiles"])
        draft = validate_entry(r20, _known_tables(), "human specify")
        new_kb = job.step("expand", lambda: expand_entry(draft, kb, profiles))
        v = store.commit_kb(new_kb, "P4 model_1 expand", f"added '{draft['title']}'")
        return {"kb_version": v, "added": len(new_kb) - len(kb)}

    return jobs.start("P4", [("expand", "[model_1 expand]~ r20 + r4* → r4_2*")], body)


# ================================================================== PROCESS 5
def feedback_request_text(note: dict) -> str:
    return (f"User feedback on an answered question.\nQuestion: {note['question']}\nVerdict: {note['verdict']}\n"
            f"Comment: {note.get('comment') or '-'}\nExpected: {note.get('expected') or '-'}\nSQL used: {note.get('sql') or '-'}")


def revise_from_feedback(note: dict, r7: list[dict], profiles: list[dict], kb: list[dict]) -> list[dict]:
    """[model_1 modify]~  r3_2* + r4_2* + r7_2* -> r4_3*"""
    tables = {m["table"] for m in r7}
    relevant = [e for e in kb if not e["tables"] or set(e["tables"]) & tables]
    prompt = f"""Users gave feedback on answers produced with this knowledge base. Fix existing entries that the
feedback shows to be wrong, misleading or incomplete. Do not touch entries the feedback does not concern.

Tables involved (with their feedback history):
{profiles_text([p for p in profiles if p['table'] in tables])}

Latest feedback:
{feedback_request_text(note)}

Knowledge entries on these tables:
{kb_text(relevant)}

Return JSON {{"updated_entries": [...]}} with full rewritten entries keeping their ids (may be empty)."""
    out = call_model("model_1", "revise_from_feedback", prompt, _obj({"updated_entries": _arr(ENTRY_WITH_ID)}))
    return _apply_updates(kb, out["updated_entries"], "P5 model_1 modify")


def generate_learned_entries(note: dict, r7: list[dict], profiles: list[dict], kb: list[dict]) -> list[dict]:
    """[model_1 generate]~  r3_2* + r4_3* + r7_2* -> r22* candidate new entries"""
    tables = {m["table"] for m in r7}
    prompt = f"""From user feedback, propose new knowledge-base entries that would make future answers correct
(e.g. a definition the user implied, a value encoding, a filter that must be applied, a verified query pattern).

Tables involved (with feedback history):
{profiles_text([p for p in profiles if p['table'] in tables])}

Latest feedback:
{feedback_request_text(note)}

Current knowledge base (do not duplicate):
{kb_text(kb)}

Return JSON {{"entries": [...]}} with 0-3 entries."""
    out = call_model("model_1", "generate_learned_entries", prompt, _obj({"entries": _arr(ENTRY_SCHEMA)}))
    res = []
    for raw in out["entries"][:3]:
        try:
            res.append(validate_entry(raw, {p["table"] for p in profiles}, "P5 model_1 generate"))
        except ModelError:
            continue
    return res


def score_candidates(r22: list[dict], profiles: list[dict], kb: list[dict]) -> list[dict]:
    """[model_1 evaluate]~  r22* + r3_2* + r4_3* -> r23* (score 0-1 per candidate)"""
    if not r22:
        return []
    listing = "\n".join(f"#{i}: {entry_text(e)}" for i, e in enumerate(r22))
    prompt = f"""Score each candidate knowledge entry from 0 to 1: is it correct for this schema, supported by the
user feedback, specific enough to change SQL, and not redundant with the existing knowledge base?

Tables (with feedback):
{profiles_text(profiles)}

Existing knowledge base:
{kb_text(kb)}

Candidates:
{listing}

Return JSON {{"scores": [{{"index", "score", "reason"}}]}}."""
    out = call_model("model_1", "score_candidates", prompt, _obj({"scores": _arr(_obj({
        "index": {"type": "integer"}, "score": {"type": "number"}, "reason": {"type": "string"}}))}))
    by_index = {int(s["index"]): s for s in out["scores"] if 0 <= int(s["index"]) < len(r22)}
    return [{"index": i, "score": round(max(0.0, min(1.0, float(by_index[i]["score"]))), 2) if i in by_index else 0.0,
             "reason": by_index[i]["reason"] if i in by_index else "not scored"} for i in range(len(r22))]


VERDICTS = ["correct", "partially correct", "incorrect"]


def run_p5(run_id: str, r21: dict) -> jobs.Job:
    run = store.state["runs"].get(run_id)
    if not run or "r12" not in run:
        raise ValueError("unknown question run")
    if r21.get("verdict") not in VERDICTS:
        raise ValueError(f"verdict must be one of {VERDICTS}")
    r21 = {"verdict": r21["verdict"], "comment": str(r21.get("comment", ""))[:2000],
           "expected": str(r21.get("expected", ""))[:2000]}

    def body(job: jobs.Job):
        st = store.state
        with store.lock:
            run["r21"] = r21
            good = r21["verdict"] == "correct"
            for s in run.get("r8", []):
                u = st["usage"].setdefault(s["entry_id"], {"uses": 0, "good": 0, "bad": 0})
                u["good" if good else "bad"] += 1
            store.save()

        def compose():
            profiles = tools.attach_feedback(st["profiles"], run, r21)
            with store.lock:
                st["profiles"] = profiles
                st["profiles_version"] += 1
                store.save()
            return {"profiles_version": st["profiles_version"],
                    "tables_updated": [p["table"] for p in profiles if p["feedback_notes"] and p["feedback_notes"][-1]["question"] == run["r6"]["question"]]}
        job.step("compose", compose)
        profiles, kb = copy.deepcopy(st["profiles"]), copy.deepcopy(st["kb"])
        note = next((p["feedback_notes"][-1] for p in profiles if p["feedback_notes"]
                     and p["feedback_notes"][-1]["question"] == run["r6"]["question"]),
                    {**r21, "question": run["r6"]["question"], "sql": None})
        r7 = job.step("match", lambda: match_tables(feedback_request_text(note), profiles, op="match_feedback"))
        kb3 = job.step("modify", lambda: _diff_summary(kb, revise_from_feedback(note, r7, profiles, kb)))
        v3 = store.commit_kb(kb3["entries"], "P5 model_1 modify", f"feedback: {r21['verdict']}") if kb3["changed"] else None
        kb3 = kb3["entries"]
        r22 = job.step("generate", lambda: generate_learned_entries(note, r7, profiles, kb3))
        r23 = job.step("evaluate", lambda: score_candidates(r22, profiles, kb3))
        r24 = job.step("select", lambda: tools.select_above_threshold(r23))
        kb4 = job.step("merge", lambda: tools.merge_into_kb(kb3, [r22[i] for i in r24]))
        v4 = store.commit_kb(kb4, "P5 tool_3 compose", f"learned {len(kb4) - len(kb3)} entries") if len(kb4) != len(kb3) else None
        with store.lock:
            run["p5"] = {"r22": r22, "r23": r23, "r24": r24, "kb_versions": [v for v in (v3, v4) if v]}
            store.save()
        return run["p5"]

    return jobs.start("P5", [
        ("compose", "[tool_3 compose] r21 + r3* → r3_2* profiles with feedback"),
        ("match", "[model_2 match] r3_2* → r7_2* tables concerned"),
        ("modify", "[model_1 modify]~ → r4_3* revised knowledge"),
        ("generate", "[model_1 generate]~ → r22* candidate entries"),
        ("evaluate", "[model_1 evaluate]~ → r23* scores"),
        ("select", "[tool_3 select] r23* → r24* accepted (≥ 0.7)"),
        ("merge", "[tool_3 compose] r24* + r4_3* → r4_4*"),
    ], body)


def _diff_summary(old: list[dict], new: list[dict]) -> dict:
    o = {e["id"]: e for e in old}
    changed = [e["id"] for e in new if e["id"] in o and
               (e["content"], e["title"], e["sql_hint"], e["tables"], e["kind"]) !=
               (o[e["id"]]["content"], o[e["id"]]["title"], o[e["id"]]["sql_hint"], o[e["id"]]["tables"], o[e["id"]]["kind"])]
    return {"entries": new, "changed": changed}
