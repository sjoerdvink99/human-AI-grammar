# PLAN — System X

The design has no goal, description, representation descriptions, references or images. Everything
below is inferred from the structure of the five expressions. The reading that fits best is an
**LLM-judge workbench**. A user builds an evaluator (criterion + label space), labels a few example
texts by hand, runs a two-pass LLM judge over them, and sees how well the judge agrees with the
human labels. The user then refines the evaluator and runs it again (the loop), and finally deploys it to a
whole table (processes 3/4). Process 1 uses categorical labels, process 2 uses numeric (scale) labels,
and process 5 is a template gallery that seeds an evaluator.

## Stack (empty repo → minimal)
- Node 20, zero runtime dependencies: `node:http` server, ES modules.
- Vanilla JS single-page frontend in `public/`.
- `node:test` for tests, `node --check` as the build/syntax check.
- Model provider: `claude -p --output-format json` with `CLAUDECODE` removed, behind `callModel()` in `src/llm.mjs`.
- Persistence: browser `localStorage` (workbench state + round history). The server is stateless.

## Representations

| id | type | contents | file |
|---|---|---|---|
| r1 / r16 | `Item[]` `{id,text}` | example texts to judge | public/app.js, src/pipeline.mjs |
| r2 / r17 | `TaskContext` `{task_name, task_description}` | what the texts are / where they come from | same |
| r3 | `CategoricalSpec` `{name, criterion, categories[{name,definition}], guidelines}` | evaluator definition | same |
| r18 | `NumericSpec` `{name, criterion, scale{min,max}, anchors[{value,description}], guidelines}` | evaluator definition | same |
| r4 | `{[itemId]: category}` | human labels (categorical) | same |
| r19 | `{[itemId]: number}` | human labels (numeric) | same |
| r5 / r20 | `'haiku'|'sonnet'|'opus'` | chosen judge model | same |
| r6 / r21 | `JudgePrompt[]` `{itemId, system, prompt, model}` | composed per-item judge prompt | src/pipeline.mjs |
| r7 / r22 | `{itemId, text}[]` | judge's free-text judgment | src/pipeline.mjs |
| r8 / r23 | `{itemId, text}[]` | extracted rationale (key evidence) | src/pipeline.mjs |
| r9 / r24 | `{itemId, scores{label:0..1}}[]` | support score per label | src/pipeline.mjs |
| r10 / r25 | `{itemId, label}[]` | preliminary label = argmax(r9) | src/pipeline.mjs |
| r11 / r26 | `JudgePrompt[]` | r6 rewritten as a verification prompt that includes r8 and r10 | src/pipeline.mjs |
| r12 / r27 | `{itemId, text}[]` | verification judgment | src/pipeline.mjs |
| r13 / r28 | `{itemId, scores}[]` | support scores after verification | src/pipeline.mjs |
| r14 / r29 | `{itemId, label}[]` | final label = argmax(r13) | src/pipeline.mjs |
| r15 / r30 | `AgreementTable` `{rows[], metrics}` | human vs judge per item + accuracy/kappa/MAE/correlation | src/metrics.mjs |
| r31 / r34 | `Table` `{columns, rows}` | uploaded CSV | src/csv.mjs |
| r32 / r35 | `CompiledEvaluator` | executable evaluator config (prompt template, output schema, parser) | src/evaluator.mjs |
| r33 / r36 | `Table` | input table + label column (+ rationale) | src/evaluator.mjs |
| r37 | `Template[]` | template library | src/templates.mjs |
| r38 | `Template` | chosen template | public/app.js |
| r39 | spec (categorical or numeric) | extracted evaluator | src/templates.mjs |
| r40 | `Item[]` | extracted example texts | src/templates.mjs |

## Transformations (process 1; process 2 is identical with numeric labels)

| step | actor op | function / component | file |
|---|---|---|---|
| 1 | human specify | context + spec forms | public/app.js `renderSetup` |
| 2 | human assign | per-item label buttons (P1) / number input (P2) | public/app.js `renderItems` |
| 3 | human select | judge-model toggle | public/app.js `renderSetup` |
| 4 | tool compose | `composeJudgePrompts` | src/pipeline.mjs |
| 5 | model generate ~ | `generateJudgments` | src/pipeline.mjs |
| 6 | model extract ~ | `extractRationales` | src/pipeline.mjs |
| 7 | model evaluate | `scoreJudgments` | src/pipeline.mjs |
| 8 | tool select | `selectLabels` | src/pipeline.mjs |
| 9 | tool modify | `modifyPrompts` | src/pipeline.mjs |
| 10 | model generate ~ | `generateJudgments` (verification prompts) | src/pipeline.mjs |
| 11 | model evaluate | `scoreJudgments` | src/pipeline.mjs |
| 12 | tool select | `selectLabels` | src/pipeline.mjs |
| 13 | tool evaluate | `evaluateAgreement` | src/metrics.mjs |
| 14 | human modify (loop) | "Refine & run again" goes back to setup; earlier rounds kept | public/app.js |

P3/P4: `translateEvaluator` (tool translate) → `executeEvaluator` (tool execute), in src/evaluator.mjs, using the
spec from the P1/P2 workbench plus an uploaded CSV.
P5: template gallery (human select) → `extractTemplate` (tool extract).

## Images
None.

## Open choices (defaults taken)
- Provider: Claude Code CLI; default model haiku.
- Persistence: localStorage.
- Layout: tabs per process; the workbench has a setup column on the left and run/results on the right.
- `tool execute` in P3/P4 runs the compiled prompt template through the same provider function. A compiled LLM
  evaluator cannot be executed without a model. The orchestration and parsing are deterministic.
