# NOTES — decisions the design did not determine

The design had no name beyond "System X", no goal, no descriptions (system or process), no representation
descriptions, no references and no images. Everything below beyond the expressions themselves is my choice.

## Interpretation
- **Purpose**: read as auditing a text-to-image model for biases / representation (images → scene graph →
  criteria → per-image categorical labels → distribution charts → prompt comparison → evidence → report).
  The identifiers (criterion, label counts, comparison chart, audit_report) drove this.
- **Process triggers** (no descriptions given): every process is a human-triggered mode of one app. P1 runs as one
  pipeline from "Generate & analyse"; P2 from "Add & label images"; P3 in two segments (topics button; topic click
  runs generate → evaluate → select); P4 per suggestion button; P5 in two segments (suggest prompts; generate
  comparison set runs generate → expand → assign → compose → translate); P6 is criterion edit + relabel mode;
  P7 is label dropdowns; P8 is bookmarks + notes + completion + report.
- Starting a new P1 run replaces the current project (with a confirm dialog).

## Model steps
- **Provider**: local Claude Code CLI, `claude -p --output-format json --model <m> --tools "" --no-session-persistence
  --system-prompt … --json-schema …`, prompt on stdin, `CLAUDECODE` removed from env, cwd = OS temp dir. One function:
  `callModel()` in `server/model.ts`. Concurrency capped at 4 processes; 240 s timeout.
- **model_1 (image generator)**: no image model exists here, so Claude draws **SVG illustrations** (512×512, flat shapes,
  < ~5000 chars). `model_choice_1` = which Claude model draws (haiku / sonnet / opus; default haiku for speed).
  One call per image, in parallel, each told it is "sample k of n" to get independent samples. One automatic retry.
  SVG is sanitized (scripts, foreignObject, event handlers, external hrefs removed) and shown through `<img>` data URIs.
- **model_2 (extractor)**: sonnet. Reads the SVG source (not pixels) and returns entities with attribute:value pairs.
- **model_3 (labeller)**: haiku, batches of 4 images per call, JSON-schema enum of allowed options; any value outside
  the option set is coerced to "unclear" in code.
- **model_4 (audit assistant)**: sonnet; separate prompts for topics, criterion suggestions (with comparison image ids
  constrained to existing ids), evaluation (0–1 confidence + reason), and prompt suggestions. Gets up to 8 evenly
  sampled images_1 SVGs (truncated to 6000 chars each) plus a compact JSON of the scene graph.
- **model_5 (note writer)**: haiku; continues notes from the bookmarked evidence (captions + count tables), 1–2 sentences;
  echoes of the existing notes are stripped.
- Prompts: written by me; see `server/operations.ts`.

## Data formats
- Scene graph: tree `prompts[]` + `entities[] → attributes[] → values[{value,count}]`; entity/attribute/value names
  lowercased and whitespace-normalized when merged. A criterion is an attribute node carrying `criterionId`.
- `tool_1 modify` in P1 (merged → scene_graph_1): sort by frequency, keep ≤10 entities, ≤6 attributes each, ≤8 values.
- `tool_1 select` in P1: evenly spaced sample of ≤4 images.
- Criterion record: `{id, entity, attribute, options[], description, source: user|suggested}`; requires ≥2 distinct
  options; an **"unclear"** option is always appended (my addition so the labeller is never forced to guess).
- Partial schema: `{criterionId, entity, attribute, description, options}`.
- Labels: `criterionId → imageId → {value, by: model|human}`; human edits are visibly marked.
- Count table: rows `{set, option, count}`.
- `tool_1 select` in P3: verification threshold confidence ≥ 0.6; filtered-out suggestions are still viewable.
- `tool_1 expand` in P5: adds the prompt_2 branch to the scene graph's prompt list.
- P5 labels images_2 on **every** existing criterion (the design does not say which); a button labels images_2 for
  criteria added later.
- P6: editing options re-renders charts; images whose label was removed are preselected for relabelling and shown
  with a red "(removed)" marker. Relabelled labels overwrite earlier ones (no per-label history kept).
- All scene-graph versions are kept in `sceneGraphHistory` (only the version number is shown; no diff UI).
- Audit report: standalone HTML (prompts, findings paragraphs, evidence grid with embedded SVG images and charts);
  preview in a new tab or download.
- Persistence: the whole project autosaves (debounced) to `data/project.json`; single project only.

## UI / styling
- Stack: Vite + React 18 + TypeScript, tiny `useSyncExternalStore` store, Express backend run by tsx; no UI or chart library.
- Layout: sticky header with prompt / image count (2–24, default 8) / segmented model toggle; three columns:
  gallery | scene graph outline + criteria with charts | tabs (Suggest, Compare, Report). Single column under 1100 px.
- Charts (tool_2): deterministic horizontal bar SVGs showing count and % per option; blue = images_1, orange = images_2.
- Scene graph shown as a collapsible outline; clicking a non-criterion attribute prefills the criterion form with its
  observed values. Criteria are purple ◆ nodes with inline edit.
- Hovering a suggestion highlights its comparison images in the gallery and shows thumbnails inline; confidence is a
  small meter with the verifier's reason as text.
- Loading: spinners with step-specific messages, placeholders for images still being drawn; errors shown inline with Retry.

## Verification status
- `tsc`, 6 vitest tests (tools, chart, report, SVG sanitizer), and `vite build` pass.
- `scripts/walkthrough.ts` exercised every model endpoint (generate image ×8, extract, assign ×3, topics, criteria,
  evaluate, prompts, note completion) against the live CLI successfully.
- I did **not** click through the React UI in a browser; UI wiring is checked by the type checker and build only.
- Known limitation: SVG drawings are schematic, so the labeller often answers "unclear" for subtle attributes (gender,
  age). That is a consequence of substituting SVG for a real image model.

## Did the design remind me of a published system?
Yes. The combination of a T2I model generating many images, a scene graph built from sampled images, LLM-suggested
auditing criteria with verification, VLM labelling of each image, distribution charts, prompt comparison, relabelling,
and bookmarking evidence into a report strongly resembles **Vipera** (Huang et al., 2025, "Vipera: Towards systematic
auditing of generative text-to-image models at scale", a CHI late-breaking work / IUI-style visual auditing tool), and more
loosely earlier T2I auditing tools such as TIBET and DiffusionWorldViewer. I did not look it up; my memory of its
details is vague.

Choices that came from that recollection rather than the design:
- Framing the whole application as **auditing a T2I model** for representation/bias (the design never says so).
- Treating the scene graph as an entity → attribute → value tree to which criteria attach as nodes.
- Calling the outputs "auditing criteria", the topic list "auditing topics", and the final artifact an "audit report"
  with bookmarked evidence and notes.
- Example criteria such as gender/age/skin tone in the extractor prompt.
Everything else (SVG substitution, layout, thresholds, data formats, prompts) is my own choice for this build.
