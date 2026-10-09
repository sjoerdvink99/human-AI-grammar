# PLAN — System X

The design has no goal, no descriptions, no representation descriptions, no references and no images.
Every identifier is opaque (`r1`…`r26`), so the meaning below is inferred from roles, media and
the shape of the processes. Per the experiment instructions, this plan is taken as confirmed.

## Interpretation

A **graph-based data-analysis pipeline builder**. The user uploads a table (r1) and composes a
graph of analysis steps (r2). A model writes a natural-language specification per step (r3),
an interface stub per step (r4) and then the Python implementation per step (r5). A deterministic
runner executes the pipeline over the table, producing per-step outputs (r6) and charts (r7).
Further processes debug, query, edit (by language and directly), test, probe and visually check
the pipeline.

## Stack

- Backend: Python 3 + FastAPI (`backend/`), pandas + matplotlib for execution.
- Frontend: React + TypeScript + Vite (`frontend/`), hand-written SVG node-link editor (no graph lib).
- Model: one function `call_model()` in `backend/llm.py` that shells out to `claude -p --output-format json`
  with `CLAUDECODE` removed from the environment. Swappable.
- Persistence: in-memory session state with all versions kept; JSON export/import of the project.

## Representations

| id | type | contents (inferred) | file |
| --- | --- | --- | --- |
| r1 | artifact tabular | uploaded CSV dataset (pandas DataFrame on backend, preview table in UI) | backend/state.py `dataset` |
| r2 | artifact graph | pipeline DAG: nodes `{id,label,x,y}`, edges `{source,target}` | `graph` |
| r3* | instruction language | per-node natural-language step specification | `node.spec` |
| r4* | artifact formal | per-node Python interface stub (signature + docstring) | `node.stub` |
| r5* | artifact formal | per-node Python implementation `def run(inputs, df)` | `node.code` |
| r6 | artifact record | run result: per-node status, output kind, preview, stdout, error | `run_result` |
| r7* | artifact visual | PNG charts produced by nodes | `run_result.charts` |
| r8 | evaluation language | error message / traceback of the failing step | debug panel |
| r9 | artifact formal | the failing node's code (selected by tool); r9_2 the fixed code | debug panel |
| r10 | artifact record | re-run result after the fix | debug panel |
| r11 | instruction language | user question about the pipeline results | Ask panel |
| r12 | artifact formal | model-written query code over pipeline outputs | Ask panel |
| r13 | artifact record | query execution output | Ask panel |
| r14* | artifact visual | charts produced by the query code | Ask panel |
| r15 | artifact language | natural-language answer | Ask panel |
| r16 | instruction language | NL edit request for the pipeline | Edit panel |
| r17* | instruction record | graph edit operations (add_node, remove_node, add_edge, remove_edge, rename_node, update_spec) | Edit panel |
| r18* | instruction language | user expectations about the pipeline; r18_2 expanded/precise versions | Tests panel |
| r19* | artifact formal | test code per expectation (`def test(outputs, df)`) | Tests panel |
| r20 | evaluation record | test results (pass/fail/error + message per test) | Tests panel |
| r21 | instruction categorical | repair strategy: `patch_code` / `restructure_steps` / `revise_specs` | Tests panel |
| r22* | instruction language | robustness concerns; r22_2 expanded concrete probes | Probes panel |
| r23* | artifact formal | probe code (re-runs pipeline functions on perturbed data) | Probes panel |
| r24 | evaluation record | probe report (per probe: verdict, metrics, message) | Probes panel |
| r25 | instruction language | question about the charts | Chart check panel |
| r26 | evaluation categorical | verdict `yes` / `no` / `unclear` (+ short reason shown next to it) | Chart check panel |

## Transformations (process order)

| process | step | actor/op | implementation |
| --- | --- | --- | --- |
| P1 Compose | r1 → r2 | human compose | `GraphEditor.tsx` (add node, drag, connect, delete) + CSV upload |
| P2 Generate | r1+r2 → r3*,r4* | model generate~ | `pipeline.generate_specs` (`/api/generate`) |
| | → r5* | model generate~ | `pipeline.generate_code` |
| | → r6, r7* | tool_1 execute | `runner.run_pipeline` |
| P3 Auto-debug | r2,r3,r5 → r8 | tool_1 execute | `debug.auto_debug` → `run_pipeline` |
| | → r9 | tool_1 select | first failing node selected in code |
| | → r9_2 | model modify~ | `debug.fix_code` prompt |
| | → r10 | tool_1 execute | re-run |
| P4 Ask | r2+r6 → r11 | human specify | Ask panel text field |
| | → r12 | model generate~ | `ask.generate_query` |
| | → r13, r14* | tool_1 execute | `runner.run_query` |
| | → r15 | model generate~ | `ask.answer` |
| P5 NL edit | → r16 | human specify | Edit panel |
| | → r17* | model generate~ | `edit.generate_ops` |
| | → r2_2 | tool_2 execute | `edit.apply_ops` (deterministic graph patcher) |
| | → r3_2 | model modify~ | `edit.update_specs` |
| | → r5_2 | model modify~ | `edit.update_code` |
| | → r6_2, r7_2 | tool_1 execute | `run_pipeline` |
| P6 Direct edit | → r2_3, r3_3 | human modify | edit graph / spec text in UI, then "Sync & run" |
| | → r2_4, r5_3 | model modify~ | `edit.sync_direct_edit` |
| | → r6_3, r7_3 | tool_1 execute | `run_pipeline` |
| P7 Tests | → r18* | human specify | Tests panel list |
| | → r18_2 | model expand~ | `tests.expand` |
| | → r19* | model translate~ | `tests.translate` |
| | → r20 | tool_1 execute | `runner.run_tests` |
| | → r21 | human specify | strategy buttons |
| | → r2_5,r3_4,r5_4 | model modify~ | `tests.repair` |
| | → r6_4, r7_4 | tool_1 execute | `run_pipeline` |
| | → r20_2 | tool_1 execute | `run_tests` |
| P8 Probes | → r22* | human specify | Probes panel |
| | → r22_2 | model expand~ | `probes.expand` |
| | → r23* | model generate~ | `probes.generate` |
| | → r24 | tool_1 execute | `runner.run_probes` |
| P9 Chart check | → r25 | human specify | Chart check panel |
| | → r26 | model evaluate | `charts.evaluate` (model reads PNGs via the CLI Read tool) |

## Triggers (design gives none; defaults)

- P2 runs on "Generate pipeline". P3 runs automatically after any pipeline execution that has a failing
  step (max 2 rounds), and also from a "Auto-debug" button. P4–P9 run from their panels.
- Versions: every change to graph/specs/code is a snapshot; a version list allows viewing and reverting.

## Open choices and defaults

model provider = Claude CLI (env `MODEL`, default CLI default); persistence = in memory + JSON export;
layout = left graph canvas, right tabbed panels, bottom outputs; execution = subprocess with timeout.
