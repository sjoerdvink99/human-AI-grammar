# PLAN — System X

The design has 15 processes, no goal, no descriptions, no representation descriptions, no references and no images.
Everything below about *content* is inferred and taken as the default (no confirmation was waited for, per the experiment instructions).

## Interpretation

`source_code` (artifact formal) executed by a tool into `source_rendering` (artifact visual), with a `history` graph of versions
that the human selects from and that every model step writes back into, reads as a **node-based creative-coding environment**:
each node of the history graph is one version of a p5.js sketch plus its rendering; edges are the operations (prompt modification,
semantic parameterisation, branch/duplicate, merge, extraction, comparison-driven modification).

## Stack (empty repo → minimal)

- Frontend: Vite + React + TypeScript, `@xyflow/react` for the history node-link view, plain CSS.
- Backend: Node + Express (plain ESM JS). One function `callModel()` in `server/model.js` wraps the provider;
  default provider runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment.
- Execution tool (`tool_2 execute`): p5.js run in a sandboxed `<iframe sandbox="allow-scripts">`; the canvas is captured as a PNG
  data URL (the `rendering`) and runtime errors are reported back.
- Persistence: the history graph is kept in `localStorage` (thumbnails are downscaled JPEGs).

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| source_code | `string` (p5.js JS) | a full p5 sketch with `setup()`/`draw()` | `src/types.ts` (`HistoryNode.code`) |
| source_rendering, modified_rendering, parameterized_rendering, duplicate_rendering, merged_rendering, extracted_rendering, comparison_modified_rendering | `Rendering {image, error}` | PNG data URL of the canvas, runtime error | `src/types.ts`, `src/execute.ts` |
| history | `History {nodes, edges}` | graph of `HistoryNode` (code, rendering, kind, prompt, versions) and `HistoryEdge` (operation, label) | `src/types.ts`, `src/history.ts` |
| source_selection, branch_source_selection, extraction_source_selection, regeneration_operator_selection, deletion_selection, comparison_target_selection | `string` node id | single selected node | `src/App.tsx` (`selectedIds`) |
| merge_selection, comparison_selection | `string[]` node ids | ≥2 selected nodes | `src/App.tsx` (`selectedIds`) |
| modification_prompt, extraction_prompt, comparison_modification_prompt | `string` | natural-language instruction | `src/components/ActionPanel.tsx` |
| modification_request, autocomplete_request, semantic_generation_request, merge_request, extraction_request, comparison_request, comparison_modification_request, regeneration_request | request record `{code(s), prompt, ...}` | JSON body POSTed to the backend | `src/api.ts` |
| modified_code, parameterized_code, duplicate_code, merged_code, extracted_code, comparison_modified_code | `string` | p5 sketch (validated: must define `setup` or `draw`) | `server/prompts.js` (`validateSketch`) |
| prompt_suggestions | `string[]` | 3–5 completions of the current prompt | `server/prompts.js` |
| selected_suggestion | `string` | one chosen completion | `src/components/PromptInput.tsx` |
| semantic_map | `SemanticDimension[]` `{name, description, min, max, default, step, lowLabel, highLabel}` | semantic axes for the prompt, validated (2–5 items, min<max) | `server/prompts.js`, `src/types.ts` |
| semantic_controls | sliders rendered from semantic_map | | `src/components/ParamControls.tsx` |
| semantic_parameter_values | `Record<string, number>` | slider values | `src/components/ParamControls.tsx` |
| global_variables | `GlobalVar[]` `{name, value, line}` | top-level numeric `let/const/var` declarations | `src/params.ts` |
| global_controls | sliders/number inputs | | `src/components/ParamControls.tsx` |
| global_parameter_values | `Record<string, number>` | | `src/components/ParamControls.tsx` |
| branch_operation | `"duplicate" \| "branch"` | duplicate as sibling or as child | `src/components/ActionPanel.tsx` |
| merge_source_codes, comparison_codes | `string[]` | codes of the selected nodes | `src/App.tsx` |
| merge_prompt | `string` | model-written merge plan, shown on the merged node | `server/prompts.js` |
| comparison_summary | `string` | model-written comparison of the selected sketches | `src/components/ComparisonPanel.tsx` |

## Transformations (process order)

| P | actor op | function / component | file |
| --- | --- | --- | --- |
| 1 | tool_2 execute | `executeSketch()` | `src/execute.ts` |
| 1 | tool_1 compose | `addNode()` (root) via "Add sketch" | `src/history.ts`, `src/App.tsx` |
| 2 | human select | click node in `HistoryView` | `src/components/HistoryView.tsx` |
| 2 | tool_1 extract | `getNode(...).code` | `src/history.ts` |
| 2 | human specify | prompt field in "Modify" | `src/components/ActionPanel.tsx` |
| 2 | tool_1 compose | `api.modify()` request record | `src/api.ts` |
| 2 | model modify ~ | `POST /api/modify` → `modifyCode` | `server/prompts.js` |
| 2 | tool_2 execute, tool_1 compose | `runAndAdd()` | `src/App.tsx` |
| 3 | tool_1 compose, model generate ~ | `api.autocomplete()` → `POST /api/autocomplete` | `src/api.ts`, `server/prompts.js` |
| 3 | human select, tool_1 compose | click a suggestion → prompt + completion | `src/components/PromptInput.tsx` |
| 4 | model generate ~ (semantic map) | `POST /api/semantic-map` | `server/prompts.js` |
| 4 | tool_1 compose, model generate ~ (parameterized code) | `POST /api/semantic-code` | `server/prompts.js` |
| 4 | tool_2 execute, tool_1 translate, tool_1 compose | `runAndAdd()` + `ParamControls` | `src/App.tsx`, `src/components/ParamControls.tsx` |
| 5 | human specify, tool_1 modify, tool_2 execute (loop) | semantic slider → `setSemanticValues()` → re-execute | `src/params.ts`, `src/App.tsx` |
| 6 | tool_1 extract, tool_1 translate | `extractGlobals()` → sliders | `src/params.ts`, `ParamControls` |
| 7 | human specify, tool_1 modify, tool_2 execute (loop) | global slider → `setGlobalValues()` → re-execute | `src/params.ts`, `src/App.tsx` |
| 8 | human select, human specify (categorical), tool_1 extract, tool_2 execute, tool_1 compose | "Duplicate / Branch" buttons | `ActionPanel`, `App.tsx` |
| 9 | human modify, tool_2 execute (loop) | code editor on duplicate nodes + "Run" | `src/components/CodePanel.tsx` |
| 10 | human select (multi), tool_1 extract, compose, model generate ~ ×2, execute, compose | "Merge" → `/api/merge-prompt`, `/api/merge-code` | `ActionPanel`, `server/prompts.js` |
| 11 | select, extract, specify, compose, model extract ~, execute, compose | "Extract" | `ActionPanel`, `server/prompts.js` |
| 12 | select (multi), extract, compose, model extract ~ | "Compare" → `/api/compare` | `ComparisonPanel`, `server/prompts.js` |
| 13 | select target in summary, extract, specify, compose, model modify ~, execute, compose | target buttons in `ComparisonPanel` | `ComparisonPanel`, `App.tsx` |
| 14 | select operator (edge), extract parent code + prompt, compose, model modify ~, execute, tool_1 modify | click edge → "Regenerate" → node gets a new version (older kept) | `HistoryView`, `App.tsx` |
| 15 | human select, tool_1 modify | "Delete" | `ActionPanel`, `src/history.ts` |

## Images
None in the design.

## Open choices (default taken)
- Code language: p5.js (JS) sketches. Model: `claude -p` with model alias `sonnet` (env `MODEL` overrides).
- Layout: left = history graph (main view), right = inspector (rendering, code, controls, actions); comparison summary as an overlay panel.
- Persistence: localStorage. No auth.
- Slider tweaks (P5/P7) and code edits (P9) update the node in place (design loops back to the same identifiers), no new node.
- Regeneration (P14) is a `tool modify`, so it replaces the node's current version while keeping earlier versions selectable.
