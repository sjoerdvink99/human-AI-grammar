# PLAN — System X (chains of independently prompted LM steps)

Design: `design.json` (9 processes, no references, no images, no representation descriptions).
Empty repo → proposed stack (taken as default, no confirmation wait):

- **Frontend**: Vite + React 18 + TypeScript, plain CSS. Chain view drawn as SVG (no graph library).
- **Backend**: Node + Express (TypeScript via `tsx`). One endpoint per model operation kind, all routed through
  `callModel()` in `server/model.ts`, which spawns `claude -p --output-format json` with `CLAUDECODE` removed from the env.
- **Vega-Lite rendering**: `vega-embed` for previews of `vegalite_spec_1/2`.
- **Persistence**: in-browser `localStorage` for chains and their data-layer version history. No database.

## Core idea

One generic **chain engine**: a chain (`review_chain`, a `graph`) is a list of *data layers* (nodes holding text or a
list of text) and *steps* (nodes holding an operation, a prompt template, input layers, and one output layer).
Every preset chain in the design (peer review, flashcards, metaphors, Vega-Lite debug, shorthand assistant) is a
chain definition run by the same engine. Every data layer keeps its versions (`_1`, `_2`, …) so later steps can compare.

## Representations

| identifier | type | contents | file |
| --- | --- | --- | --- |
| review_chain | `Chain` (graph: `layers[]`, `steps[]`, edges via `step.inputs`/`step.output`) | the chain being executed/edited | `src/chain/types.ts`, presets in `src/chain/presets.ts` |
| original_feedback | `Layer` (text) | a peer-feedback paragraph about a presentation | presets.ts |
| problems | `Layer` (list) | individual presentation problems | presets.ts |
| suggestions (v1, v2) | `Layer` (list, versioned) | one suggestion per problem; v2 after human edit | presets.ts |
| ideation_prompt (v1, v2) | `Step.prompt` (versioned) | instruction for the suggestion step | presets.ts |
| prompted_suggestions | version of `suggestions` produced after a prompt edit | list | engine |
| friendly_review (v1, v2) / review_from_prompt | `Layer` (text, versioned) | one friendly paragraph | presets.ts |
| city | `Layer` (text, input) | a city to visit | presets.ts |
| interaction_types | `Layer` (list) | conversation topics | presets.ts |
| english_examples / french_examples | `Layer` (list), aligned by index | example sentence pairs | presets.ts; shown as flashcards |
| concept / traits / metaphors | `Layer` text / list / list (aligned) | tutorial chain | presets.ts |
| vegalite_spec (v1, v2) | `Layer` (formal JSON) | Vega-Lite spec; v2 must parse as JSON | presets.ts, validated in server |
| visualization_constraints / relevant_constraints | `Layer` (list) | rules; relevant ⊆ given (enforced by index selection) | presets.ts, server |
| visualization_description | `Layer` (text) | NL restatement | presets.ts |
| validation | `Layer` (text, evaluation) | violations + suggested repairs | presets.ts |
| entered_text | string state in Assistant view | user text | `src/views/AssistantView.tsx` |
| shorthand_type / phrase_type | `"shorthand" \| "phrase"` | model-assigned label | server `assign` |
| expansion_options / completions | string[] | candidates to pick | AssistantView |
| expanded_text / completed_sentence | string | chosen candidate | AssistantView |

## Transformations (process order)

| # | actor op | implementation | file |
| --- | --- | --- | --- |
| P1 | model extract | step `extract_problems` (list out) | presets.ts → `runStep` → `/api/step` |
| P1 | model generate~ | step `ideate_suggestions` (map over problems) | same |
| P1 | model compose~ | step `compose_review` | same |
| P2 | human modify | `ListEditor` add/remove/edit items on suggestions layer → new version | `src/components/LayerCard.tsx` |
| P2 | model compose~ | "Run downstream" re-runs compose_review → friendly_review v2 | `src/chain/engine.ts` |
| P3 | human modify | `PromptEditor` on step → prompt v2 | `src/components/StepCard.tsx` |
| P3 | model generate~ / compose~ | "Run from here" re-runs ideation + compose | engine.ts |
| P4 | human modify | Chain view edit mode: add/remove step, add/remove layer, reconnect inputs/output; auto layout + default prompt per op | `src/components/ChainGraph.tsx`, `src/chain/edit.ts` |
| P5 | model generate~ ×2, translate~ | flashcards preset; Flashcard result panel | presets.ts, `src/components/Flashcards.tsx` |
| P6 | model generate~ ×2 | metaphors preset | presets.ts |
| P7 | model translate, extract, evaluate~, modify~ | Vega-Lite preset; extract returns indices into given rules; modify output JSON-validated; chart previews | presets.ts, server, `VegaPreview.tsx` |
| P8 | model assign → expand~ → human select → human modify (loop) | Assistant view | `AssistantView.tsx`, `/api/assign`, `/api/step` |
| P9 | model assign → generate~ → human select | Assistant view, phrase branch | same |

## Open choices (defaults taken)

- Model provider: local Claude Code CLI behind `callModel()`; model alias via `MODEL` env (default `sonnet`).
- Structured outputs: prompts ask for JSON; server extracts and validates, retries once.
- Layout: left = chain picker + chain graph (SVG, editable), right = step-by-step cards (layer outputs and step prompts editable).
- Persistence: localStorage.
