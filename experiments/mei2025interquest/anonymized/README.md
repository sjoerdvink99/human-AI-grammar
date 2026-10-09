# System X

![Screenshot of the rebuilt app](screenshot.webp)

Answer natural-language questions about a SQLite database. The system builds a
knowledge base about the data (meanings, units, joins, metrics, caveats) and keeps
improving it through human review and feedback. Built from `design.json`
(Human-AI grammar, 5 processes). See `PLAN.md` for the interpretation and
`NOTES.md` for every choice the design left open.

## Run

```bash
python3 -m app.server            # http://127.0.0.1:8765
```

Requirements: Python ≥ 3.10 (standard library only) and the `claude` CLI, logged in.
Model steps call `claude -p --output-format json --json-schema …` with `CLAUDECODE`
removed from the environment (`app/llm.py: call_model`). Settings:

| env | default | meaning |
| --- | --- | --- |
| `MODEL_1` | `sonnet` | model_1: translate / select / generate / evaluate / modify / expand |
| `MODEL_2` | `haiku` | model_2: match |
| `LLM_PROVIDER` | `claude_cli` | `fake` = test stub |
| `LLM_TIMEOUT` | `240` | seconds per model call |
| `DATA_DIR` | `./data` | state file, sample DB, uploads |

Tests: `python3 -m unittest discover -s tests -v` (they use the fake provider and make no model calls).

Usage: **Use sample database** (or upload a `.db`) → tick tables → **Build profiles &
knowledge** → ask a question → judge the answer (process 5), or use **Refine weakest
entry** (process 3) or **Add missing entry** (process 4) on the right.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | `(r1)` data source | `tools.open_source`, `server.py /api/source/*` |
| 1 | `[human select]` → r2* | table checklist, `static/app.js renderSource` |
| 1 | `[tool_3 compose]` → r3* | `tools.compose_profiles` |
| 1 | `[model_1 generate]~` → r4* | `pipeline.generate_knowledge` |
| 2 | `(r5)` question | `#question`, `pipeline.run_p2` |
| 2 | `[model_1 translate]` → r6 | `pipeline.translate_intent` |
| 2 | `[model_2 match]` → r7* | `pipeline.match_tables` |
| 2 | `[model_1 select]` → r8* | `pipeline.select_knowledge` |
| 2 | `[model_1 generate]~` → r9* | `pipeline.generate_candidates` |
| 2 | `[tool_1 execute]` → r10* | `tools.execute_candidate` |
| 2 | `[tool_1 extract]` → r11* | `tools.extract_results` |
| 2 | `[tool_1 compose]` → r12 | `tools.compose_answer` |
| 3 | `[model_1 select]` → r13* | `pipeline.select_knowledge(op="select_relevant_knowledge")` |
| 3 | `[tool_2 evaluate]` → r14* | `tools.score_entries` |
| 3 | `[tool_2 select]` → r15 | `tools.pick_weakest` |
| 3 | `[model_1 evaluate]~` → r16 | `pipeline.critique_entry` |
| 3 | `[model_1 generate]~` → r17 | `pipeline.draft_revision` |
| 3 | `[human specify]` → r18 | draft form, `static/app.js startP3` |
| 3 | `[model_1 modify]~` → r4_2* | `pipeline.apply_revision` |
| 4 | `[model_1 select]` → r13* | `pipeline.select_knowledge(op="select_relevant_knowledge")` |
| 4 | `[model_1 generate]~` → r19 | `pipeline.draft_new_entry` |
| 4 | `[human specify]` → r20 | draft form, `static/app.js startP4` |
| 4 | `[model_1 expand]~` → r4_2* | `pipeline.expand_entry` |
| 5 | `[human evaluate]` → r21 | feedback form, `static/app.js renderFeedback` |
| 5 | `[tool_3 compose]` → r3_2* | `tools.attach_feedback` |
| 5 | `[model_2 match]` → r7_2* | `pipeline.match_tables(op="match_feedback")` |
| 5 | `[model_1 modify]~` → r4_3* | `pipeline.revise_from_feedback` |
| 5 | `[model_1 generate]~` → r22* | `pipeline.generate_learned_entries` |
| 5 | `[model_1 evaluate]~` → r23* | `pipeline.score_candidates` |
| 5 | `[tool_3 select]` → r24* | `tools.select_above_threshold` |
| 5 | `[tool_3 compose]` → r4_4* | `tools.merge_into_kb` |

Every change to r4 is stored as a numbered version (`store.commit_kb`). You can view
or revert versions from the knowledge-base panel.
