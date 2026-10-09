# PLAN — System X

The design has no goal, description, process names, representation descriptions,
references, or images. Only the five expressions and their connections are given.
Per the experiment instructions, I take my own recommended defaults instead of asking.

## Inferred purpose

Read the structure: a text artifact is **modified** by `model_1` under an instruction
record, a different model `model_3` **generates** a second text from the modified text,
and `model_2` **evaluates** the pair with a categorical verdict. `model_2` also scores
candidate instruction records numerically, and a tool picks one. Processes 3–5 work
on a *collection* of texts, rewrite them in batch, let a human pick and edit one
variant, ask `model_4` for alternatives, and always end by sending the result to
`model_3`.

Recommended interpretation: **Prompt Rewrite Workbench** — a tool for testing how a
target model (`model_3`) responds to rewritten versions of prompts.

| Model role | Interpretation |
| --- | --- |
| `model_1` | Rewriter: rewrites a prompt following a rewrite strategy / config; also proposes candidate strategies |
| `model_2` | Judge: scores strategies (numeric) and gives a pass/fail verdict on a prompt+response pair |
| `model_3` | Target: the model under test, simply answers prompts |
| `model_4` | Suggester: proposes alternative edits of a chosen variant toward the rewrite goal |

## Representations

| id | type | contents (inferred) | file |
| --- | --- | --- | --- |
| r1 | artifact language | source prompt being tested | `public/app.js` (state.r1), `src/store.js` |
| r2* | artifact record* | library of rewrite strategies `{id,name,description,instruction}` | `src/store.js` (seed), `public/app.js` |
| r3 | instruction record | the selected strategy | `public/app.js` |
| r4 | artifact language | rewritten prompt | `src/processes.js` |
| r5 | artifact language | target model response to r4 | `src/processes.js` |
| r6 | evaluation categorical | verdict `pass` / `fail` | `src/schemas.js` |
| r7 | instruction record | test objective `{objective, success_criteria}` | `public/app.js` |
| r8 | instruction categorical | strategy family: `paraphrase` `tone` `structure` `noise` `persona` | `src/schemas.js` |
| r9 | instruction record | candidate strategies `{candidates:[{name,instruction}]}` (3–5) | `src/processes.js` |
| r10* | evaluation numeric* | score 0–10 per candidate | `src/processes.js` |
| r11 | instruction record | top-scoring candidate (tool) | `src/tools.js` |
| r12, r13, r14 | as r4, r5, r6 | rewritten prompt, response, verdict for automatic run | `src/processes.js` |
| r15* | artifact language* | prompt library | `src/store.js` |
| r16 | instruction language | rewrite goal, free text | `public/app.js` |
| r17 | instruction record | batch config `{variants_per_prompt, intensity, preserve_meaning}` | `src/schemas.js` |
| r18* | artifact language* | selected prompts from the library | `public/app.js` |
| r19* | artifact language* | rewritten variants (per round, earlier rounds kept) | `src/processes.js`, `public/app.js` |
| r20 | artifact language | variant picked from r19 | `public/app.js` |
| r21 | artifact language | human-edited variant | `public/app.js` |
| r22 | artifact language | target response to r21 | `src/processes.js` |
| r23* | artifact language* | model_4 suggested alternatives | `src/processes.js` |
| r24 | artifact language | human-composed final prompt | `public/app.js` |
| r25 | artifact language | target response to r24 | `src/processes.js` |

## Transformations

| Process | Step | Implementation |
| --- | --- | --- |
| P1 Manual test | human select r2→r3 | strategy cards, click to select (`public/app.js` `renderP1`) |
| | model_1 modify r1+r3→r4 | `p1_modify` (`src/processes.js`), POST `/api/p1/modify` |
| | model_3 generate r4→r5 | `target_generate`, POST `/api/target` |
| | model_2 evaluate r4+r5→r6 | `judge_verdict`, POST `/api/judge` |
| P2 Auto test | model_1 generate r1+r7+r8→r9 | `p2_generateCandidates`, POST `/api/p2/candidates` |
| | model_2 evaluate r1+r7+r9→r10* | `p2_scoreCandidates`, POST `/api/p2/score` |
| | tool select r10*→r11 | `selectBest` (`src/tools.js`) |
| | model_1 modify r1+r11→r12 | `p1_modify` (same rewriter), POST `/api/p2/modify` |
| | model_3 generate r12→r13 | `target_generate` |
| | model_2 evaluate r12+r13→r14 | `judge_verdict` |
| P3 Batch rewrite | human specify r16 | goal textarea |
| | human specify r17 | config form |
| | human select r18* | checkboxes on the library |
| | model_1 modify r16+r17+r18*→r19* | `p3_batchModify`, POST `/api/p3/modify` |
| | human modify → back to r16+r17+r18 | "Refine & rerun" — edit goal/config/selection; previous rounds kept as tabs |
| P4 Edit & test | human select r19*→r20 | click a variant |
| | human modify r20→r21 | editable textarea |
| | model_3 generate r21→r22 | `target_generate` |
| P5 Suggest | model_4 generate r16+r20→r23* | `p5_suggest`, POST `/api/p5/suggest` |
| | human modify r23*→r24 | click a suggestion to load into composer, edit |
| | model_3 generate r24→r25 | `target_generate` |

## Open choices and defaults

- Stack: Node 20, zero-dependency `http` server, vanilla JS front end (no build step).
- Model provider: `claude -p --output-format json` via one function `callModel()` in `src/llm.js`, CLAUDECODE removed from env; model configurable with `MODEL` env (default `sonnet`).
- Persistence: JSON file `data/store.json` for the prompt library and strategy library.
- Layout: one page, tabs per mode (Manual test / Auto test / Batch workbench with P4+P5 panel).
- Tests: `node --test` on validation and tool selection.
