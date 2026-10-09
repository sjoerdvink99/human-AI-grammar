# PLAN — System X

The design has five processes but no goal, description, representation descriptions,
references, or images. Interpretation (taken as the default, see NOTES.md):

**System X is a visualization-repair assistant.** A user brings a *question* about a chart
that does not work, the *defective chart specification* (Vega-Lite JSON) and optional
*screenshots*. A vision-capable model translates these into an editable *intent*. A second
model role then plans documentation look-ups, a retriever matches Vega-Lite documentation,
the model summarises it and generates several candidate repaired specs, which a compiler
renders into views. The user picks one, annotates the view by drawing on it and writing
feedback; the model turns that into a feedback intent the user can edit; the history is
composed into a record that drives another round (process 4, looping). The user can also
edit any selected spec by hand against compiler feedback (process 5).

## Stack (repo was empty)

- Backend: Node 20 + Express + TypeScript (run with `tsx`), `vega` + `vega-lite` for compile/render to SVG.
- Frontend: React 18 + Vite + TypeScript, no UI library; CodeMirror-free plain `<textarea>` editor with
  a lightweight JSON highlighter overlay.
- Model provider: Claude Code CLI (`claude -p --output-format json --json-schema …`) spawned with
  `CLAUDECODE` removed, behind `callModel()` in `server/llm.ts`.
- Tests: Vitest (retrieval, execute, history compose, validation).
- Persistence: in-memory on the client (session), JSON export of the history record.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| question | `string` | user's question about the broken chart | `web/src/types.ts` |
| defective_spec | `string` (Vega-Lite JSON text) | the spec that misbehaves | `types.ts` |
| images | `ImageInput[]` (data URLs) | screenshots of the broken/desired chart | `types.ts` |
| intent | `string` | what the chart should show / fix, editable | `types.ts` |
| plans | `string[]` | retrieval plan steps (doc search queries) | `types.ts` |
| documents | `Doc[]` {id,title,section,text,score,plan} | matched Vega-Lite doc passages | `server/docs.ts` |
| summaries | `Summary[]` {docId,title,summary} | per-document relevant summary | `types.ts` |
| candidate_specs / revised_specs | `Candidate[]` {id,spec,rationale} | 3 alternative repaired specs | `types.ts` |
| candidate_views / revised_views | `ExecResult` {svg,errors,warnings} per candidate | rendered views | `server/execute.ts` |
| selected_spec / revised_spec | `Candidate` + edit versions | chosen spec | `types.ts` |
| selected_view / revised_view | SVG string | chosen view | `types.ts` |
| annotation | `Annotation[]` {kind:'rect'\|'path', points, label} in view coords | drawn on the view | `web/src/AnnotationCanvas.tsx` |
| feedback_text | `string` | free text feedback | `types.ts` |
| feedback_intent | `string` (versions _1→_2 kept) | model-composed, user-edited revision intent | `types.ts` |
| historical_context | `HistoricalContext` {question, originalIntent, rounds[{spec, feedbackIntent}]} | composed record | `server/history.ts` |
| compiler_feedback | `CompilerFeedback` {ok, errors[], warnings[]} | output of compile | `server/execute.ts` |

## Transformations

| # | actor op | function / component | file |
| --- | --- | --- | --- |
| P1 | model_1 translate~ | `translateIntent()` POST /api/intent | `server/model.ts` |
| P1 | human modify | intent textarea | `web/src/App.tsx` (ProblemPanel) |
| P2/P4 | model_2 generate~ (plans) | `generatePlans()` POST /api/plans | `server/model.ts` |
| P2/P4 | tool_1 match | `matchDocuments()` POST /api/match | `server/docs.ts` |
| P2/P4 | model_2 compose~ (summaries) | `summarizeDocuments()` POST /api/summaries | `server/model.ts` |
| P2/P4 | model_2 generate~ (specs) | `generateSpecs()` POST /api/specs | `server/model.ts` |
| P2/P4/P5 | tool_2 execute | `executeSpec()` POST /api/execute | `server/execute.ts` |
| P3/P4 | human select | candidate gallery click | `web/src/Gallery.tsx` |
| P3/P4 | human specify | `AnnotationCanvas` + feedback textarea | `web/src/AnnotationCanvas.tsx` |
| P3/P4 | model_2 compose~ (feedback intent) | `composeFeedbackIntent()` POST /api/feedback-intent | `server/model.ts` |
| P3/P4 | human modify | feedback intent textarea | `web/src/RefinePanel.tsx` |
| P3/P4 | tool_3 compose | `composeHistory()` POST /api/history | `server/history.ts` |
| P4 | loop | "Revise with history" button re-runs pipeline from historical_context | `App.tsx` |
| P5 | tool_2 execute / human modify loop | spec editor + "Compile" | `web/src/SpecEditor.tsx` |

model_1 (vision translator) and model_2 (repair agent) are separate roles with separate system prompts.

## Open choices and defaults

- Spec language: Vega-Lite v5. Doc corpus: hand-written local Vega-Lite reference passages.
- Retrieval: BM25 over passages, top-3 per plan, deduplicated.
- 3 candidates per round.
- Layout: three columns (Problem → Pipeline → Refine), spec editor under the refine view.
- Images passed to the CLI as temp files read with the `Read` tool.
