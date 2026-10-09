# NOTES — decisions the design did not determine

The design (`design.json`) fixes the processes, actors, representations and their one-line descriptions. It has no
references and no images. Everything below was my choice.

## Stack and infrastructure

| Topic | Choice |
| --- | --- |
| Stack | Vite + React 18 + TypeScript frontend; Express on Node 20 run with `tsx`; shared types in `shared/types.ts`. No UI or state library. |
| State / persistence | One React context with a field per representation (`web/src/store.tsx`), saved to `localStorage`. Generated images and audio are files in `server/data/assets/`, served at `/assets-gen/`. Single project at a time; *New project* clears it. |
| Versions | Kept where the design versions something: `script_1`/`script_2` (revert button), `chart_data_1`/`chart_data_2` + chart settings (revert), `animation_plans_1`/`_2` (reset), illustration history (pick an earlier one). |
| model_1 | `claude -p --output-format json --tools ""` with `CLAUDECODE` removed, run from the OS temp dir so no project CLAUDE.md is loaded; prompt over stdin; `--system-prompt` per role; optional `LLM_MODEL`. JSON outputs extracted from the text and validated in code; one retry that includes the validation error. |
| model_2 (diffusion) | Not available. Default provider asks the LLM CLI to paint an **SVG** illustration (no text, subject off-centre to leave caption space), sanitised (scripts, external refs, `<text>` removed). `generateImage()` is the swap point (`IMAGE_PROVIDER`). This is the biggest departure from the design's intent: the images are vector drawings, not diffusion output. |
| model_3 (saliency) | No learned model available. Frequency-tuned saliency (Lab distance to the image mean after a slight blur) on a ≤160 px canvas in the browser. Swap point `computeSaliency()`. |
| tool_1 vector DB | In-memory TF-IDF + cosine similarity over a 15-entry knowledge base I wrote (`server/data/financialKnowledge.json`); top-3 per chunk. No embedding model. |
| tool_2 financial API | SEC EDGAR XBRL `companyconcept` endpoint. Ticker→CIK via `company_tickers.json`, falling back to company-name substring. Annual 10-K facts only (≈12-month durations), filtered to the time range; later filings overwrite earlier (restatements). USD scaled to billions. Each attribute maps to a list of us-gaap concepts in the knowledge base; attributes without a concept (guidance, stock price, headcount, market share) get no automatic data. Generic User-Agent (no personal contact). |
| tool_3 chart | Vega-Lite v5. Validation on the server = all encoded `field`s exist in chart_data + `vl.compile` + `vega.parse`. Rendering and scenegraph extraction in the browser (`renderer: 'none'`, `toCanvas(2)`, scenegraph walk accumulating group offsets). |
| tool_4 speech | macOS `say` → 22.05 kHz WAV; duration read from the WAV header; **word timings are estimated** proportionally to word length with pauses after punctuation (`say` gives no timings). Without `say`, narration is silent with estimated reading time. |
| tool_5 / tool_7 | Hand-written canvas renderer at 1280×720; montage player with Web Audio scheduling; export by recording the canvas + audio with `MediaRecorder` in real time (WebM; MP4 if that is all the browser supports). No ffmpeg (not installed). Visual clock is wall time, audio scheduled on the AudioContext. |

## Data formats

- `script`: `{title, company, ticker, clips: [{id, attribute, heading, caption, narration}]}` — "caption per clip" became heading + on-screen caption (≤14 words) + spoken narration. Company and ticker were added so tool_2 can look the company up.
- Attribute vocabulary (labels): 14 financial attributes + `non-financial`, enforced in code on model output and in the script editor's menu.
- `semantic_chunks`: `{id, text, event}`; `knowledge_matches`: top-3 `{id, attribute, name, score}`.
- `chart_data`: `{columns, rows}` per script clip (one chart per financial clip); EDGAR tables are long format `year, metric, value, unit`.
- `uploaded_table`: CSV/TSV parsed on the server; numbers coerced, `$ , %` stripped.
- `image_settings`: style (5 presets), palette (free text), mood (4), aspect (16:9 / 4:3 / 1:1), extra direction.
- `chart_settings`: chart type (auto/bar/line/area/point), colour (or the model's), title, value labels on/off. Applied to the spec deterministically, so `vega_spec` stays the model's version as in the design.
- `animation_effects`: highlight, fade-in, grow, pulse, zoom, underline, arrow.
- `animation_plans`: `{id, narration, annotation, target: {field, values[]}, effect}`; values not present in the data are dropped in code; an empty list targets the whole chart.
- `narrative_layouts`: caption template (bottom-band, top-band, left-panel, right-panel) + motion template (zoom-in, zoom-out, pan-left, pan-right, static) + focus region + per-template costs.
- `annotation_layouts`: `{planId, x, y, w, h, cost}` in stage pixels.

## Model prompts (summarised; full text in the server files)

- decompose: split into event chunks, verbatim, every sentence in one chunk, with a 3–8 word event summary.
- assign: per chunk, the retrieved definitions + one example each, pick one allowed attribute.
- compose sections: per attribute, 2–4 sentences, merge duplicates, keep numbers exact, no new facts.
- compose script: inverted pyramid ordering, heading/caption/narration, title, company, ticker.
- metaphor: one shared visual metaphor respecting style settings.
- expand: Five-Ws image prompt per caption, must express the metaphor, no text in images, ≤70 words.
- table filter: choose rows and columns per attribute within the time range (model only picks indices; code applies).
- chart spec: styled Vega-Lite echoing the metaphor, two hand-written "expert examples" as few-shot, data injected later; repair prompt includes validator errors.
- animation plan: split narration into sentences, annotation ≤10 words, target field + exact values, effect from the library; given the chart code, data rows, the attribute's knowledge entry and the full story title.

## Layout, styling, interaction

- Dark left step rail with six tabs grouped by process (Narrative · Illustrations · Data · Charts & animation · Layout · Export), check marks when a stage is complete, and a background-task indicator. Light content panels, teal accent, amber for highlights.
- Each panel's heading lists the design identifiers it shows (small monospace), so the grammar can be traced in the UI.
- Process 1 runs as one button with step-by-step progress labels; intermediate chunks/matches/labels/sections are shown, non-financial chunks greyed out.
- Script editing: inline fields, attribute menu, move up/down, insert, delete, revert.
- Illustrations: gallery; clicking an image opens the prompt editor (process 4); earlier versions are thumbnails you can swap back.
- Data: segmented switch between EDGAR and uploading a table; shared time-range fields; sample CSV button.
- Triggers taken literally from descriptions: chart specs generate automatically when chart data is ready (process 7), animation plans + narration automatically once a chart exists (process 9), layout runs when the Layout tab opens with illustrations/animated charts available (processes 11/12). A checkbox turns automatic chart/animation generation off.
- Chart card has three sub-tabs: Chart (SVG + highlighted spec code + `spec_check` badge), Revise (row/column checkboxes over chart_data_1, settings, *Render with changes*), Annotations & animation (canvas player with scrubber + plan table with chip-based target selection, effect menu, bound-mark count, *Apply & re-narrate*).
- Animations run on the revised chart (settings + filtered data applied) rather than strictly on `vega_spec_1`, so the video reflects the journalist's revisions.
- Video grammar: a title card, then for every script clip its narrative clip followed by its visualization clip if it has one. Narrative clips: illustration with Ken-Burns motion, caption panel, karaoke subtitles from word timings. Visualization clips: heading, chart fades in, each plan's effect + annotation box during its narration sentence; previous annotation stays faded.
- Narrative clips are narrated too (the clip's narration through tool_4). The design only shows tool_4 in processes 9/10; I treated narration of narrative clips as part of tool_7's clip rendering rather than adding a step.
- Annotation placement cost: 2·distance + 3·mark overlap + 6·target overlap + 2·overlap with earlier annotations + 1·saliency under the box + 10·fraction outside the stage, over 8 positions × 4 gaps.
- Caption placement cost: mean saliency in the template region + 2·overlap with the dominant region, ±0.1 biases from the region/image aspect ratios; motion: zoom-in for small subjects, pan toward off-centre subjects in wide frames, zoom-out for large ones.
- Sample content: fictional company "Northwind Robotics" news and table, labelled as fictional.

## Verification performed

- `npm run typecheck`, `npm run build`, `npm test` (9 tests covering tool_1, JSON extraction, CSV parsing, tool_3 validation, chart settings, scenegraph extraction, word timings, SVG sanitising, tool_6 placement).
- Server pipeline run end-to-end against the real Claude CLI (decompose → … → script, table filter, chart spec incl. a repaired spec, animation plans, TTS, metaphor, prompts, SVG image) and EDGAR (Apple revenue/EPS 2020–2024).
- Headless Chromium walk-through of every tab, including rendering a 20 MB WebM via *Render video*, with no console errors.

## Did the design remind me of a published system?

Yes. The combination — fragmented financial news → LLM-built inverted-pyramid script, a knowledge base of financial
attributes with vector retrieval, a shared visual metaphor for coherent AI illustrations, Vega-Lite charts with
narration-synchronised animations bound to scenegraph elements, saliency-aware caption/annotation layout, and final
montage into a data video — strongly resembles research prototypes on automatic **data-video generation for financial
news** from the visualization community (around 2024–2025), but I cannot name that specific paper with confidence and
did not look it up. The part I recognise clearly is the narration–animation linking of **Data Player** (Shen et al.,
IEEE VIS 2023), which uses an LLM to link narration sentences to visual elements and TTS word timings to sync
animations.

Choices that came from that background knowledge rather than from the design:

- The plan structure "per narration sentence: annotation + target elements + effect" and syncing effects to TTS word
  timing follows Data Player's approach; my effect vocabulary (highlight / fade-in / grow / pulse / zoom / underline /
  arrow) is my own guess at a typical animation library.
- Karaoke-style subtitles highlighting the current word, and keeping the previous annotation faded.
- Ken-Burns style motion templates for illustrations and the four caption-band templates.
- Using Vega-Lite (the design only says "chart specification"; the identifier `vega_spec` pointed there too).
- SEC EDGAR XBRL concepts as the financial API (the design names EDGAR as an example).
Everything else (prompts, cost functions, UI layout, data shapes, providers) was designed here from the design text.
