# PLAN — System X

The design has no goal, description, names, representation descriptions, references or images.
Only the six expressions fix the structure. Everything below that gives meaning to an identifier is
an interpretation (confirmed here as the default, per the experiment instructions).

## Interpretation

A workbench for **bootstrapping synthetic instruction data and training a student on it**:
a human configures a generation round, a teacher model writes new instructions from sampled seeds,
the student model answers them, a judge scores the pairs, the accepted pairs are split and formatted,
a deterministic trainer fits the student's adapter, the trained student answers the held-out test
tasks, a grader labels each answer, and evaluation tables are computed. Hard (failed) test tasks are
added back to the instruction pool and the next round starts (the loop). Processes 2–6 are analysis
and steering views that start from those outputs.

## Stack

- Vite + React + TypeScript frontend (single page, tabs per process).
- Express (TypeScript via `tsx`) backend with exactly one model function `callModel()` in
  `server/model.ts`, which spawns `claude -p --output-format json --json-schema …` with `CLAUDECODE`
  removed from the environment. Every model op goes through it.
- All `tool_*` steps are deterministic TypeScript in `src/tools/*` (run in the browser).
- Charts: hand-written SVG components (no chart library), so selection on charts is direct.
- Persistence: browser `localStorage` (single-user workbench), with JSON export.

## Representations

| id | type | contents | file |
|---|---|---|---|
| r1 | `Task[]` (artifact language*) | instruction pool: instruction text + category + source (seed/generated/hard) | `src/types.ts`, state in `src/store.ts` |
| r2 | `Demo[]` (artifact language*) | human-written demonstration pairs (instruction → response) used as style/quality references | same |
| r3 | `GenConfig` (instruction record) | round config: #seeds, #to generate, categories + weights, split ratios, epochs, lr, k, pass threshold, rng seed, models | same |
| r4 | `Task[]` (selection language*) | seeds sampled from r1 for in-context prompting | |
| r5 | `Task[]` (artifact language*) | newly generated instructions | |
| r6 | `Response[]` (artifact language*) | student (base) responses to r5 | |
| r7 | `JudgeRow[]` (evaluation tabular) | per pair: score 1–5, pass, reason, instruction, response | |
| r8/r9/r10 | `SplitRef[]` (selection record*) | train / val / test references into r7 | |
| r11 | `TrainRecord[]` (artifact record*) | formatted `{id, prompt, completion}` training records | |
| r12 | `number[]` (artifact numeric) | training loss curve | |
| r13 | `Adapter` (artifact numeric) | trained student parameters: per-example log-weights + checkpoints per epoch | |
| r14 | `Response[]` (artifact language*) | trained student outputs on test | |
| r15 | `Grade[]` (label categorical*) | A/B/C/D rating per test output | |
| r16 | `MetricRow[]` (evaluation tabular) | summary metrics | |
| r17 | `ResultRow[]` (artifact tabular) | per-test-example results table | |
| r18 | `CheckpointRow[]` (evaluation tabular) | per-epoch train/val loss | |
| r19,r20,r21 | SVG charts (visual) | metrics bars, rating-by-category stacked bars, loss curves | `src/views/Process2.tsx` |
| r22 | `ChartSelection` (selection record) | clicked chart mark → filter | |
| r23,r24 | filtered table + detail chart | | |
| r25 | chart (visual) | pool composition by category vs config weights, beside r20 | `src/views/Process3.tsx` |
| r26 | `ConfigEdit` (instruction record) | weight / count edits | |
| r27 | `number[][]` | hashed TF-IDF embeddings of r1 + r5 | `src/tools/embed.ts` |
| r28 | `{x,y}[]` (spatial) | PCA 2-D projection | `src/tools/project.ts` |
| r29 | scatter (visual) | | `src/views/Process4.tsx` |
| r30 | `Task[]` (selection language*) | brushed generated instructions | |
| r31 | `ErrorRow[]` (evaluation tabular) | error analysis per category | `src/tools/evaluate.ts` |
| r32 | chart | failure rate per category | `src/views/Process5.tsx` |
| r33 | `string` (selection language) | chosen category | |
| r34,r35,r36 | examples, their scores, score chart | | |
| r37 | `Correction` (artifact language) | human-corrected response for one example | |
| r38 | `number` (selection numeric) | chosen checkpoint epoch | `src/views/Process6.tsx` |
| r39 | `number[]` (artifact numeric) | exported checkpoint weights | |

## Transformations (process 1)

| step | actor op | function | file |
|---|---|---|---|
| 1 | human specify → r3 | `ConfigForm` | `src/views/Process1.tsx` |
| 2 | tool_1 select → r4 | `sampleSeeds` | `src/tools/data.ts` |
| 3 | model_1 generate~ → r5 | `generateInstructions` (`/api/model/generate-instructions`) | `server/ops.ts` |
| 4 | model_2 generate~ → r6 | `generateResponses` (student, no adapter) | `server/ops.ts` |
| 5 | model_3 evaluate → r7 | `judgePairs` | `server/ops.ts` |
| 6 | tool_1 select → r8,r9,r10 | `splitAccepted` | `src/tools/data.ts` |
| 7 | tool_1 modify → r11 | `formatRecords` | `src/tools/data.ts` |
| 8 | tool_2 train → r12,r13 | `trainAdapter` | `src/tools/train.ts` |
| 9 | model_2 generate~ → r14 | `generateResponses` with adapter demos | `server/ops.ts` |
| 10 | model_4 assign → r15 | `gradeOutputs` | `server/ops.ts` |
| 11 | tool_3 evaluate → r16,r17,r18 | `evaluateRound` | `src/tools/evaluate.ts` |
| 12 | tool_1 expand → r1 (loop) | `expandPoolWithHard` + "Start next round" | `src/tools/data.ts` |

Processes 2–6: see table above; each is a tab enabled once its inputs exist.

## Open choices (defaults taken)

- Model provider: Claude CLI; model_1 = sonnet (teacher), model_2 = haiku (student), model_3 = sonnet (judge), model_4 = haiku (grader).
- "Training" cannot fine-tune Claude locally. tool_2 trains a real numeric **demonstration adapter** by gradient ascent on expected response similarity (see NOTES.md); model_2 uses it at inference.
- Generative outputs are reviewed in tables before the next step runs (each step has its own Run/Regenerate button).
