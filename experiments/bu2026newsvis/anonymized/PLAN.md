# PLAN — "System X"

The design has 13 processes with anonymous identifiers (`r1`…`r36`), no goal, no descriptions,
no representation descriptions, no references and no images. Everything below that interprets
what an identifier *contains* is my inference from roles, media, operations and the way the
processes connect. (Defaults were taken without waiting for confirmation, per the experiment rules.)

## Interpretation

Read as a whole, the design turns **source documents** into a **narrated, illustrated data video**:

1. Documents are chunked, matched against the author's focus questions, labelled by narrative role and
   composed into a structured **story outline** (r7) — which the human can edit (P2).
2. From the outline + a style spec, a **narration script** (r9) is written, expanded into **illustration
   prompts** (r10) and rendered by a second model into **illustrations** (r11) (P3); any one can be
   re-prompted (P4).
3. A **dataset** (r16) is found either by searching a built-in catalog (P5) or by having the model select
   the relevant part of an uploaded table (P6).
4. A **chart spec** (Vega-Lite, r18) is generated, validated and rendered (P7); data and chart settings can
   be edited and re-rendered (P8).
5. **Narration segments** with animation instructions (r23) are generated for the chart, linked to chart
   elements via the chart's scene graph, voiced by TTS and played as an **animated chart** (r28) (P9);
   segments can be edited and replayed (P10).
6. Illustrations (P11) and the chart (P12) are cut out by a third model, placed in a 16:9 layout and
   composed into **frames**; P13 composes all frames into the **final video** (r36).

## Stack (empty repo → minimal stack)

- Backend: Node 20 + Express, TypeScript run with `tsx`. Vega + Vega-Lite for chart compile/render
  (server-side, headless SVG). macOS `say` for TTS (fallback: silent WAV of estimated length).
- Frontend: Vite + React + TypeScript, single page with one tab per stage.
- Model provider: one function `callModel(role, prompt, schema)` in `server/model.ts` that shells out to
  `claude -p --output-format json` with `CLAUDECODE` removed; JSON outputs validated with zod.
  - `model_1` (text/structure): `sonnet`, general system prompt.
  - `model_2` (image generator): `sonnet` with an "SVG illustrator" system prompt — images are SVG.
  - `model_3` (extractor/segmenter): `haiku` with a "foreground extraction" system prompt.
- Persistence: whole project state autosaved as JSON to `data/project.json`; audio in `data/audio/`.
- Tests: vitest for the deterministic tools.

## Representations

| id | type (role medium) | contents (inferred) | file |
|---|---|---|---|
| r1 | artifact language* | source documents pasted/uploaded by user | shared/types.ts `Documents`, src/views/SourceView.tsx |
| r2 | artifact language* | focus questions / topics the story should answer | same |
| r3 | artifact language* | chunks (passages) of the documents | `Chunk` |
| r4 | artifact language* | chunks relevant to the focus questions (with score) | `RelevantChunk` |
| r5 | label categorical* | narrative role per chunk: hook / context / data / insight / conclusion / omit | `ChunkLabel` |
| r6 | artifact language* | one composed section text per narrative role | `SectionDraft` |
| r7 | artifact record | story outline {title, summary, sections[{id, role, heading, text, dataNeed}]} | `Outline` |
| r8 | instruction record | style spec {audience, tone, length, visualStyle, palette} | `StyleSpec` |
| r9 | artifact language | narration script | `string` |
| r10 | instruction language* | one illustration prompt per section | `string[]` |
| r11 | artifact visual* | SVG illustrations | `Illustration` |
| r12/r13 | artifact visual / instruction language | the selected illustration and its prompt (r13_2 = edited prompt) | `ImageVariant` |
| r14 | artifact visual | regenerated illustration | `ImageVariant` |
| r15 | instruction record | data request {question, keywords, columns, maxRows} | `DataRequest` |
| r16 | artifact tabular | working dataset {name, columns, rows} | `Table` |
| r17 | artifact tabular | user-uploaded CSV | `Table` |
| r18 | artifact formal | Vega-Lite JSON spec (data inlined) | `string` |
| r19 | evaluation categorical | valid / invalid (+ messages) | `SpecVerdict` |
| r20 | artifact visual | rendered chart SVG | `string` |
| r21 | instruction record | chart overrides {mark, x, y, color, title, sort} | `ChartConfig` |
| r22 | artifact categorical* | enabled animation types: highlight, zoom, dim, annotate, reveal | `AnimationType[]` |
| r23 | artifact record* | narration segments {text, animation, target{field, values}, note} | `Segment` |
| r24 | artifact graph | chart scene graph: nodes {id, parent, mark, datum, bounds} | `SceneGraph` |
| r25 | artifact record* | segments bound to scene-graph nodes {…segment, nodeIds, bounds} | `BoundSegment` |
| r26 | artifact audio* | TTS WAV per segment | `AudioClip` |
| r27 | artifact record* | timing {index, start, duration} | `Timing` |
| r28 | artifact visual | animated chart (SVG + timeline), played in the browser | `AnimatedChart` |
| r29 | artifact visual* | illustration cut-outs (background removed) | `string[]` |
| r30 | selection spatial* | bounding boxes of cut-outs | `Box[]` |
| r31 | artifact spatial* | placements of cut-outs in the 1280×720 frame | `Placement[]` |
| r32 | artifact visual* | illustration frames | `Frame[]` |
| r33 | artifact visual | chart foreground (decoration removed) | `string` |
| r34 | artifact spatial* | per-segment focus regions/viewports in the frame | `Placement[]` |
| r35 | artifact visual* | chart frames | `Frame[]` |
| r36 | artifact visual | final composed video (frame sequence + audio, WebM export) | `FinalVideo` |

## Transformations (process order)

| P | step | implementation | file |
|---|---|---|---|
| 1 | [model_1 decompose] r1 → r3 | `decomposeDocuments` | server/processes.ts, prompts.ts |
| 1 | [tool_1 match] r3+r2 → r4 | `tool1MatchChunks` (TF-IDF cosine) | server/tools/tfidf.ts |
| 1 | [model_1 assign] r3+r4 → r5 | `assignLabels` | server/processes.ts |
| 1 | [model_1 compose]~ r3+r5 → r6 | `composeSections` | server/processes.ts |
| 1 | [model_1 compose]~ r6 → r7 | `composeOutline` | server/processes.ts |
| 2 | [human modify] r7_1 → r7_2 | `OutlineEditor` | src/views/OutlineView.tsx |
| 3 | [human specify] → r8 | `StyleForm` | src/views/StoryView.tsx |
| 3 | [model_1 generate]~ r7+r8 → r9 | `generateScript` | server/processes.ts |
| 3 | [model_1 expand]~ r9+r7+r8 → r10 | `expandImagePrompts` | server/processes.ts |
| 3 | [model_2 generate]~ r10 → r11 | `generateIllustration` | server/processes.ts |
| 4 | [human select] r11+r10 → r12+r13 | gallery click | src/views/StoryView.tsx |
| 4 | [human modify] r13_1 → r13_2 | prompt textarea | src/views/StoryView.tsx |
| 4 | [model_2 generate]~ r13_2 → r14 | `generateIllustration` | server/processes.ts |
| 5 | [human specify] → r15 | `DataRequestForm` | src/views/DataView.tsx |
| 5 | [tool_2 match] r7+r15 → r16 | `tool2MatchCatalog` | server/tools/catalog.ts |
| 6 | [human specify] r7+r17 → r15 | upload + form | src/views/DataView.tsx |
| 6 | [model_1 select] r7+r17+r15 → r16 | `selectFromTable` | server/processes.ts |
| 7 | [model_1 generate]~ r16+r9 → r18 | `generateChartSpec` | server/processes.ts |
| 7 | [tool_3 evaluate] r18 → r19 | `tool3Evaluate` | server/tools/vega.ts |
| 7 | [tool_3 execute] r18 → r20 | `tool3Execute` | server/tools/vega.ts |
| 8 | [human modify] r16_1 → r16_2 + r21 | table editor + chart config form | src/views/ChartView.tsx |
| 8 | [tool_3 execute] r16_2+r21+r18 → r20_2 | `tool3Execute` | server/tools/vega.ts |
| 9 | [model_1 generate]~ r18+r7+r2+r22 → r23 | `generateSegments` | server/processes.ts |
| 9 | [tool_3 translate] r18 → r24 | `tool3Translate` | server/tools/vega.ts |
| 9 | [tool_5 match] r23+r24 → r25 | `tool5Match` | server/tools/bind.ts |
| 9 | [tool_4 translate] r25 → r26+r27 | `tool4Translate` | server/tools/tts.ts |
| 9 | [tool_5 execute] → r28 | `tool5Execute` | server/tools/bind.ts, src/components/ChartPlayer.tsx |
| 10 | [human modify] r23_1 → r23_2 | segment editor | src/views/AnimateView.tsx |
| 10 | [tool_4 translate], [tool_5 execute] → r28_2 | same functions | as above |
| 11 | [model_3 extract] r11 → r29 | `extractForeground` | server/processes.ts |
| 11 | [tool_6 extract] r29 → r30 | `tool6ExtractBoxes` | src/tools/layout.ts |
| 11 | [tool_6 select] r30 → r31 | `tool6SelectPlacements` | src/tools/layout.ts |
| 11 | [tool_7 compose] → r32 | `tool7ComposeIllustrationFrames` | src/tools/compose.ts |
| 12 | [model_3 extract] r20 → r33 | `extractForeground` (chart variant) | server/processes.ts |
| 12 | [tool_6 select] r33+r25 → r34 | `tool6SelectChartRegions` | src/tools/layout.ts |
| 12 | [tool_7 compose] → r35 | `tool7ComposeChartFrames` | src/tools/compose.ts |
| 13 | [tool_7 compose] r32+r35 → r36 | `tool7ComposeVideo` | src/tools/compose.ts, src/components/VideoPlayer.tsx |

## Images
The design lists none.

## Open choices and defaults taken
- Provider: Claude Code CLI (`claude -p`), swappable behind `callModel`.
- Image generation: model_2 produces SVG (no image API available).
- Persistence: JSON file on the server.
- Layout: a stepper with tabs (Sources → Outline → Story & Images → Data → Chart → Animate → Compose).
- Downstream processes use the *current* version of shared state (e.g. edited r7_2), since the design's
  connections say they "work with" the same identifier.
