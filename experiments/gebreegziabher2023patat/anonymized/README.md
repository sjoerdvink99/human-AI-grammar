# System X — interactive weak supervision for text

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of the Human-AI grammar design in [`design.json`](design.json). You load a table of texts, define a
label schema, and label a few rows. The app then generates **labeling functions (LFs)**, selects the good ones, trains a
label model over them, and labels every row. Matched phrases explain each prediction. Labelling more rows starts the loop
again. Side tools let you write and edit LFs, build an LF from highlighted text, train on a hand-picked LF set, change the
schema, cluster rows with LLM embeddings, label rows with an LLM, aggregate raw LF votes, and rank rows for review.

## Run

```bash
npm install
npm run dev        # API on :8787 (tsx) + web on :5173 (vite) → open http://localhost:5173
npm test           # unit tests for the deterministic tools and label model
npm run build      # typecheck + production bundle
npm start          # build, then serve dist/ and the API on :8787
```

The model steps call the local **Claude Code CLI** (`claude -p --output-format json --json-schema …`, started with
`CLAUDECODE` removed from the environment). No API key is needed. Set `CLAUDE_MODEL` to change the model (default `sonnet`).
All model calls go through one function, `callModel()` in [`server/provider.ts`](server/provider.ts). Replace that function to use another provider.

To walk through every process in a headless browser (with `npm run dev` running):
`CHROMIUM_PATH=/path/to/chrome node e2e/walkthrough.mjs [--no-llm]`.

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 | `[human generate]` r1 → r2 schema | `src/components/SchemaForm.tsx` |
| 1 | `[human assign]` r3 human labels | label chips in `src/components/DataTable.tsx`, `assignLabel` in `src/App.tsx` |
| 2 | `[tool_2 extract]` r4 primitives | `extractPrimitives` in `src/core/primitives.ts` |
| 2 | `[tool_1 generate]` r5 candidate LFs | `generateLFs` in `src/core/generate.ts` |
| 2 | `[tool_1 select]` r6 selected LFs | `selectLFs` in `src/core/generate.ts` |
| 2 | `[model_1 train]` r7 weights | `trainLabelModel` in `src/core/labelModel.ts` |
| 2 | `[model_1 assign]` r8 predictions | `predict` in `src/core/labelModel.ts` |
| 2 | `[tool_2 match]` r9 evidence spans | `evidenceSpans` in `src/core/match.ts` (yellow highlights) |
| 2 | `[human assign]` → loop | labelling a row reruns `runP2` (auto-run, debounced) or **Run pipeline**; rounds are listed in the Model tab |
| 3 | `[human select]` r10 → `[model_1 train]` r11 → `[model_1 assign]` r12 | LF checkboxes + **Train on picked LFs** (`trainPicked` in `App.tsx`), "Picked-LF model" column |
| 4 | `[human select]` r13 → `[tool_1 generate]` r5_2 | text selection popover in `DataTable.tsx` → `generateFromSpan` in `generate.ts` |
| 5 | `[human modify]` r6_2 → `[tool_2 match]` r14 | `LFEditor` in `src/components/LFPanel.tsx`, `matchSpans` in `match.ts` (outlined spans) |
| 6 | `[human select]` r15 → `[tool_2 match]` r16 | click an LF → `coveredRows` in `match.ts` → table filter |
| 7 | `[human modify]` r2_2 + r17 | `src/components/SchemaEditor.tsx`, `remapLFs` in `src/core/tools.ts` |
| 7 | `[tool_1 assign]` r3_2 → `generate` r18 → `select` r19 → `train` r20 → `assign` r21 | `applySchemaEdit` in `App.tsx`, `remapLabels` in `tools.ts` |
| 8 | `[human specify]` r22 → `[model_2 translate]` r23 → `[tool_3 assign]` r24 | `src/components/ExplorePanel.tsx` → `translateRows` in `server/ops.ts` → `kmeans` in `tools.ts` |
| 9 | `[human specify]` r25 → `[model_3 assign]` r26 | `src/components/LlmPanel.tsx` → `llmAssign` in `server/ops.ts` |
| 10 | `[human specify]` r27 → `[tool_2 match]` r28 → `[tool_3 assign]` r29 | "LF vote column" menu in `Toolbar.tsx` → `lfVotes` (`match.ts`) → `aggregateVotes` (`tools.ts`) |
| 11 | `[human specify]` r30 → `[tool_3 rank]` r31 | "Sort" menu in `Toolbar.tsx` → `rankRows` in `tools.ts` |

The representation types are in `src/core/types.ts`. Each type is commented with its design identifier.

## Labeling-function syntax

```
when word("refund") and not contains("thanks") -> billing
when regex("\bcharg\w*") or word("invoice") -> billing
```

`word()` matches a whole word or phrase. `contains()` matches a substring. `regex()` takes a JavaScript regex. All three ignore case.
