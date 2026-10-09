#!/usr/bin/env python3
"""System X Python toolkit — processes 3 and 4 of the design.

Runs an exported criterion (direct_criteria_json / pairwise_criteria_json) over a larger
CSV dataset (bulk_*_responses) and writes the results table (bulk_*_results).

Usage:
  python3 toolkit/systemx_eval.py --criteria criterion.json --data dataset.csv --out results.csv
                                  [--model haiku|sonnet|opus] [--workers 4] [--no-bias-check]

Direct CSV:   column `response`, optional context columns named as in `context_fields`,
              optional `expected` column (an answer option name).
Pairwise CSV: columns `group` and `response` (rows with the same group are compared with each
              other), optional context columns (taken from the group's first row), optional
              `expected_rank`.

Only the standard library is used. All model calls go through call_model(); replace its body
to swap provider.
"""
import argparse
import csv
import json
import os
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from itertools import combinations

JUDGE_SYSTEM = (
    "You are an impartial evaluator acting as an LLM judge. You judge existing model outputs strictly "
    "against the criterion the user defines. You never use tools. Be concise and concrete."
)


# ---------------------------------------------------------------- model boundary
def call_model(prompt, model="haiku", system=JUDGE_SYSTEM, timeout=180):
    if os.environ.get("SYSTEMX_FAKE_MODEL"):
        return _fake_model(prompt)
    env = dict(os.environ)
    env.pop("CLAUDECODE", None)
    args = ["claude", "-p", "--output-format", "json", "--model", model, "--tools", "",
            "--no-session-persistence", "--system-prompt", system]
    proc = subprocess.run(args, input=prompt, capture_output=True, text=True, env=env, timeout=timeout)
    try:
        data = json.loads(proc.stdout)
    except json.JSONDecodeError:
        raise RuntimeError(f"claude CLI failed ({proc.returncode}): {(proc.stderr or proc.stdout)[:500]}")
    if data.get("is_error"):
        raise RuntimeError(str(data.get("result")))
    return str(data.get("result", ""))


def _fake_model(prompt):
    if "PROBABILITY_TASK" in prompt:
        line = next(l for l in prompt.splitlines() if l.startswith("OPTIONS_JSON: "))
        opts = json.loads(line[len("OPTIONS_JSON: "):])
        rest = 0.3 / max(1, len(opts) - 1)
        return json.dumps({"probabilities": {o: (0.7 if i == 0 else rest) for i, o in enumerate(opts)}})
    if "EXTRACT_TASK" in prompt:
        return json.dumps({"explanation": "Fake explanation."})
    return "Fake assessment reasoning."


def parse_json_object(text):
    cleaned = text.replace("```json", "").replace("```", "")
    s, e = cleaned.find("{"), cleaned.rfind("}")
    if s < 0 or e <= s:
        raise ValueError("Model did not return JSON")
    return json.loads(cleaned[s:e + 1])


def with_retry(fn, tries=3):
    last = None
    for _ in range(tries):
        try:
            return fn()
        except Exception as exc:  # noqa: BLE001
            last = exc
    raise last


def normalize_scores(raw, keys):
    probs = raw.get("probabilities", raw) if isinstance(raw, dict) else None
    if not isinstance(probs, dict):
        raise ValueError("No probabilities")
    lower = {str(k).strip().lower(): v for k, v in probs.items()}
    out = {}
    for k in keys:
        v = float(lower[k.lower()])
        if v < 0:
            raise ValueError("negative probability")
        out[k] = v
    total = sum(out.values())
    if total <= 0:
        raise ValueError("Probabilities sum to zero")
    return {k: v / total for k, v in out.items()}


def argmax(scores, keys):
    best = keys[0]
    for k in keys:
        if scores[k] > scores[best]:
            best = k
    return best


# ---------------------------------------------------------------- prompts (mirror server/prompts.js)
def context_block(context):
    entries = [(k, v) for k, v in (context or {}).items() if k and str(v).strip()]
    if not entries:
        return ""
    return "Task context:\n" + "\n".join(f"- {k}: {v}" for k, v in entries) + "\n\n"


def direct_assessment_prompt(crit, options, context, response, with_instruction=True):
    opts = "\n".join(f'- "{o["name"]}"' + (f': {o["description"]}' if o.get("description") else "") for o in options)
    p = (context_block(context) + f'Response to evaluate:\n"""\n{response}\n"""\n\n'
         + f'Criterion: {crit["name"]}\n{crit["description"]}\n\nAnswer options:\n{opts}\n\n')
    if with_instruction:
        p += ("Reason step by step about how well the response meets the criterion, and finish by stating "
              "which single answer option applies. Write plain prose (no JSON).")
    return p


def extract_prompt(assessment, name):
    return ("EXTRACT_TASK\n" f'Below is a judge\'s reasoning about a response under the criterion "{name}".\n'
            "Extract a short explanation (2-3 sentences) a person can read to understand the verdict. "
            "Do not add new reasoning.\n\n" f'Reasoning:\n"""\n{assessment}\n"""\n\n'
            'Return only JSON: {"explanation": "..."}')


def direct_score_prompt(crit, options, context, response, assessment):
    names = [o["name"] for o in options]
    return ("PROBABILITY_TASK\n" + direct_assessment_prompt(crit, options, context, response, False)
            + f'Judge reasoning:\n"""\n{assessment}\n"""\n\n'
            "Given the reasoning, assign the probability that each answer option is the correct verdict. "
            "Probabilities must be between 0 and 1 and sum to 1.\n"
            f"OPTIONS_JSON: {json.dumps(names, separators=(',', ':'))}\n"
            'Return only JSON: {"probabilities": {"<option>": <number>, ...}} using exactly these option names.')


def pair_prompt(crit, context, a, b, with_instruction=True):
    p = (context_block(context) + f'Criterion: {crit["name"]}\n{crit["description"]}\n\n'
         + f'Response A:\n"""\n{a}\n"""\n\nResponse B:\n"""\n{b}\n"""\n\n')
    if with_instruction:
        p += ("Compare the two responses under the criterion. Reason step by step and finish by stating which "
              "response (A or B) is better. Write plain prose (no JSON).")
    return p


def pair_score_prompt(crit, context, a, b, assessment):
    return ("PROBABILITY_TASK\n" + pair_prompt(crit, context, a, b, False)
            + f'Judge reasoning:\n"""\n{assessment}\n"""\n\n'
            "Given the reasoning, give the preference strength for each response: the probability that it is "
            "the better one under the criterion. The two numbers must sum to 1.\n"
            'OPTIONS_JSON: ["A","B"]\n'
            'Return only JSON: {"probabilities": {"A": <number>, "B": <number>}}')


# ---------------------------------------------------------------- loading
def load_criteria(path):
    with open(path, encoding="utf-8") as f:
        c = json.load(f)
    if c.get("type") not in ("direct", "pairwise"):
        raise ValueError("criteria JSON must have type 'direct' or 'pairwise'")
    if not c.get("name") or not c.get("description"):
        raise ValueError("criteria JSON needs name and description")
    if c["type"] == "direct" and len(c.get("options") or []) < 2:
        raise ValueError("direct criteria need at least two options")
    return c


def load_rows(path):
    with open(path, newline="", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))
    if not rows or "response" not in rows[0]:
        raise ValueError("dataset CSV needs a 'response' column")
    return rows


def progress(msg):
    print(json.dumps({"progress": msg}), file=sys.stderr, flush=True)


# ---------------------------------------------------------------- process 3: direct
def run_direct(crit, rows, model, workers, bias_check=True):
    options = crit["options"]
    names = [o["name"] for o in options]
    fields = crit.get("context_fields", [])
    done = [0]

    def one(item):
        i, row = item
        ctx = {k: row.get(k, "") for k in fields}
        resp = row["response"]
        assessment = call_model(direct_assessment_prompt(crit, options, ctx, resp), model)
        explanation = with_retry(lambda: parse_json_object(call_model(extract_prompt(assessment, crit["name"]), model))["explanation"])
        scores = with_retry(lambda: normalize_scores(parse_json_object(call_model(direct_score_prompt(crit, options, ctx, resp, assessment), model)), names))
        judgment = argmax(scores, names)
        out = {"row": i, "response": resp, "judgment": judgment, "explanation": explanation,
               "confidence": round(scores[judgment], 4),
               **{f"p_{n}": round(scores[n], 4) for n in names}}
        if bias_check:
            rev = list(reversed(options))
            ra = call_model(direct_assessment_prompt(crit, rev, ctx, resp), model)
            rs = with_retry(lambda: normalize_scores(parse_json_object(call_model(direct_score_prompt(crit, rev, ctx, resp, ra), model)), names))
            rj = argmax(rs, names)
            out["reordered_judgment"] = rj
            out["positional_bias"] = rj != judgment
            out["confidence"] = round((scores[judgment] + rs[judgment]) / 2, 4)
        if row.get("expected"):
            out["expected"] = row["expected"]
            out["agreement"] = row["expected"] == judgment
        done[0] += 1
        progress(f"{done[0]}/{len(rows)} rows")
        return out

    with ThreadPoolExecutor(max_workers=workers) as ex:
        return list(ex.map(one, enumerate(rows)))


# ---------------------------------------------------------------- process 4: pairwise
def select_winner(ia, ib, scores):
    if scores["A"] == scores["B"]:
        return min(ia, ib)
    return ia if scores["A"] > scores["B"] else ib


def run_pairwise(crit, rows, model, workers, bias_check=True):
    fields = crit.get("context_fields", [])
    groups = {}
    for r in rows:
        groups.setdefault(r.get("group", "1"), []).append(r)
    jobs = []
    for g, items in groups.items():
        ctx = {k: items[0].get(k, "") for k in fields}
        for i, j in combinations(range(len(items)), 2):
            jobs.append((g, ctx, i, j, items[i]["response"], items[j]["response"]))
    done = [0]

    def one(job):
        g, ctx, i, j, a, b = job
        assessment = call_model(pair_prompt(crit, ctx, a, b), model)
        explanation = with_retry(lambda: parse_json_object(call_model(extract_prompt(assessment, crit["name"]), model))["explanation"])
        s = with_retry(lambda: normalize_scores(parse_json_object(call_model(pair_score_prompt(crit, ctx, a, b, assessment), model)), ["A", "B"]))
        w = select_winner(i, j, s)
        rw = None
        if bias_check:
            ra = call_model(pair_prompt(crit, ctx, b, a), model)
            rs = with_retry(lambda: normalize_scores(parse_json_object(call_model(pair_score_prompt(crit, ctx, b, a, ra), model)), ["A", "B"]))
            rw = select_winner(j, i, rs)
        done[0] += 1
        progress(f"{done[0]}/{len(jobs)} pairs")
        return {"group": g, "i": i, "j": j, "winner": w, "reversed_winner": rw, "explanation": explanation}

    with ThreadPoolExecutor(max_workers=workers) as ex:
        pairs = list(ex.map(one, jobs))

    out = []
    for g, items in groups.items():
        gp = [p for p in pairs if p["group"] == g]
        stats = []
        for idx, row in enumerate(items):
            mine = [p for p in gp if idx in (p["i"], p["j"])]
            wins = sum(1 for p in mine if p["winner"] == idx)
            stats.append({"group": g, "response_index": idx, "response": row["response"], "wins": wins,
                          "comparisons": len(mine), "win_rate": round(wins / len(mine), 4) if mine else 0,
                          "order_sensitive_pairs": sum(1 for p in mine if bias_check and p["winner"] != p["reversed_winner"])})
        for s in stats:
            s["rank"] = 1 + sum(1 for o in stats if o["win_rate"] > s["win_rate"])
            exp = items[s["response_index"]].get("expected_rank")
            if exp:
                s["expected_rank"] = int(exp)
                s["rank_agreement"] = int(exp) == s["rank"]
        out.extend(sorted(stats, key=lambda s: s["rank"]))
    return out


def write_csv(path, rows):
    keys = []
    for r in rows:
        for k in r:
            if k not in keys:
                keys.append(k)
    f = open(path, "w", newline="", encoding="utf-8") if path != "-" else sys.stdout
    w = csv.DictWriter(f, fieldnames=keys)
    w.writeheader()
    w.writerows(rows)
    if f is not sys.stdout:
        f.close()


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--criteria", required=True)
    ap.add_argument("--data", required=True)
    ap.add_argument("--out", default="-")
    ap.add_argument("--model", default=None)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--no-bias-check", action="store_true")
    a = ap.parse_args(argv)
    crit = load_criteria(a.criteria)
    rows = load_rows(a.data)
    model = a.model or crit.get("evaluator") or "haiku"
    run = run_direct if crit["type"] == "direct" else run_pairwise
    results = run(crit, rows, model, a.workers, not a.no_bias_check)
    write_csv(a.out, results)


if __name__ == "__main__":
    main()
