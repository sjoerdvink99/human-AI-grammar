# NOTES — decisions the design did not determine

The design supplies only the six expressions. It has no goal, system or process description, no representation descriptions, no references and no images. Every identifier is opaque (`r1`…`r39`), so **the whole semantic reading of the system is my choice.** It is listed first below because every other decision depends on it.

## 1. Interpretation of the system

| Decision | Choice |
|---|---|
| What the system is for | A workbench that bootstraps a synthetic instruction dataset with a teacher model, trains a student on it, evaluates the student and feeds failures back into the next round. |
| r1 (artifact language*) | The instruction pool: seed tasks, plus generated and "hard" tasks added later. |
| r2 (artifact language*) | Human-written demonstration pairs (instruction → response). They serve as the style reference for model_1 and model_2 and the quality anchor for model_3. The design only carries r2 along, so its use is invented. |
| r3 (instruction record) | Round config: seeds to sample, instructions to generate, categories and weights, split ratios, pass threshold, epochs, learning rate, k, RNG seed. |
| r4 | Seeds sampled from r1 in proportion to category weight. |
| model_1 / model_2 / model_3 / model_4 | Teacher (writes instructions) / student (answers; the same role is used before and after training, as the design reuses `model_2`) / data-quality judge (scores 1–5) / grader (A–D label). |
| r7 (evaluation tabular) | One judge row per pair: score, pass, reason. Pass = score ≥ threshold, computed in code rather than by the model. |
| r8 / r9 / r10 | Train / val / test references to *accepted* r7 rows. Seeded shuffle; at least one val and one test item when n ≥ 3. |
| r11 | JSONL-like `{prompt, completion}` records built from train rows. |
| tool_2 train → r12, r13 | **Fine-tuning Claude locally is impossible**, so the "student" is model_2 plus a trained numeric *demonstration-retrieval adapter*. Each training record has a log-weight w_i. For a query, p_i ∝ exp(τ·cos(x_q,x_i) + w_i). Training runs gradient ascent on the expected TF-IDF cosine between retrieved completions and the query's reference completion, with leave-one-out on train, L2 = 0.01 and τ = 8. r12 is the per-epoch train loss and r13 holds the weights plus a checkpoint per epoch. At inference the top-k records go to model_2 as demonstrations. The optimisation is real, but its effect on output quality is modest. In the end-to-end run, loss fell only slightly. |
| r14 | Trained student outputs on the test split. |
| r15 (label categorical) | A/B/C/D: correct / minor flaws / significant errors / wrong. |
| r16 / r17 / r18 | Summary metrics / per-test-example results / per-checkpoint train and val loss. |
| tool_1 expand (loop) | Test tasks graded C/D are added to r1 as `source: hard`, then a new round starts. The design has no description, so the trigger is a button ("Expand pool → next round"), not automatic. Earlier rounds stay selectable in the header. |
| Process 2 | r19 = summary-metric bars, r20 = stacked grade-by-category bars, r21 = loss curves. r22 = the mark the user clicked, as a record. r23 = matching r17 rows. r24 = a grade histogram of the selection, or a checkpoint comparison when an epoch is selected. |
| Process 3 | r25 = pool share vs configured share vs edited share per category, shown next to r20. r26 = edits to category weights and generation count. r3_2 = the updated config, with earlier versions kept and revertible. |
| Process 4 | r27 = 512-d hashed TF-IDF (unigram + bigram) embeddings. Deterministic, no embedding model, since the design says *tool*. r28 = PCA by power iteration. r29 = SVG scatter with pool points hollow and generated points filled. r30 = brushed or clicked generated items. r1_2 = pool with those items added. |
| Process 5 | r31 = per-category failure table, including how many training records in r13 cover each category. r32 = failure-rate bars. r33 = the chosen category. r34/r35/r36 = examples sorted worst first, their points, and a points bar chart. r37 = the user's corrected response, which can start from the r7 reference. r13_2 = training continued from the current weights with the correction added (max(5, epochs/2) epochs). Earlier versions are revertible. The user must re-run process 1 step 8 to see the effect, since the design has no step that re-evaluates after r13_2. |
| Process 6 | r38 = epoch, picked by clicking the loss chart or the table. tool_1 execute → r39 = that checkpoint's weight vector, shown as bars and downloadable as JSON. It does not replace r13, because the design gives it a new identifier. |

## 2. Libraries and architecture
- Vite + React 18 + TypeScript. Express backend run with `tsx`. `zod` validates model outputs. `vitest` for tests. No chart library: the charts are hand-written SVG so that clicking and brushing on marks is direct.
- Deterministic tools run in the browser (`src/tools/*`). Only the model calls go through the server.
- State lives in one React context and is persisted to `localStorage`, with a JSON session export.
- The model provider is `callModel()` in `server/model.ts`. It runs `claude -p --output-format json --model <alias> --tools "" --system-prompt … --json-schema …`, sends the prompt on stdin, removes `CLAUDECODE` from the environment, reads `structured_output` (falling back to parsing JSON out of `result`), and times out after 240 s.
- Models: model_1 = sonnet, model_2 = haiku, model_3 = sonnet, model_4 = haiku. Each can be overridden with an env var.
- Batching: model_2 answers 6 tasks per call; model_3 and model_4 handle 8 per call; at most 3 calls run at once.

## 3. Prompts and validation
Each operation has its own prompt and system prompt, in `server/ops.ts`:
- model_1: seeds and up to 3 demos in context, plus a per-category quota derived from the weights. The JSON schema restricts `category` to the configured names. Code then drops off-list categories and duplicates of r1 or of each other (normalised text), and caps the count. Instructions must be self-contained and answerable in under 150 words.
- model_2: "compact assistant" system prompt, answers under 150 words, 2 general demos from r2, plus the adapter-retrieved demos for each task in the trained phase. A missing id gives an empty response, which the judge step marks as not passing.
- model_3: a 1–5 rubric with 2 reference pairs. Scores are clamped and rounded; a missing id scores 1.
- model_4: the A–D definitions. The label set is enforced by both the schema and a zod enum; a missing id gets D.

## 4. Layout, styling and interaction
- Header with a round selector (showing A+B share per round), session export and reset. One tab per process, with a grey dot on tabs whose inputs don't exist yet.
- Process 1 has two columns: a sticky left panel with the editable pool r1 and demos r2 (add lines as `[category] instruction`), and on the right the config form followed by one card per step. Each card shows the actor badge (human, model and tool in different colours), the identifiers it produces, a status border, a spinner, and the step's output.
- "▶ Run round" chains every step. Each card also has its own Run / Re-run button, which clears the outputs that depend on it. Generated outputs stay visible for review in tables (rejected judge rows are greyed).
- Palette: blue primary. Grades go green → light green → orange → red. Categories use an 8-colour categorical palette.

## 5. Defaults
8 seeds, 24 generated instructions, 4 categories (writing, reasoning, coding, extraction) at weight 1, split 60/15/25, pass threshold 4, 20 epochs, learning rate 5, k = 3, RNG seed 42. The seed data has 16 tasks and 3 demonstrations, all written by me.

## 6. Verification
- `npm run build` (tsc + vite) passes. `npm test` passes 5 tool tests.
- `scripts/e2e.ts` ran every model step against the real CLI (16 instructions in about 70 s) and then every tool step from processes 3–6. Everything was reachable and produced output.
- I checked that the UI is served and that the Vite → API proxy works. I did **not** click through the UI in a browser in this session.

## 7. Did the design remind me of a published system?

Yes, partly. The structure of process 1 strongly suggested **Self-Instruct** (Wang et al., 2022/ACL 2023). There, a pool of seed tasks is sampled for in-context examples, a model generates new instructions and then instances, low-quality items are filtered out, accepted tasks are added back to the pool (bootstrapping), the model is fine-tuned on the result, and its outputs are rated on an A/B/C/D scale. It also suggested the Alpaca-style teacher → student distillation pipelines that followed.

Choices that came from that knowledge rather than from the design:
- Reading the whole process as "synthetic instruction data → fine-tune → evaluate".
- Treating r1 as a task pool that the loop grows, and sampling seeds from it.
- The **A/B/C/D rating scale** for r15 and what each grade means (from Self-Instruct's human evaluation).
- Using a judge to filter generated pairs before training, though my judge is an LLM, not Self-Instruct's heuristic and ROUGE-L filters.

The analysis processes (2–6), with linked charts, embedding projection plus brushing, error analysis by category and checkpoint selection, read to me as a generic visual-analytics tool for LLM data generation and fine-tuning. I could not pin them to a specific published system. Their concrete forms (PCA scatter, stacked grade bars, loss curves) are conventional choices of mine. Using failed test tasks as the expand signal and the demonstration-retrieval adapter as a stand-in for fine-tuning are my own inventions, forced by the constraints.
