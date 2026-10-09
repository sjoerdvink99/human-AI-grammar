# PLAN — "System X" node-based creative coding environment

Design: `design.json` (15 processes, no references, no images, no representation descriptions —
all representation contents below are inferred from the goal/description).

## Stack (repository was empty — default chosen)

- **Frontend**: Vite + React + TypeScript; `@xyflow/react` for the exploration graph;
  CodeMirror (`@uiw/react-codemirror` + `@codemirror/lang-javascript`) for code.
- **tool_2**: p5.js (the "JavaScript graphics library"), served locally from the `p5` npm package,
  run in sandboxed `<iframe srcdoc>` (one per sketch); runtime errors posted back to the app.
- **Backend (tool_1 backend)**: Express (TypeScript, run with `tsx`), stateless; every model step is an
  endpoint whose prompt is built only from the representations in the preceding state.
- **model**: `callModel()` in `server/model.ts` — the *only* provider function. Spawns
  `claude -p --output-format json` with `CLAUDECODE` removed from the env, prompt on stdin.
  Swap provider by replacing this function.
- **Persistence**: exploration history saved to `localStorage` (plus JSON export/import of the whole graph).
- **Tests**: vitest for deterministic tool_1 code (global-variable extraction/rewriting, graph ops, JSON parsing).

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| source_code, modified_code, parameterized_code, duplicate_code, merged_code, extracted_code, comparison_modified_code, merge_source_codes*, comparison_codes*, comparison_target_code, extraction_source_code | `string` (p5.js code) on `SketchNode.code` | executable p5 sketch with `setup()`/`draw()` | `src/types.ts` |
| *_rendering | iframe `SketchFrame` | live canvas of the code + runtime error state | `src/components/SketchFrame.tsx` |
| history | `History {sketches, operators}` | graph: sketch nodes and operator nodes (operator = edge-with-content from source sketch(es) to result sketch) | `src/types.ts`, `src/history.ts` |
| *_selection | `selectedIds: string[]` / `selectedOperatorId` | references into history (1 sketch, 2 sketches, or 1 operator) | `src/App.tsx` |
| modification_prompt, extraction_prompt, comparison_modification_prompt | `string` | prompt text field in the Inspector | `src/components/PromptBox.tsx` |
| modification_request, autocomplete_request, semantic_generation_request, merge_request, extraction_request, comparison_request, comparison_modification_request, regeneration_request | request record `{code(s), prompt, ...}` → model prompt | built in `server/prompts.ts` | `server/prompts.ts` |
| prompt_suggestions* / selected_suggestion | `string[]` (≤3) / `string` | continuation chips under the prompt field | `PromptBox.tsx` |
| semantic_map | `SemanticMapping[] {phrase, variable, min, max, value, description}` | validated JSON from model; variables must exist as top-level numeric globals in generated code | `src/types.ts`, `server/routes.ts` |
| semantic_controls / semantic_parameter_values | sliders labelled with prompt phrases / slider values | `src/components/Controls.tsx` |
| global_variables | `GlobalVar[] {name, value, kind, line}` | parsed top-level numeric declarations | `src/globals.ts` |
| global_controls / global_parameter_values | sliders labelled with variable names / values | `Controls.tsx` |
| branch_operation | `'duplicate' \| 'branch'` | two buttons | `Inspector.tsx` |
| merge_prompt | `string` | stored on merge operator node, shown in graph | `types.ts` |
| comparison_summary | `{semantic, visual, code}` strings | Comparison panel | `src/components/ComparePanel.tsx` |

## Transformations (process order)

| Process | Step | Implementation |
| --- | --- | --- |
| 1 Initialize | tool_2 execute / tool_1 compose | "New sketch" (blank / example / import .js) → `addRoot()` in `history.ts`, rendered by `SketchFrame` |
| 2 Modify | human select | click sketch node |
|  | tool_1 extract | `getSketch()` |
|  | human specify | PromptBox (mode *Modify*) |
|  | tool_1 compose + model modify~ | `POST /api/modify` → `modifyPrompt()` + `callModel()` |
|  | tool_2 execute + tool_1 compose | new child sketch + operator node via `addDerived()` |
| 3 Autocomplete | compose + model generate~ | debounced `POST /api/autocomplete` while typing (≤3 suggestions) |
|  | human select + compose | click suggestion chip → appended to prompt |
| 4 Semantic mapping | model generate~ (map) | `POST /api/semantic` step 1 `semanticMapPrompt()` |
|  | compose + model generate~ (code) | step 2 `semanticCodePrompt()`; validated against map |
|  | tool_2 execute / translate / compose | new sketch node with `semanticMap` → semantic sliders |
| 5 Adjust semantic params | human specify → tool_1 modify → execute (loop) | slider → `setGlobalValue()` → iframe re-renders |
| 6 Global controls | tool_1 extract / translate | `extractGlobals()` → global sliders on every sketch |
| 7 Adjust globals | loop | slider → `setGlobalValue()` |
| 8 Duplicate / branch | select, specify (categorical), extract, execute, compose | Inspector buttons "Duplicate" / "Branch" → `duplicateSketch()` |
| 9 Direct code edit | human modify → execute (loop) | CodeMirror in Inspector, debounced re-render |
| 10 Merge | select 2 → extract → compose → model generate~ (merge prompt) → model generate~ (code) → execute → compose | `POST /api/merge` (two model calls, separate prompts) |
| 11 Extract property | select, extract, specify, compose, model extract~, execute, compose | PromptBox mode *Extract property* → `POST /api/extract` |
| 12 Compare | select 2 → extract → compose → model extract~ | "Compare" → `POST /api/compare` → ComparePanel |
| 13 Reuse comparison | select target, specify (prefilled from summary), compose, model modify~, execute, compose | ComparePanel "Apply to target" → `POST /api/modify` (kind `compare-modify`) |
| 14 Regenerate | select operator → extract → compose → model modify~ → execute → tool_1 modify | click operator node → "Regenerate" → reruns same endpoint, replaces only the result sketch's code |
| 15 Prune | select → tool_1 modify | "Delete" → `deleteSketch()` reconnects children to parent(s) |

## Open choices (defaults taken)

- Layout: toolbar top, graph canvas centre, Inspector (selected sketch/operator) right, comparison panel bottom-left overlay.
- Multi-select: shift/cmd-click for two sketches (merge / compare).
- Model: CLI default model for code steps; `haiku` for autocomplete (latency). Overridable with env vars.
- Generated-code validation: strip fences, syntax-check with `new Function`, require `setup`/`draw`; one retry with the error message.
- Persistence: localStorage + export/import JSON.
