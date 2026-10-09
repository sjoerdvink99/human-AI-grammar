# System X — graph-based data-analysis pipeline builder

![Screenshot of the rebuilt app](screenshot.webp)

Implementation of `design.json`, a Human-AI grammar design. Because the design is anonymous (identifiers
`r1`…`r26` with no descriptions), its meaning was inferred; see `PLAN.md` for the interpretation and
`NOTES.md` for every decision the design did not fix.

You upload a table (r1) and sketch an analysis as a graph of steps (r2). A model writes a specification (r3),
an interface stub (r4) and Python code (r5) for each step. The backend runs the pipeline and shows the outputs
(r6) and charts (r7). Once the pipeline runs you can debug it, ask questions about it, edit it with a request
or directly, write tests and robustness probes, and check the charts with a vision model.

## Run

```bash
./start.sh            # creates .venv, installs deps, builds the frontend, serves http://127.0.0.1:8000
```

Requirements: Python 3.11+, Node 18+, `uv`, and the `claude` CLI logged in. All model calls go through
`backend/llm.py: call_model()`, which runs `claude -p --output-format json` with `CLAUDECODE` removed from the
environment. Set `MODEL=sonnet` (or another model) to change the model, and `MODEL_TIMEOUT` (seconds) to change
the timeout. For frontend development, run `npm run dev` in `frontend/` while the backend runs on port 8000.

Tests: `.venv/bin/python -m pytest backend/tests` · Type check and build: `cd frontend && npm run build`.

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| P1 | `[human compose]` r1 → r2 | `frontend/src/GraphEditor.tsx`, CSV upload in `App.tsx`; saved by `processes.p1_compose` |
| P2 | `[model generate]~` → r3*, r4* | `processes.p2_generate_specs` (`POST /api/p2/specs`) |
| P2 | `[model generate]~` → r5* | `processes.p2_generate_code` (`/api/p2/code`) |
| P2 | `[tool_1 execute]` → r6, r7* | `processes.p2_execute` → `runner.run_pipeline` → `harness.py` |
| P3 | `[tool_1 execute]` → r8 | `processes.p3_debug` (re-runs and collects the error) |
| P3 | `[tool_1 select]` → r9 | `p3_debug`: picks the first failing step in execution order |
| P3 | `[model modify]~` → r9_2 | `p3_debug` fix prompt |
| P3 | `[tool_1 execute]` → r10 | `p3_debug` re-run; runs on its own after a P2 run with errors (up to 2 rounds) and from the "Auto-debug" button |
| P4 | `[human specify]` r11 | Ask tab (`AskPanel`) |
| P4 | `[model generate]~` r12 → `[tool_1 execute]` r13, r14* → `[model generate]~` r15 | `processes.p4_ask`, `runner.run_query` |
| P5 | `[human specify]` r16 | "Edit by request" tab (`EditPanel`) |
| P5 | `[model generate]~` r17* | `processes.p5_generate_ops` |
| P5 | `[tool_2 execute]` r2_2 | `processes.p5_apply_ops` (deterministic graph patcher) |
| P5 | `[model modify]~` r3_2, then r5_2 | `processes.p5_update_specs`, `processes.p5_update_code` |
| P5 | `[tool_1 execute]` r6_2, r7_2 | `run_and_record` |
| P6 | `[human modify]` r2_3, r3_3 | graph editor and the spec field in the Step tab; saved by `p6_save_direct_edit` |
| P6 | `[model modify]~` r2_4, r5_3 → `[tool_1 execute]` | `processes.p6_sync` ("Sync edits & run") |
| P7 | `[human specify]` r18_1 → `[model expand]~` r18_2 → `[model translate]~` r19 → `[tool_1 execute]` r20 | Tests tab; `p7_expand`, `p7_translate`, `p7_execute_tests`, `runner.run_tests` |
| P7 | `[human specify]` r21 → `[model modify]~` → execute r6_4, r7_4 → execute r20_2 | strategy buttons; `processes.p7_repair` |
| P8 | `[human specify]` r22_1 → `[model expand]~` r22_2 → `[model generate]~` r23 → `[tool_1 execute]` r24 | Probes tab; `p8_expand`, `p8_generate_and_run`, `runner.run_probes` |
| P9 | `[human specify]` r25 → `[model evaluate]` r26 | Chart check tab; `processes.p9_check_charts` (model reads the PNGs) |

Every change to the graph, specs or code is saved as a version (History tab, with view and revert). Every run
and every test or probe round is also kept.
