# PLAN — System X (Vega-Lite visualization debugger)

The design has no references and no images. The repository is empty except for `design.json`.

## Stack (default chosen, not confirmed — experiment mode)
- **Backend**: Node 20 + Express, TypeScript run with `tsx`. `server/`
- **Frontend**: React 18 + Vite + TypeScript. `web/`
- **Rendering / compiler (tool_2)**: `vega`, `vega-lite`, `vega-embed` (browser), plus `vega-lite` compile on the server to validate model output.
- **Code editor**: CodeMirror 6 (`@uiw/react-codemirror` + `@codemirror/lang-json`) for syntax highlighting.
- **Model provider**: one function `callModel()` in `server/llm.ts`, which spawns `claude -p --output-format json` with `CLAUDECODE` removed from the environment. model_1 (multimodal) passes image file paths and the `Read` tool. model_2 (LLM) runs text-only with no tools.
- **Vector DB (tool_1)**: a local knowledge base of Vega-Lite docs, GitHub issues, and Stack Overflow posts (`server/kb/corpus.json`, written by hand). Embedding is TF-IDF with hashed vocabulary and L2 norm, behind `embed()` so it can be swapped. Search is cosine top-k (k=5 per plan).
- **Example data**: the `vega-datasets` npm package is served at `/data/`, so specs that use `data/cars.json` render offline.
- **Persistence**: session state lives in the browser (React state). Uploaded images go to `uploads/`.

## Representations
| id | type | contents | file |
|---|---|---|---|
| question | `string` | debugging question | web/src/types.ts (`Session.question`) |
| defective_spec | `string` (JSON VL) | broken spec | `Session.defectiveSpec` |
| images | `UploadedImage[]` | screenshots/sketches | `Session.images` |
| intent | `string` | intended-result description, image-derived parts marked `[from image]` | `Session.intent` |
| plans | `Plan[]` (exactly 3) | {title, approach} | `Round.plans` |
| documents | `Doc[][]` (5 per plan) | {id, source: docs/github/stackoverflow, title, text, score} | `Round.documents` |
| summaries | `string[]` (1 per plan) | useful knowledge | `Round.summaries` |
| candidate_specs / revised_specs | `Candidate[]` | {planIndex, spec, explanation, valid, errors} | `Round.candidates` |
| candidate_views / revised_views | rendered vega-embed views | `CandidateView` component | web/src/components/ChartView.tsx |
| selected_spec / revised_spec | `string` | chosen candidate spec, editable | `Session.selected` |
| selected_view / revised_view | rendered view | `ChartView` | |
| annotation | `Shape[]` | pen/rect/arrow/note shapes in pixel coords plus data coords inverted through the chart scales | web/src/components/AnnotationCanvas.tsx |
| feedback_text | `string` | user's written feedback | `Session.feedbackText` |
| feedback_intent | `string` (versioned: draft → edited) | composed instruction | `Session.feedbackIntent` |
| historical_context | `HistoricalContext` record | {question, defectiveSpec, intent, rounds:[{selectedSpec, feedbackIntent, plans, summaries}]} | server/context.ts (`composeHistoricalContext`) |
| compiler_feedback | `{logs: Log[], dataflow: Dataset[]}` | compiler warnings/errors + dataset names, row counts, samples | web/src/components/SpecEditor.tsx |

## Transformations
| process | step | function / component | file |
|---|---|---|---|
| P1 | model_1 translate~ | `translateIntent()` → POST /api/translate | server/steps.ts |
| P1 | human modify | editable Intent card | web/src/components/IntentPanel.tsx |
| P2/P4 | model_2 generate~ (plans) | `generatePlans()` → /api/plans | server/steps.ts |
| P2/P4 | tool_1 match | `retrieve()` → /api/retrieve | server/kb/vectorstore.ts |
| P2/P4 | model_2 compose~ (summaries) | `summarizeDocuments()` → /api/summaries | server/steps.ts |
| P2/P4 | model_2 generate~ (specs) | `generateSpecs()` → /api/specs, each output validated with the vega-lite compiler and repaired once on failure | server/steps.ts |
| P2/P4 | tool_2 execute | `ChartView` (vega-embed) | web/src/components/ChartView.tsx |
| P3/P4 | human select | click on a candidate card in the gallery | web/src/components/CandidateGallery.tsx |
| P3/P4 | human specify | sketch on the chart plus a feedback textarea | AnnotationCanvas.tsx, FeedbackPanel.tsx |
| P3/P4 | model_2 compose~ (feedback) | `composeFeedback()` → /api/feedback | server/steps.ts |
| P3/P4 | human modify | editable feedback-intent field | FeedbackPanel.tsx |
| P3/P4 | tool_3 compose | `composeHistoricalContext()` → /api/context | server/context.ts |
| P4 | loop | confirming feedback starts the next round from historical_context. Earlier rounds stay as tabs | web/src/App.tsx |
| P5 | tool_2 execute / human modify loop | the "Open in editor" modal re-compiles live on every edit | SpecEditor.tsx |

## Open choices and defaults
- Layout: a three-column workspace (Input & Intent | Knowledge (plans/docs/summaries) | Candidates & Feedback). The editor opens as a full-screen modal.
- Model: `sonnet` by default, overridable with the `CLAUDE_MODEL` env var.
- `tool_3` appears only in processes 3 and 4. It is deterministic record assembly.
- No steps were added.
