# System X — chains of independently prompted language-model steps

![Screenshot of the rebuilt app](screenshot.webp)

Built from the design in `design.json`. Each chain is a graph of **data layers** (text, list of text, or code) and **model steps** (one prompt each).
You can run the whole chain, one step, or a step and everything after it. You can read and edit every intermediate layer and every step prompt; edits are saved as new versions you can compare. You can also rewire the chain in a visual editor.

## Run

```bash
npm install
npm run dev        # API on :8787 + Vite on :5173 → open http://localhost:5173
# or
npm start          # build, then serve app + API on http://localhost:8787
```

Model calls use the locally installed Claude Code CLI (`claude -p --output-format json`, launched with `CLAUDECODE` unset).
Settings: `MODEL` (default `sonnet`) and `CLAUDE_BIN` (default `claude`). To use a different provider, replace `callModel()` in `server/model.ts`.

Checks: `npm run typecheck`, `npm test` (unit tests for the engine, editing, and validators), `npm run smoke` (runs every chain and the assistant against the running server).

## Design → code

| Process | Transformation | Implemented by |
| --- | --- | --- |
| 1 Rewrite peer feedback | `[model extract]` feedback → problems* | step `extract_problems` in `src/chain/presets.ts` (`reviewChain`) → `runStep` in `server/ops.ts` |
| | `[model generate]~` problems* → suggestions* | step `ideation` (one call per problem, `eachOver`) |
| | `[model compose]~` → friendly_review | step `compose_review` |
| 2 Revise intermediate suggestions | `[human modify]` suggestions_1 → suggestions_2 | `LayerCard` list editor → `writeLayer(..., "human")` in `src/chain/engine.ts` |
| | `[model compose]~` → friendly_review_2 | "Run downstream" on the layer → `downstreamOfLayer` / `useChain.runDownstream` |
| 3 Revise a step prompt | `[human modify]` ideation_prompt_1 → _2 | `StepCard` prompt editor → `writePrompt` (prompt versions kept) |
| | `[model generate]~`, `[model compose]~` | "Save & run from here" → `fromStep` / `useChain.runFrom` |
| 4 Edit chain structure | `[human modify]` review_chain_1 → _2 | "Edit chain" → `ChainGraph` inspector; `src/chain/edit.ts` (`addStep`, `addLayer`, `removeStep`, `removeLayer`, `toggleInput`, `setOutput`, `refreshStep` resets step defaults, `layout`) |
| 5 Create travel flashcards | `[model generate]~` city → interaction_types* | `flashcardChain` step `propose_topics` |
| | `[model generate]~` → english_examples* | step `write_examples` (per topic) |
| | `[model translate]~` → french_examples* | step `translate_french` (per sentence, aligned); `Flashcards` in `src/components/Results.tsx` |
| 6 Generate metaphors | `[model generate]~` ×2 | `metaphorChain` steps `propose_traits`, `write_metaphor`; `Metaphors` table |
| 7 Debug a Vega-Lite spec | `[model translate]` spec → description | `vegaChain` step `describe_spec` |
| | `[model extract]` → relevant_constraints* | step `extract_rules` (`outputKind: "subset"`: the model returns indices, so the result is always a subset of the given rules) |
| | `[model evaluate]~` → validation | step `check_rules` |
| | `[model modify]~` spec_1 → spec_2 | step `repair_spec` (rewrites the spec layer in place; output must be valid JSON); `VegaResult` shows before and after charts |
| 8 Expand ambiguous shorthand | `[model assign]` → shorthand_type | `AssistantView` `assist()` → `/api/step` op `assign`, label restricted to {shorthand, phrase} |
| | `[model expand]~` → expansion_options* | op `expand`, `ASSISTANT_PROMPTS.expand` |
| | `[human select]` → expanded_text; `[human modify]` → entered_text (loop) | `choose()` puts the expansion back in the editable text box; press Assist again |
| 9 Autocomplete a phrase | `[model assign]` → phrase_type; `[model generate]~` → completions*; `[human select]` → completed_sentence | same view, phrase branch |
