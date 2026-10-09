# NOTES — decisions the design did not determine

The design gave only five grammar expressions. It had no name beyond "System X", no goal,
no system or process descriptions, no representation descriptions, no references and no images.
Every meaning given to an identifier below is my choice.

## Domain and representation contents

| Item | Decision |
| --- | --- |
| Overall domain | Question answering over a SQLite database, plus a self-maintaining knowledge base ("semantic layer"). I picked it because the structure fits: P2 has a `translate → match → select → generate~ → execute → extract → compose → tabular` chain, records stand for the data source and knowledge, and P3–P5 maintain r4. |
| r1 | Data source record `{name, path, tables}`. The source is a bundled sample DB or an uploaded SQLite file. |
| r2* | Names of the tables the user ticked. |
| r3* | Table profile: row count, column types, distinct and null counts, min/max, top values, foreign keys, 3 sample rows, `feedback_notes[]`, and a version. |
| r4* | Knowledge entry `{id, kind ∈ table/column/metric/join/rule/glossary, title, content, tables[], sql_hint, origin}`. |
| r5 / r6 | Free-text question, translated into `{summary, metrics, dimensions, filters, time_range, expected_output}`. |
| r7* | Selection into r3: `{table, relevance 0–1, reason}`. A table is kept when relevance ≥ 0.4, with at least one table always kept. |
| r8* / r13* | Selection into r4: `{entry_id, reason}`. IDs the model invents are dropped. |
| r9* | 3 candidate solutions. Each is a prose paragraph followed by one ```sql block (medium language with embedded SQL). |
| r10* | The SQL actually executed (the formal artifact) plus its raw output or error. Only read-only queries run: a single SELECT/WITH statement, write keywords rejected, connection opened `mode=ro`, at most 500 rows. |
| r11* | Per-candidate result record `{ok, columns, rows, error}`. |
| r12 | Result chosen by majority vote over identical result sets (order-insensitive hash). Ties go to the earliest candidate. The UI shows the agreement count. |
| r14* | Deterministic quality score: `0.8·(good+1)/(good+bad+2) + 0.2·min(1, len(content)/240)`, minus 0.1 for metric or join entries that have no SQL hint. |
| r15 | Lowest-scoring entry. |
| r16 | Critique `{entry_id, issues[], instructions}`. This is the instruction record that drives the rewrite. |
| r17/r18, r19/r20 | Entry drafts shown in an editable form. The human edits kind, title, content, tables and SQL hint. |
| r21 | `{verdict ∈ correct / partially correct / incorrect, comment, expected}`. |
| r22*/r23*/r24* | Up to 3 learned candidate entries, a model score of 0–1 for each, and an acceptance threshold of 0.7. |

## Process triggers (none were given)

- **P1:** "Build profiles & knowledge" button. Switching the data source clears all state.
- **P2:** "Ask" button (or Cmd/Ctrl+Enter).
- **P3 and P4:** buttons in the right column, enabled once a question has a structured request (r6). Each runs in two stages: the model steps run up to the draft, the job then waits for the human edit, and a second job runs modify or expand. The draft form also has Regenerate and Discard.
- **P5:** submitting the feedback form under an answer. After that, all steps run automatically.

## Behaviour that goes slightly beyond the literal expressions

- **Usage counters.** P2 counts how often each entry is used (r8), and P5's `tool_3 compose` also records good/bad counts for those entries. tool_2's score in P3 needs some signal, and the design does not say where it comes from.
- **Prompt context.** P3's critique and rewrite prompts get only r15/r16 plus r4, not the question, because r6 is no longer in the state at that point in the expression. P3/P4's first `model_1 select` gets r6 + r4 without r7, as written.
- **Fallback in P3's select.** If `model_1 select` returns nothing in P3, the r8 entries from the run are used. Otherwise the process could not continue.
- **Fallback in `model_1 modify` (P3).** If the model omits the human-approved entry, the human's version is applied as written.
- **KB versions.** Every r4 change is committed as a numbered version: P1, P3, P4, P5-modify and P5-compose. Versions can be viewed and reverted. P5 can therefore create two versions, matching r4_3 and r4_4.

## Model calls and prompts

- **Single provider function.** `app/llm.py: call_model(role, op, prompt, schema)` runs `claude -p --output-format json --model <role model> --tools "" --system-prompt <role prompt> --json-schema <schema>` with `CLAUDECODE` removed from the environment. It reads `structured_output`, falls back to parsing JSON out of `result`, and checks required keys. Setting `LLM_PROVIDER=fake` switches in a test stub.
- **Model roles.** model_1 = `sonnet` for all generative and reasoning steps. model_2 = `haiku`, used only for the matching steps, as a cheaper "relevance matcher" with its own system prompt. This stands in for an embedding retriever, since none is available locally.
- **Prompts.** One prompt per operation, all in `app/pipeline.py`. Each prompt is built from the representations in the preceding state, rendered as compact text: schema profiles, then the KB as `[id] (kind; tables) title: content | SQL hint`.
- **Validation in code.** Generated entries are checked where they are produced (`validate_entry`):
  - an invalid kind becomes `rule`
  - unknown table names are stripped
  - SQL hints containing write keywords are dropped
  - entries with no title or content are discarded
  - IDs in model updates must already exist

## Stack, layout, styling

- **Stack.** Python standard library (`http.server`, `sqlite3`, threads) with no dependencies. The frontend is plain HTML/CSS/JS with no build step. State is persisted as JSON in `data/state.json`.
- **Long-running steps.** Background jobs are polled every 0.9 s. Each step shows pending, running, done, error or skipped, with its duration and a rendering of its output.
- **Layout.** Three columns:
  - left: data source, table checklist, collapsible profiles, and the knowledge base (filter, version selector, revert)
  - centre: question, pipeline trace, candidate cards (the chosen one outlined in green), answer table, feedback form, and the learning-round report
  - right: knowledge maintenance (P3/P4) with the editable draft form
- **Styling.** Light neutral theme, a blue accent, monospace labels showing the grammar step for each trace line, simple SQL highlighting, relevance and score bars, and highlighting of KB entries changed by the last action.
- **Sample data.** A generated coffee-shop retail DB (regions, customers, products, orders, order_items). I added quirks so the knowledge base has real content: prices in cents, fractional discounts, one-letter status codes, test accounts, text dates and discontinued products.

## Did the design remind me of a published system?

Not of one specific system I could name with confidence. Its structure resembles a family of
**LLM text-to-SQL / data-analysis systems with a learned semantic layer or knowledge base**,
for example:

- systems that build "data documentation" or table descriptions with an LLM before answering questions
- retrieval-augmented text-to-SQL with schema linking (DIN-SQL / CHESS-style pipelines: schema linking → candidate generation → execution → selection)
- agents that learn from user feedback, such as Vanna-style "train on corrected SQL" loops and data-agent memory systems

These choices came from that general knowledge rather than from the design:

- reading `model_2 match` as schema linking or retrieval of relevant tables
- generating several SQL candidates and choosing the answer by execution-result agreement (self-consistency, as in CHESS / MCS-SQL-style pipelines)
- giving knowledge entries the kinds metric / join / glossary / rule, borrowed from semantic-layer tools
- treating P5 as "learn rules from feedback, score them, keep those above a threshold"

The specific identifiers, versions and operations come from the design. The domain itself is my inference.
