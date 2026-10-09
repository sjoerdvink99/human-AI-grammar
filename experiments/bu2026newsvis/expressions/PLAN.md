# PLAN — System X (financial data-video authoring)

The design (13 processes, no goal/descriptions/references/images) reads as a pipeline that turns
financial source text into a narrated **data video**: a script, illustrations, a chart, an animated
narrated chart, saliency-aware layouts and finally a composed video. Defaults below were taken
without waiting for confirmation (controlled experiment).

## Stack (repository was empty)

- **Frontend**: Vite + React + TypeScript, Zustand store (`client/src/store.ts`), Vega + Vega-Lite for charts.
- **Backend**: Express + TypeScript (run with `tsx`), in `server/`.
- **Models**: every model step goes through `callModel()` in `server/llm.ts`, which spawns
  `claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the env.
  - `model_1` = text LLM (decompose, assign, compose, generate metaphor, expand, select, generate spec, generate plans)
  - `model_2` = image generator → implemented as Claude producing a self-contained SVG illustration
  - `model_3` = saliency model → implemented as Claude predicting a coarse saliency grid from SVG markup
- **TTS (tool_4)**: macOS `say` → WAV + estimated word timings; silent fallback with estimated durations.
- **Persistence**: in-browser state, autosaved to localStorage; audio files under `server/audio/`.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| source_fragments | `string[]` | pasted news/report fragments, one per text box | client/src/types.ts |
| financial_knowledge | `KnowledgeEntry[]` `{id, term, text}` | built-in financial knowledge base (editable list) | server/knowledge.ts |
| semantic_chunks | `string[]` | one self-contained fact/claim per chunk | types.ts |
| knowledge_matches | `KnowledgeMatch[]` `{chunkIndex, entries[], score}` | knowledge entries relevant to each chunk | types.ts |
| attribute_labels | `AttributeLabel[]` one of `background, event, trend, comparison, cause, outlook, risk` | narrative attribute per chunk | types.ts |
| narrative_sections | `string[]` | ordered narrative paragraphs | types.ts |
| script | `Script` `{title, sections:[{id, heading, narration, attribute, data_entities[], visual_cue}]}` | versioned (script_1, script_2…) | types.ts |
| image_settings | `{style, palette, mood, aspect}` | form | types.ts |
| visual_metaphor | `string` | one overarching visual metaphor | types.ts |
| image_prompts / image_prompt | `string[]` | one prompt per script section | types.ts |
| illustrations / illustration / replacement_illustration | `Illustration {id, sectionId, prompt, svg, version}` | SVG images | types.ts |
| time_range | `{start, end}` (YYYY-MM) | form | types.ts |
| uploaded_table | `Table {columns, rows}` | parsed CSV | types.ts |
| chart_data | `Table` (versioned 1,2) | rows/columns | types.ts |
| vega_spec | Vega-Lite JSON | formal | types.ts |
| spec_check | `'valid' \| 'invalid'` + message | evaluation | types.ts |
| chart_settings | `{title, width, height, color, markType}` | overrides | types.ts |
| chart / chart_2 | rendered Vega view (SVG) | visual | ChartView.tsx |
| animation_effects | fixed set `fade-in, highlight, grow, zoom, trace, annotate, pulse` | categorical | types.ts |
| animation_plans | `AnimationPlan {id, sectionId, narration, effect, target:{field, values[]}, annotation}` (versioned) | records | types.ts |
| scenegraph | `SceneNode` tree from the Vega view | graph | client/src/tools/scenegraph.ts |
| bound_animations | `BoundAnimation {plan, itemIds[]}` | records | types.ts |
| narration_segments | `{planId, url, duration}` | audio | server/tts.ts |
| word_timings | `{planId, words:[{word,start,end}]}` | records | server/tts.ts |
| animated_chart | the playable animated chart (player over chart SVG) | visual | AnimatedChart.tsx |
| saliency_maps / chart_saliency | `number[][]` grid (rendered as heat overlay) | visual | types.ts |
| salient_regions | `Rect[]` per illustration | selection spatial | tools/saliency.ts |
| narrative_layouts / annotation_layouts | `{textBox: Rect, anchor}` | spatial | tools/layout.ts |
| narrative_clips / visualization_clips | `Clip {kind, duration, …}` | visual | types.ts |
| data_video | ordered `Clip[]` timeline + player | visual | VideoPlayer.tsx |

## Transformations (process order)

| # | Actor op | Implementation | File |
| --- | --- | --- | --- |
| P1 | model_1 decompose | `POST /api/decompose` | server/routes.ts |
| P1 | tool_1 match | `matchKnowledge()` TF-IDF cosine | server/tools.ts |
| P1 | model_1 assign | `POST /api/assign` | server/routes.ts |
| P1 | model_1 compose~ (sections) | `POST /api/compose-sections` | server/routes.ts |
| P1 | model_1 compose~ (script) | `POST /api/compose-script` | server/routes.ts |
| P2 | human modify | ScriptEditor (editable fields, version history) | client/src/panels/ScriptPanel.tsx |
| P3 | human specify | ImageSettings form | IllustrationPanel.tsx |
| P3 | model_1 generate~ | `POST /api/visual-metaphor` | routes.ts |
| P3 | model_1 expand~ | `POST /api/image-prompts` | routes.ts |
| P3 | model_2 generate~ | `POST /api/illustrate` (per prompt) | routes.ts |
| P4 | human select / modify | click thumbnail, edit prompt, regenerate | IllustrationPanel.tsx |
| P5 | human specify + tool_2 match | time range form; `matchDataset()` | ChartPanel.tsx, server/datasets.ts |
| P6 | human specify + model_1 select | CSV upload + range; `POST /api/select-data` then apply selection in code | ChartPanel.tsx, routes.ts |
| P7 | model_1 generate~ | `POST /api/vega-spec` | routes.ts |
| P7 | tool_3 evaluate / execute | `checkSpec()` (vega-lite compile + field checks), `renderSpec()` | client/src/tools/vega.ts |
| P8 | human modify + tool_3 execute | editable data table + settings → re-render | ChartPanel.tsx |
| P9 | model_1 generate~ | `POST /api/animation-plans` | routes.ts |
| P9 | tool_3 translate | `extractScenegraph()` | tools/scenegraph.ts |
| P9 | tool_5 match | `bindAnimations()` | tools/animation.ts |
| P9/P10 | tool_4 translate | `POST /api/tts` (macOS say) | server/tts.ts |
| P9/P10 | tool_5 execute | `AnimatedChart` player | AnimatedChart.tsx |
| P10 | human modify | plan editor | AnimationPanel.tsx |
| P11/P12 | model_3 extract | `POST /api/saliency` | routes.ts |
| P11 | tool_6 extract | `extractRegions()` | tools/saliency.ts |
| P11/P12 | tool_6 select | `selectTextLayout()` | tools/layout.ts |
| P11/P12/P13 | tool_7 compose | `composeNarrativeClips`, `composeVisualizationClips`, `composeVideo` | tools/compose.ts |

## Layout

One page, five tabs following the pipeline: **1 Script → 2 Illustrations → 3 Chart → 4 Animation → 5 Video**.
Each tab shows its inputs on the left and the generated artifact on the right.

## Open choices (defaults taken)

- Provider: Claude Code CLI behind `callModel()`; model_2 and model_3 emulated with Claude (no image/saliency model available).
- Data for tool_2: bundled synthetic monthly financial series (clearly labelled demo data).
- Video: composed in-browser timeline player (DOM/SVG + audio), not an encoded MP4.
- Script versions: downstream processes use the current script version; history kept for revert.
