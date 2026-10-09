# NOTES — decisions the design did not determine

The design gives only typed expressions: no goal, no description, no process descriptions, no
representation descriptions, no references and no images. Every identifier is anonymous (`r1`…`r36`).
So **everything about what the representations contain** is my decision. Below is the full list.

## 1. Overall interpretation
- **What the system is for.** I read the 13 processes as one pipeline that turns text documents into an
  illustrated, narrated *data video*. Clues: documents are decomposed and composed into a record (an
  outline); a second model generates visuals from expanded prompts (illustrations); a tabular artifact is
  turned into formal code that is evaluated and executed into a visual (a chart); narration records are
  matched to a graph produced from the code (the chart's scene graph) and translated to audio (TTS);
  a third model extracts visuals that are laid out spatially and composed into frames, then into one visual.
- **How the processes come together.** One single-page app with seven tabs in pipeline order:
  Sources (P1), Outline (P2), Script & images (P3, P4), Data (P5 or P6 — alternative routes to r16),
  Chart (P7, P8), Animate (P9, P10), Compose video (P11, P12, P13).
- **Triggers.** With no process descriptions, every process is started by the user with a "▶ run process"
  button; each transformation also has its own step button labelled with the design's
  `[actor operation]` so the steps can be re-run one by one (regeneration for `~` steps).
- **Shared state across versions.** Processes that start from `r7_1`, `r16_1`, `r20_1`, `r23_1` use the
  *current* version (e.g. the human-edited outline r7_2), because the processes "work with" the same identifier
  and using a stale version would discard the human's edits.

## 2. Contents of each representation (inferred)
| id | my choice |
|---|---|
| r1 | Source documents: title + text, pasted, uploaded (.txt/.md) or a built-in sample |
| r2 | Focus questions the story should answer (also reused in P9 so narration answers them) |
| r3 | Chunks of 1–3 sentences, kept close to the source wording |
| r4 | Chunks relevant to the focus questions, with score and the best-matching question |
| r5 | Narrative role per chunk from the fixed set hook / context / data / insight / conclusion / omit (I label all r3 chunks, using r4 as relevance hints, since the state after `assign` is r3 + r5) |
| r6 | One short paragraph per narrative role |
| r7 | Outline record `{title, summary, sections[{id, role, heading, text, dataNeed}]}` |
| r8 | Style record `{audience, tone, length, visualStyle, palette}` |
| r9 | Voice-over narration script |
| r10 | One illustration prompt per outline section |
| r11 / r14 | Illustrations as **SVG** (no image API available; model_2 is Claude prompted as an SVG illustrator) |
| r12 / r13 | The selected illustration and its prompt; r13_2 is the edited prompt |
| r15 | Data request `{question, keywords, columns, maxRows}` |
| r16 | Working table `{name, source, columns, rows}`; r17 an uploaded CSV |
| r18 | Vega-Lite v5 JSON spec with the data inlined |
| r19 | `valid` / `invalid` + messages |
| r20 | Rendered chart SVG |
| r21 | Chart overrides `{mark, x, y, color, title, sort}` applied at execution time, so r18 stays r18_1 as the design says |
| r22 | The set of enabled animation types: highlight, zoom, dim, annotate, reveal (user toggles) |
| r23 | Narration segments `{text, animation, target{field, values}, note}` |
| r24 | Scene graph of the rendered Vega view: nodes with parent, mark type, role, datum, absolute bounds |
| r25 | Segments bound to scene-graph node ids + union bounds |
| r26 / r27 | One WAV per segment / `{index, start, duration}` timings |
| r28 | Animated chart = chart SVG + timeline, played in the browser with overlays and audio |
| r29 | Illustration cut-outs (background removed) |
| r30 | Bounding boxes of the cut-out content (browser `getBBox`) |
| r31 | Placements of cut-outs in a 1280×720 frame (alternating left/right) |
| r32 | Illustration frames: cut-out + section heading + section text |
| r33 | Chart foreground (white background removed) |
| r34 | Per-segment chart regions (zoomed viewport for `zoom` segments, full chart otherwise) |
| r35 | Chart frames: one per narration segment with its animation end-state, caption and audio |
| r36 | Final video: frame sequence; playable in the page and exportable to WebM |

## 3. Model steps and prompts
- **Provider:** `claude -p --output-format json` started with `CLAUDECODE` removed, `--tools ""`,
  `--no-session-persistence`, `--strict-mcp-config`, run in a temp directory; behind `callModel(role, prompt, schema)`
  in `server/model.ts`. Replies are parsed as JSON (tolerating fences) and validated with zod; one retry with
  the validation error appended.
- **Distinct model roles:** model_1 = `sonnet` with a "text and structure model, JSON only" system prompt;
  model_2 = `sonnet` with an "SVG illustrator" system prompt; model_3 = `haiku` with a "foreground extraction"
  system prompt. Overridable with `MODEL_1/2/3`.
- **Prompts** (all in `server/prompts.ts`, one per operation): decompose into 1–3-sentence chunks; assign one
  role per chunk with role definitions; compose a paragraph per role keeping numbers exact; compose an outline
  with headings and data needs; write a script of ~120/250/400 words; expand into one prompt per section
  ("single subject on plain background, no text"); draw SVG with `<rect id="background">` + `<g id="subject">`;
  select columns/row indices from a table; write a Vega-Lite spec with given columns; write 3–6 narration
  segments with animation + target; remove the background of an SVG; for charts, decide whether to drop the
  background rect (the chart SVG is too large to have a small model rewrite it reliably, so model_3 returns a
  decision that code applies).
- **Validation where the representation is produced:** roles restricted to the fixed set (unknown → omit);
  exactly one image prompt per section; SVG sanitized (no script, event handlers, foreignObject or external
  hrefs); selected columns must exist; segment animations restricted to the enabled r22 set and targets to
  existing fields; spec validated by tool_3 before rendering.

## 4. Tools
- tool_1: TF-IDF cosine similarity, top 4 chunks per question, min score 0.02.
- tool_2: keyword overlap search over a **built-in catalog of 7 sample datasets** (world population, CO2,
  solar PV, life expectancy, temperature anomaly, internet users, EV sales) with rounded approximate values,
  labelled as approximations.
- tool_3: Vega + Vega-Lite headless in Node (validate, render SVG, walk the scenegraph). Line/area items get
  per-vertex bounds because Vega gives every line item the whole path's bounds.
- tool_4: macOS `say` to 22 kHz WAV (cached by text hash), duration read from the WAV header, 0.4 s gap;
  silent WAV of estimated length if `say` is unavailable.
- tool_5: match by `datum[field] ∈ values`, falling back to any field; execute = build the timeline.
- tool_6 / tool_7: run in the browser (they need SVG geometry); frames are 1280×720 SVGs; illustration frames
  last max(3, min(10, words/2.5)) s and are silent (the design gives them no audio); chart frames are inserted
  after the first `data` section of the outline (or the middle if none).

## 5. UI, layout, styling, interaction
- Stack: Express 5 + TypeScript (tsx) backend; Vite + React 19 + TypeScript frontend; no UI library; zod,
  papaparse, vega, vega-lite; vitest for tests; playwright-core only for the walkthrough script.
- Light neutral theme, teal accent; actor badges coloured purple (model), blue (tool); `~` shown on generative
  step buttons; spinners and "model calls can take up to a minute" while running; errors shown inline.
- Every representation panel is tagged with its identifier (e.g. `r16_2`), so the design is traceable in the UI.
- Versions: outline versions listed with view/restore; chart shows r20_1 next to the current version; animated
  chart has a version selector (r28_1, r28_2, …); illustration variants (r14) shown next to the selected image.
- P4's r14 has no downstream use in the design, so variants are shown and downloadable but do not replace r11.
- P10 edits text, animation type and callout; targets stay bound from r25 (the design goes r23_2 → tool_4
  without re-matching).
- Chart player animations: highlight (pulsing outline), zoom (viewBox zoom), dim (white mask with a hole),
  annotate (dashed box + callout), reveal (wipe from the left up to the target).
- WebM export records in real time from a canvas with narration mixed through WebAudio.
- Persistence: the whole project autosaved (600 ms debounce) to `data/project.json`; audio in `data/audio/`.

## 6. Verification
- `npm run typecheck` clean; `npm test` 12 tests pass; `npm run build` succeeds.
- `scripts/ui-walkthrough.mjs` ran every process (P1–P13, including P6 with an uploaded CSV) in headless
  Chromium against the production build with real Claude calls, with no console errors; screenshots in
  `data/screens/`.

## 7. Did the design remind me of a published system?
Yes, partly. The tail of the design — narration segments linked to chart elements through the chart's
structure, TTS audio with timings, and animations executed in sync — reminded me of **Data Player**
(Shen et al., "Data Player: Automatic Generation of Data Videos with Narration-Animation Interplay",
IEEE VIS 2023), and the overall document → script → illustrations → chart → video flow resembles the
broader family of LLM-driven data-video/infographic authoring tools (e.g. work in the line of
**Data Director** / text-to-data-video systems). I did not look any of them up, and I cannot say which
specific system this design encodes.

Choices that came from that background knowledge rather than from the design:
- Interpreting r24 as the chart's **scene graph / visual structure** and tool_5 match as **linking narration
  segments to visual elements** by data values (Data Player's text–visual linking idea).
- The **animation vocabulary** (highlight, zoom, dim/fade others, annotate, reveal/wipe) as the categorical r22
  set, and timing each animation by its narration audio duration.
- Treating the whole system as a **data video** generator at all (rather than, say, an infographic or a
  slide deck) was reinforced by that knowledge, though audio (r26) and per-segment timing (r27) already
  point that way in the design.
Everything else (outline schema, narrative-role labels, SVG illustrations, catalog search, Vega-Lite, frame
layout, UI) is my own choice made for this implementation.
