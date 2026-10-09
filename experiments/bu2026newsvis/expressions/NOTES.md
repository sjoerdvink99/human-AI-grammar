# NOTES — decisions the design did not determine

The design (`design.json`) has 13 processes but no name, goal, description, per-process descriptions,
representation descriptions, references, or images. Everything below was my choice. Identifiers like
`financial_knowledge`, `vega_spec`, `scenegraph`, `narration_segments` and `data_video` were the only clues about the domain.

## What the system is (my reading)

A tool that turns financial source text into a narrated data video: a script, illustrations in one visual
metaphor, a chart styled after that metaphor, an animated chart with narration, saliency-aware text placement, and
a composed video. I put the 13 processes into one app with five tabs, in pipeline order.

## Stack and infrastructure

| Topic | Choice |
| --- | --- |
| Frontend | Vite + React 18 + TypeScript; Zustand store with `persist` (localStorage) |
| Backend | Express + TypeScript run with `tsx`; JSON API under `/api` |
| Charts | `vega` + `vega-lite` (v5 spec, SVG renderer so scenegraph items map to DOM elements) |
| Tests | Vitest unit tests for the deterministic tool steps (`tests/tools.test.ts`) |
| Model provider | `callModel()` in `server/llm.ts`: `claude -p --output-format json --json-schema … --tools "" --no-session-persistence --system-prompt …`, prompt on stdin, `CLAUDECODE` removed from env. Structured output is read from `structured_output`. Optional `MODEL_1/2/3` env vars pick a model per role. |
| model_2 (image generation) | No image model available → Claude writes a self-contained SVG (no text, no scripts, ≤12k chars), sanitized server-side (`sanitizeSvg`). |
| model_3 (saliency) | No saliency model available → Claude predicts a 6×8 saliency grid (0..1) from SVG markup; values clamped and normalized. Shown as a heat overlay. |
| tool_4 (TTS) | macOS `say` → 22 kHz WAV in `server/audio/`, cached by text hash; duration read from the WAV header; word timings estimated by spreading the duration over words, weighted by length and punctuation. If `say` is missing: silent segment, ~2.6 words/s. |
| Persistence | Browser localStorage (project), files for audio. No database. |
| Concurrency | Illustrations and saliency calls are run 3 at a time from the client. |

## Representations (data formats)

- `source_fragments`: list of text boxes; a "Load sample" button fills three fragments about Fed rates and inflation.
- `financial_knowledge`: 32 built-in concept entries `{id, term, text}` (`server/knowledge.ts`), viewable and editable (add/remove) in tab 1.
- `semantic_chunks`: one self-contained claim per chunk, 4–14 chunks.
- `knowledge_matches`: top 3 knowledge entries per chunk with TF-IDF cosine ≥ 0.05.
- `attribute_labels`: fixed set `background, event, trend, comparison, cause, outlook, risk` (enum in the JSON schema and re-checked in code; invalid → `background`).
- `narrative_sections`: 3–6 spoken paragraphs, ≤ ~45 words each.
- `script`: `{title, sections:[{id, heading, narration, attribute, data_entities[], visual_cue}]}`; ids `s1…` assigned in code.
- `image_settings`: `{style, palette, mood, aspect ∈ 16:9|4:3|1:1}`.
- `visual_metaphor`: 2–3 sentences.
- `image_prompts`: exactly one per script section (enforced), 40–80 words, with empty space reserved for captions.
- `illustrations`: `{id, sectionId, prompt, svg, version, history[]}`.
- `time_range`: `{start, end}` as `YYYY-MM` (month inputs).
- `uploaded_table`: CSV/TSV/semicolon file parsed in the browser; numeric cells converted.
- `chart_data`: long format `{date|x, series, value}`.
- tool_2 data: **bundled synthetic monthly series 2015–2025** (S&P 500, CPI YoY, fed funds, unemployment, 10-yr yield, Brent, gold, Bitcoin), built from approximate yearly anchors plus deterministic noise and labelled as demo data in the UI. tool_2 scores the series by keyword aliases found in the script; the user can override the dataset.
- model_1 select (process 6): the model returns a selection `{x, y[], seriesColumn, filters[], dateColumn}`; code applies it and the time range (`applySelection`). The model never writes data values.
- `vega_spec`: Vega-Lite v5 with `data: {name: "table"}`; data values are injected in code. Single or layered views only.
- `spec_check`: `valid | invalid` plus messages (composite views, unknown fields not created by transforms, Vega-Lite compile errors; warnings listed but not failing).
- `chart_settings`: `{title, width, height, color, markType}` applied as overrides on top of the spec.
- `animation_effects`: fixed library `fade-in, highlight, grow, zoom, trace, annotate, pulse` with one-line descriptions given to the model.
- `animation_plans`: `{id, sectionId, narration, effect, target:{field, values[]}, annotation}`.
- `scenegraph`: tree of Vega marks and items with datum and absolute bounds; shown as an outline.
- `bound_animations`: `{plan, itemIds[], bounds, points?}`. When a target is a point on a line/area (one item per series), it is bound to positions computed from the view's x/y scales and drawn as a pulsing marker.
- `saliency_maps` / `chart_saliency`: 6×8 grids. `salient_regions`: connected components of cells ≥ 0.5.
- `narrative_layouts`: caption box picked from 8 candidate positions by least saliency plus overlap with salient regions.
- `annotation_layouts`: callout box around the target (8 candidates) scored by saliency, overlap with the target, and distance to the anchor.
- `narrative_clips`: illustration + section narration + layout; length = words / 2.6 + 1 s (minimum 3 s).
- `visualization_clips`: one per bound animation; length = narration audio + 0.6 s.
- `data_video`: clips ordered by script section, the narrative clip first and then that section's visualization clips.

## Interaction and flow decisions

- **Five tabs**: Script (P1–2), Illustrations (P3–4), Chart (P5–8), Animation (P9–10), Video (P11–13). A ✓ marks finished tabs. Each control shows a small purple tag naming the grammar steps it runs.
- **Process 1** runs as one "Generate script" button that chains all five steps and shows each intermediate result (chunks with labels and matched knowledge chips, then sections). "Recompose script from sections" re-runs the last step.
- **Process 2**: form editor with a draft. "Save as script_N" adds a version; the dropdown shows earlier versions and lets you restore one. Downstream processes use the **current** version (the design says `script_1`; I treated later versions as the same state).
- **Process 3** reruns from the metaphor each time ("Regenerate all"). Images appear as each one finishes. If one fails, the rest are kept and the error says which section to retry.
- **Process 4**: click a thumbnail to select it, edit its prompt, then Regenerate. The previous and new images are shown side by side, the new one replaces the old in the gallery automatically, and earlier versions can be restored. The design has no review step here, so nothing asks for approval.
- **Processes 5/6** are two modes of one "Chart data" card (Bundled data / Upload table) sharing `time_range` and `chart_data`.
- **Process 7**: if `spec_check` is invalid the chart is not rendered and the messages are shown; the user regenerates. There is no automatic retry because the design has none.
- **Process 8**: chart settings plus an editable data table (first 24 rows, expandable). "Apply" creates `chart_data_2` if the data changed. `chart_svg` keeps chart_1 for process 12.
- **Process 9** runs as one button: plans → scenegraph → binding → TTS → playable animated chart. The binding table shows how many marks or points each plan bound to; plans that bound to nothing are highlighted.
- **Process 10**: edit narration, effect, target field and values, annotation, section, and order; add or delete plans. "Apply edits" re-narrates (tool_4) and replays (tool_5). **Deviation:** because users can change targets, tool_5 execute re-resolves targets on the scenegraph before playing. In the design, `tool_5 match` appears only in process 9.
- **Animation player** (tool_5 execute): plays plans one after another, each timed to its narration audio, with word-by-word captions (karaoke) and callouts for `annotate` plans or any plan with an annotation. Effects are CSS changes to the Vega SVG elements: opacity, scale with `transform-box: fill-box`, stroke-dash tracing, and a zoom on the whole SVG.
- **Processes 11/12/13**: three buttons on the Video tab. A checkbox shows the saliency heatmap, salient regions (red), and the chosen text boxes (blue).
- **Video**: a 960×540 stage playing the clips in order, with a timeline to jump between clips. Narrative clips use a slow Ken-Burns zoom and a caption box placed by the layout. Visualization clips replay that plan's chart animation with audio, using the layout for the callout. Narrative clips have **no audio**, because the design has no TTS in process 11. The video is a live in-browser composition, **not an encoded MP4/WebM file**.

## Model prompts (summary; full text in `server/routes.ts`)

Each model step has its own system prompt and a JSON Schema for its output:
- decompose: "financial news analyst… one self-contained statement per chunk, keep numbers, 4–14 chunks".
- assign: explains the 7 attributes and includes each chunk's matched knowledge.
- compose sections: "scriptwriter for short narrated financial data videos… background → events/trends → causes → outlook".
- compose script: fields heading/narration/attribute/data_entities/visual_cue + title.
- visual metaphor: "art director… one overarching metaphor that maps onto the story's concepts", with the settings.
- expand: one 40–80-word prompt per section id, no text in images, empty space for captions.
- model_2: "illustration generator", SVG constraints (viewBox for the aspect ratio, no text/scripts/external refs).
- model_1 select: column list, distinct values, sample rows, script, time range → selection object.
- vega spec: field list with types, sample rows, metaphor; rules (no inline data, single/layer view, 640×360).
- animation plans: effect library, spec without data, field values, script, full knowledge list; 3–10 plans.
- model_3: "visual saliency model", 6×8 grid from SVG markup, with a short context hint (illustration vs chart).

## Visual style

Light UI on a gray background with white cards and a dark navy header. Blue is the accent colour. Each narrative attribute has its own colour chip. Code is shown in a dark block with JSON syntax highlighting. The video stage is navy.

## Verification

- `npm run typecheck`, `npm run build`, and `npm test` (11 unit tests for tool steps) all pass.
- Every API endpoint was called with curl against the real Claude CLI.
- A headless Chromium walkthrough (Playwright, installed outside the repo) clicked through all 13 processes in the running app with no page errors:
  - script_1 → script_2
  - 4 illustrations, plus 1 replacement
  - tool_2 data → spec_check valid → chart_1 → chart_2
  - 8 plans bound with audio → plans_2 / animated_chart_2
  - 4 narrative clips, 8 visualization clips → data video playback
- All transformations are reachable. Process 6 (CSV upload) was tested through the API with a generated table, not by uploading a file in the UI.
- Known limitations: emulated model_2/model_3 (SVG + grid); the video is not exported as a file; narrative clips are silent; demo data is approximate.

## Similarity to a published system

Yes, partly. The design reminded me of the **data-video / narration-animation** line of work by Leixian Shen and colleagues:

- **Data Player** (IEEE VIS 2023): an LLM links narration text to visualization elements, and the chart animates in sync with text-to-speech.
- Its follow-up **Narrative Player** (turning a data narrative into a video with visuals, animated charts, and narration).
- More loosely, **Wonderflow** (narration-centric animated chart authoring).

The financial knowledge base, attribute labelling of chunks, visual metaphor, and saliency-based layout make me suspect a finance-specific system in that family. I cannot name it with confidence, and I did not look it up.

Choices that came from that background knowledge, not from the design:

- Vega-Lite rendered to SVG, so scenegraph items map to DOM elements and animations act on them. The identifiers `vega_spec` and `scenegraph` pointed this way; the SVG/DOM mapping was my own knowledge.
- Word-level timings used to sync animation segments and karaoke-style captions with the narration.
- An effect library of the usual kind (fade-in, highlight, grow, zoom, trace, annotate, pulse) and the "one narration sentence ↔ one effect on bound marks" structure of animation plans.
- Binding plan targets to marks through datum field/value matching (tool_5 match).
- Ordering the final video section by section, with a narrative illustration followed by its chart animations.

Everything else — knowledge entries, labels, prompts, layout heuristics, the saliency emulation, bundled data, UI — was designed from the grammar expressions alone.
