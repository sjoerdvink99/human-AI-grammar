# NOTES: decisions the design did not determine

The design gives five process expressions and their connections. It has no goal, no system or process
descriptions, no representation descriptions, no references, and no images. Everything below is my choice.

## Domain and interpretation

- **What the system is for.** `defective_spec` (formal), `question`, and `images`, followed by candidate specs
  that a tool *executes* into *views* and a *compiler* that gives feedback, suggested a visualization-spec repair
  assistant. I chose **Vega-Lite v5** as the formal language. It is declarative JSON, it compiles
  deterministically, and it renders server-side without a browser.
- **question_1**: free text from the user about what is wrong.
- **defective_spec_1**: Vega-Lite JSON text. It is not validated on input, because it is meant to be broken.
- **images_1**: optional screenshots (upload, drag-and-drop, or paste). If there are none, the model is told so.
- **intent_1**: prose. Downstream states contain only `intent_1`, not the defective spec, so I tell model_1 to write a
  *self-contained* intent. It must name the data source (quoting short inline data verbatim), the field names and types,
  and the defects. The UI says "later steps only see this".
- **plans**: 3–6 short documentation search queries.
- **documents**: passages from a **local, hand-written Vega-Lite reference corpus** (39 passages, `server/corpus.ts`),
  each linked to the matching page on the official docs site. Documents are not fetched live.
- **summaries**: 1–3 sentences per document, limited to what is relevant. Summaries with unknown document ids are dropped.
- **candidate_specs / revised_specs**: exactly **3** alternatives, each with a one-sentence rationale that cites doc ids.
  Each must parse as a JSON object (`normalizeSpec`). Ones that don't parse are discarded. Compile errors and warnings
  are not filtered out; they appear as badges on the cards.
- **candidate_views / selected_view**: SVG rendered on the server.
- **annotation**: a list of `{kind: rect|path|point, points, label?}` in view pixel coordinates. You can add an optional
  text label to each, through a `prompt()` dialog.
- **feedback_intent**: prose revision instructions. `_1` is the model's version and `_2` is the user's edit. Both are kept,
  so "revert to model version" works.
- **historical_context**: `{question, intent, rounds: [{round, spec, feedbackIntent}]}`. tool_3 appends one round per
  revision. Process 4's loop returns to the same id with a longer record.
- **compiler_feedback**: `{ok, errors[], warnings[]}`, collected from the vega-lite/vega loggers and from thrown
  exceptions, plus JSON parse errors.

## Process wiring and triggers

- Process 1 → 2 is manual ("Find fixes"). The steps inside process 2 then run automatically in sequence. If a step
  fails, it shows a retry button that resumes from that step.
- Process 3 starts when a candidate is selected. Process 4 starts from "Revise with this feedback", which runs
  tool_3 compose and then the whole plan → match → summarise → generate → execute chain on the history.
- Each run of process 2 or 4 is a **round tab** (Round 0 from the intent, Round n as a revision), so earlier rounds
  stay available to compare and to select from.
- Selecting from round 0 uses `intent_1` as context for feedback composition (process 3). Selecting from a later
  round uses that round's historical context (process 4). "Revise" always appends to the latest history, even when the
  selection comes from an earlier round.
- Process 5 (manual edit ⇄ compile) works on whatever spec is selected: `selected_spec` or `revised_spec`. The design
  only connects it to `selected_spec_1`. A successful compile becomes the current spec and view, so the next feedback
  round uses the edited spec. Every version is kept in a "load version…" menu. Compiling also clears annotations,
  because they refer to the old view.
- "Regenerate candidates" re-runs only the generate and execute steps. "Re-translate intent" regenerates the intent.

## Model prompts and provider

- Everything goes through `callModel()` in `server/llm.ts`. It spawns `claude -p <prompt> --output-format json
  --json-schema <schema> --system-prompt <role prompt> --no-session-persistence --tools ""` with `CLAUDECODE` deleted from
  the environment. It reads `structured_output`, and falls back to extracting JSON from `result`.
- Images (screenshots, and the annotated view) are written to a temporary directory. The CLI gets `--tools Read
  --allowedTools Read --add-dir <tmp>`, and the prompt lists the file paths.
- model_1 and model_2 have separate system prompts: "intent translator" and "Vega-Lite repair agent". Each operation
  has its own prompt and JSON schema in `server/model.ts`. The model is whatever the CLI defaults to, and can be changed
  with `SYSTEMX_MODEL`.
- Feedback composition gets the view as a PNG with the annotations drawn in magenta and numbered, plus a text list of
  annotation bounding boxes, so the model can tell which chart element each mark points at.

## Libraries and formats

- Node 20, Express 5, TypeScript run with `tsx`. React 18 with Vite. No UI or state library: `useState` only.
- `vega` + `vega-lite` for tool_2. Relative `data/...` URLs resolve against vega-datasets on jsDelivr
  (`SYSTEMX_DATA_BASE`).
- BM25 (k1 = 1.2, b = 0.75) written by hand, top-3 per plan, deduplicated, at most 8 documents.
- The spec editor is a textarea with a hand-written JSON highlighting overlay instead of CodeMirror or Monaco, to keep
  dependencies small.
- Vitest for unit tests of the tool steps. Playwright (dev only) for the UI smoke script.
- No persistence: state lives in the browser session. The historical context can be viewed and copied as JSON.

## Layout and styling

- Three columns: **1 Problem** (process 1), **2 Candidate fixes** (processes 2 and 4: step tracker, collapsible plans,
  documents with BM25 scores and summaries, candidate gallery), and **3 Refine** (processes 3, 4, 5: annotation
  canvas with box, freehand, and pin tools plus undo and clear, feedback, feedback intent, spec editor, compiler
  feedback, history record).
- Each control has a small monospace tag naming its grammar actor and operation (e.g. `model_2 compose`), to keep
  it traceable to the design.
- Neutral light theme, a single blue accent, and magenta for annotations.
- Three example problems are built in (unsorted bars with a wrong type, a zig-zag line, an invalid type).

## Verification performed

- `npm run typecheck`, `npm test` (6 tests), and `npm run build` pass.
- `scripts/walkthrough.mjs` exercised processes 1–5 through the API with real CLI calls. A separate call confirmed
  that model_1 reads attached images (it described the colours of a test PNG).
- `scripts/ui-smoke.mjs` drove the UI in headless Chromium: intent → round 0 (3 candidates) → select → draw a box →
  compose feedback intent (the model resolved the box to the x-axis labels) → edit → revise → round 1 (3 candidates)
  → select → break the spec (compile error shown) → fix it (compiles, version 2). Screenshots are in `docs/`.
- This run found and fixed a layout bug: the flex column shrank the annotation area under the buttons.

## Did the design remind me of a published system?

Somewhat. The shape matched **LLM-based visualization debugging and repair from user questions (Stack Overflow-style
"why doesn't my chart work" posts)**. In that line of work, a user's question, broken code, and a screenshot are
turned into an intent, documentation is retrieved (RAG) to ground fixes, several candidate fixes are rendered, and
users then give feedback by marking up the rendered chart. I can't name one specific paper with confidence, so I did
not reproduce any particular system. I also recognise the general pattern from multimodal "sketch or annotate on the
chart to refine it" systems.

Choices that came from this background knowledge rather than from the design:

- Reading `question` + `defective_spec` + `images` as a Stack Overflow-like chart-debugging question, and choosing
  **Vega-Lite** as the spec language. The design only says "formal". Vega-Lite is common in that literature.
- Reading `documents` as **library documentation** retrieved for RAG, and `plans` as documentation search queries.
- Rendering the annotation onto the chart image for the multimodal model, instead of sending coordinates alone.
- Treating `compiler_feedback` as compile and render errors and warnings from the Vega-Lite compiler.

Everything else was chosen on general engineering grounds: the corpus contents, three candidates, BM25, the
history-record schema, the round tabs, the layout, and the prompts.
