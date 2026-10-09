# NOTES — decisions not determined by the design

The design contained the processes, representation descriptions, and actor roles. It had no references and no images. Everything below was my choice.

## Stack and libraries
- **Backend**: Node 20, Express, TypeScript run directly with `tsx`. Image upload uses `multer`, saved to `uploads/`.
- **Frontend**: React 18, Vite, TypeScript, with plain CSS and no component library.
- **tool_2 (editor and compiler)**: `vega-lite` compile with a custom logger for compiler logs, `vega-embed` (SVG renderer) for rendering, and CodeMirror 6 (`@uiw/react-codemirror`, `@codemirror/lang-json`) for the code editor. Model-generated specs are also compiled on the server.
- **Example datasets**: `vega-datasets` is served at `/data/`, and the loader base URL is `/`, so specs that use `data/cars.json` etc. work offline.
- **Tests**: `node:test` via `tsx --test` (retrieval, validation, context composition, JSON parsing, annotation description). I checked the UI end to end once with Playwright from a temporary directory outside the repo. That check is not part of the repo.

## Model provider
- All model steps go through one function, `callModel()` in `server/llm.ts`. It spawns `claude -p --output-format json --model $CLAUDE_MODEL --system-prompt …`, writes the prompt to stdin, deletes `CLAUDECODE` from the environment, and has a 240 s timeout.
- **model_1 (multimodal)**: images are passed as absolute file paths, with `--allowedTools Read --add-dir uploads/` so the CLI can open them.
- **model_2 (LLM)**: runs text-only with `--tools ''`. The two roles differ by system prompt and tool access. Both use the same model id (`sonnet` by default).
- **Structured outputs**: plans, summaries, and specs ask for JSON. `parseJsonReply` pulls the JSON out of fences or surrounding prose. `callModelJson` validates it and retries once, quoting the error.
- **Spec validation (`~` handling)**: each generated spec is compiled with vega-lite. If it fails, the model gets one repair attempt with the compiler errors. Specs that still fail are shown with a "compile errors" badge.

## Model prompts (summarised; full text in `server/steps.ts`)
- **translate (model_1)**: 3–8 sentences of prose describing the intended chart and what is currently wrong. No code and no fix. Every image-derived statement is wrapped as `[from image: …]`. The UI turns these markers into yellow highlights. That is how I implemented "highlighting image-derived interpretations".
- **generate plans**: exactly 3 distinct, exploratory hypotheses or approaches, as `{title ≤8 words, approach 1–3 sentences}`.
- **compose summaries**: one 2–5 sentence summary per plan, keeping only knowledge useful for this task.
- **generate specs**: one complete v5 spec per plan (so 3 candidates), keeping the user's data source, plus a 1–2 sentence explanation.
- **compose feedback**: a 2–6 sentence instruction that refers to data values and fields, not pixels, and keeps what already works.

## Data formats
- `plans`: `{title, approach}[3]`. `documents`: `{id, source: vega-lite-docs|github-issue|stackoverflow, title, url, text, score}[3][5]`. `summaries`: `string[3]`. Candidates: `{id, planIndex, spec (JSON text), explanation, valid, errors}`.
- `annotation`: `{width, height, shapes:[{kind: pen|rect|arrow|note, color, points(px), dataPoints, text}], scales}`. `dataPoints` are computed by inverting the chart's `x`/`y` scales relative to `view.origin()`. Band scales are hit-tested by band. Pen strokes are reduced to start, bbox corners, and end. model_2 is a text LLM, so the annotation reaches it as a text description (`shared/annotation.ts`), not as an image.
- `historical_context`: `{question, defectiveSpec, intent, rounds:[{round, plans, summaries, selectedSpec, feedbackIntent}]}`. For prompts it is rendered as Markdown sections (`historyToText`).
- `compiler_feedback`: `{logs:[{level, message}], dataflow:[{name, rows, columns, sample(5 rows)}]}`. Dataset names come from the compiled Vega spec, and rows come from `view.data(name)`.

## Knowledge base / vector DB (tool_1)
- There was no API key and no network corpus, so I wrote 52 short documents by hand (`server/kb/corpus.json`): Vega-Lite docs topics, GitHub-issue-style and Stack-Overflow-style Q&As. Their text is my own summary of Vega-Lite behaviour. They are not copied pages, and the URLs are generic.
- **Embedding**: hashed TF-IDF (1024 dims, unigrams + bigrams, L2-normalised) with cosine similarity, kept in memory. The `Embedder` type lets you swap in a neural embedding.
- **Query per plan**: plan title + approach (approach weighted ×2) + context text (the intent, or the original intent + last feedback in process 4).

## Interaction and layout
- **Layout**: three columns. (1) "Describe the problem" with the question, spec textarea, image thumbnails, and the intent card. (2) "Candidate solutions" with round tabs, a step progress list, a collapsible "plans & retrieved knowledge" panel (plan, learned summary, 5 docs with source badges and scores), and a gallery of candidate cards. (3) "Refine the selected solution", which appears only after selection.
- **Triggers**:
  - Process 1 runs on "Clarify intent".
  - Process 2 runs automatically on "Confirm intent & generate solutions".
  - Process 3 starts by clicking a candidate. It composes on "Compose feedback instruction".
  - "Confirm feedback & debug again" runs tool_3 and then immediately starts process 4's next round. That round opens as a new tab, and earlier rounds stay available and selectable.
  - Process 5 opens from "Open in editor" on the selected candidate. It re-renders 400 ms after each keystroke. "Use this spec" replaces the selected spec, shown with an "edited by hand" badge, so manual edits flow into feedback and the next round.
- **Locking**: after confirmation, the intent becomes read-only, because it is now part of every round's context. Model-produced intent and feedback both keep a "restore model version" link after the user edits them.
- **Errors**: each pipeline step shows progress (plans, retrieve, summarize, generate). On failure a "Retry step" button resumes from the failed step. Candidates are generated in parallel, one CLI call per plan.
- **Sketch tools**: pen, box, arrow, and text note, in 4 colours, with undo and clear. The sketch overlays the actual rendered chart on a canvas.
- **Persistence**: none beyond the browser session. "New session" clears everything.
- **Styling**: neutral light theme with an indigo accent. Retrieved sources are colour-coded (Docs blue, GitHub dark, SO orange).
- **Example**: a built-in example (monthly sales, months sorted alphabetically, regions stacked instead of grouped).

## Design interpretations and deviations
- In process 2 the first state contains only `intent_1`. A fixed spec cannot be generated without the user's data and code, so the generation context also carries `defective_spec_1` from process 1. That is the only place where a prompt includes a representation that is not in the step's listed state.
- `[human modify]` in process 5 produces `selected_spec_2`, and the loop returns to `selected_spec_1`. I implemented this as live re-execution in the editor. Applying the result replaces the selected spec, and "Revert" returns to the version the editor opened with.
- `tool_3` is not described in the design's actor list. I treated it as deterministic record assembly: it appends the round.
- For "selected_view" in model_2's compose step, the view is passed as the annotation's scale and coordinate description plus the spec, not as pixels, because model_2 is described as a (text) LLM.

## Did the design remind me of a published system?
Yes, partly. The combination of debugging Vega-Lite specs, multimodal clarification, retrieval from Vega-Lite docs, GitHub issues, and Stack Overflow, three exploratory plans with five documents each, candidate previews, sketch-based hybrid feedback, and an embedded editor with logs and dataflow reminds me of recent (2024–2025) research prototypes on LLM-assisted visualization debugging, such as the "VDebugger"/"VisPilot"-style systems. I cannot name the specific paper with confidence, and I did not look it up.

What came from that general knowledge rather than from the design:
- The editor's "dataflow" view, which shows dataset names with row counts and sample rows. This matches the official Vega editor's Data Viewer, which I know independently.
- Showing retrieved documents with source badges next to each plan.

Everything else (prompts, the `[from image: …]` highlighting, the data-coordinate annotation encoding, the TF-IDF vector store, the hand-written corpus, the layout) came from the design text or my own choices.
