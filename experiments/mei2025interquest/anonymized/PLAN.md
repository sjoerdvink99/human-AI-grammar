# PLAN — implementing "System X" from design.json

The design has five processes but no goal, no descriptions, no names and no
representation descriptions. Everything below that interprets the identifiers is
inferred from the structure alone (roles, media, operations, and how processes
connect). Defaults were taken without waiting for confirmation, as instructed.

## Interpretation (inferred domain)

A **natural-language question answering system over a relational database that
maintains its own knowledge base (a "semantic layer")**:

* P1 – connect a database, choose tables, profile them, and let the model write
  initial knowledge entries about the data.
* P2 – ask a question; it is translated to a structured intent, relevant tables
  and knowledge are retrieved, candidate solutions (prose + SQL) are generated,
  executed, and composed into a result table.
* P3 – refine an existing knowledge entry relevant to the current question
  (lowest quality score is picked, critiqued, rewritten, human-edited, applied).
* P4 – add a missing knowledge entry for the current question (drafted, human-edited, expanded).
* P5 – the human judges the result; the feedback is folded into table profiles and
  the knowledge base is updated automatically (modify + generate + score + filter + merge).

## Stack (repository was empty)

| Choice | Default taken |
| --- | --- |
| Backend | Python 3 standard library only (`http.server`, `sqlite3`, `threading`) — no installs |
| Frontend | Single page, plain HTML/CSS/JS (no build step) |
| Model provider | `claude -p --output-format json --json-schema …` subprocess with `CLAUDECODE` removed, behind `llm.call_model()`; `LLM_PROVIDER=fake` for tests |
| model_1 / model_2 | two roles: model_1 = `sonnet` (reasoning/generation), model_2 = `haiku` (matching/ranking); env `MODEL_1`, `MODEL_2` |
| Persistence | JSON file `data/state.json` (profiles, KB with every version, usage stats, runs) |
| Sample data | generated SQLite retail DB `data/sample.db`; users can also upload a `.db/.sqlite` file |
| Long steps | background jobs; the UI polls and shows each step as pending / running / done / error |

## Representations

| id | role medium | contents (inferred) | code |
| --- | --- | --- | --- |
| r1 | artifact record | data source `{name, path, tables[]}` | `tools.py: open_source`, `state.source` |
| r2* | artifact record | tables the human selected `{table}` | UI checkboxes, `state.selected_tables` |
| r3* | artifact record | table profile `{table, row_count, columns[{name,type,distinct,nulls,samples}], sample_rows, feedback_notes[]}` | `tools.py: compose_profiles`, `state.profiles` |
| r4* | artifact record | knowledge entry `{id, kind, title, content, tables[], sql_hint, origin, version}` | `state.kb` + `state.kb_versions` |
| r5 | instruction language | the user's question | question textbox |
| r6 | instruction record | intent `{question, summary, metrics[], dimensions[], filters[], time_range, expected_output}` | `pipeline.translate_intent` |
| r7* | selection record | matched tables `{table, relevance, reason}` (refers into r3) | `pipeline.match_tables` |
| r8* | selection record | knowledge picked for this question `{entry_id, reason}` (refers into r4) | `pipeline.select_knowledge` |
| r9* | artifact language | candidate solutions: prose approach with a ```sql block | `pipeline.generate_candidates` |
| r10* | artifact formal | the SQL actually executed per candidate (+ raw output) | `tools.execute_candidate` |
| r11* | artifact record | parsed result per candidate `{candidate, ok, columns, rows, error}` | `tools.extract_results` |
| r12 | artifact tabular | final answer table (consensus over candidates) | `tools.compose_answer` |
| r13* | selection record | knowledge relevant to intent `{entry_id, reason}` | `pipeline.select_relevant_knowledge` |
| r14* | evaluation numeric | quality score per selected entry (0–1, from usage stats) | `tools.score_entries` |
| r15 | selection record | weakest entry `{entry_id, score}` | `tools.pick_weakest` |
| r16 | instruction record | critique `{issues[], instructions}` | `pipeline.critique_entry` |
| r17 | artifact record | revised entry draft | `pipeline.draft_revision` |
| r18 | artifact record | human-edited draft | edit form |
| r19 | artifact record | proposed new entry | `pipeline.draft_new_entry` |
| r20 | artifact record | human-edited new entry | edit form |
| r21 | evaluation record | feedback `{verdict, comment, expected}` | feedback form |
| r22* | artifact record | candidate new entries learned from feedback | `pipeline.generate_learned_entries` |
| r23* | evaluation numeric | model score per candidate (0–1) | `pipeline.score_candidates` |
| r24* | selection record | candidates above threshold | `tools.select_above_threshold` |

## Transformations (process order)

| P | step | function | file |
| --- | --- | --- | --- |
| 1 | human select | table checklist | `static/app.js` |
| 1 | tool_3 compose | `compose_profiles` | `tools.py` |
| 1 | model_1 generate~ | `generate_knowledge` | `pipeline.py` |
| 2 | model_1 translate | `translate_intent` | `pipeline.py` |
| 2 | model_2 match | `match_tables` | `pipeline.py` |
| 2 | model_1 select | `select_knowledge` | `pipeline.py` |
| 2 | model_1 generate~ | `generate_candidates` | `pipeline.py` |
| 2 | tool_1 execute / extract / compose | `execute_candidate`, `extract_results`, `compose_answer` | `tools.py` |
| 3 | model_1 select | `select_relevant_knowledge` | `pipeline.py` |
| 3 | tool_2 evaluate / select | `score_entries`, `pick_weakest` | `tools.py` |
| 3 | model_1 evaluate~ / generate~ | `critique_entry`, `draft_revision` | `pipeline.py` |
| 3 | human specify | draft edit form | `static/app.js` |
| 3 | model_1 modify~ | `apply_revision` | `pipeline.py` |
| 4 | model_1 select / generate~ | `select_relevant_knowledge`, `draft_new_entry` | `pipeline.py` |
| 4 | human specify | draft edit form | `static/app.js` |
| 4 | model_1 expand~ | `expand_entry` | `pipeline.py` |
| 5 | human evaluate | feedback form | `static/app.js` |
| 5 | tool_3 compose | `attach_feedback` | `tools.py` |
| 5 | model_2 match | `match_tables` (feedback variant) | `pipeline.py` |
| 5 | model_1 modify~ / generate~ / evaluate~ | `revise_from_feedback`, `generate_learned_entries`, `score_candidates` | `pipeline.py` |
| 5 | tool_3 select / compose | `select_above_threshold`, `merge_into_kb` | `tools.py` |

## Images

The design lists no images.

## Layout

Three columns: left = data source + tables (P1) and knowledge base with version
history (r4); centre = question and the P2 pipeline trace ending in the answer
table, with feedback (P5) below; right = knowledge maintenance panel for P3 / P4
(and P5's automatic update report). Each step card is labelled with the grammar step.
