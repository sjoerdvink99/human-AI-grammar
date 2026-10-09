# PLAN — System X (financial data-video authoring tool)

The design has no references and no images. Plan written per the skill; defaults taken without waiting.

## Stack (repository was empty)

| Concern | Choice |
| --- | --- |
| Frontend | Vite + React 18 + TypeScript (`web/`) |
| Backend | Node 20 + Express, TypeScript run with `tsx` (`server/`) |
| Shared types | `shared/types.ts` — one type per representation |
| model_1 (LLM) | `claude -p --output-format json` with `CLAUDECODE` removed, behind `callLLM()` in `server/llm.ts` |
| model_2 (diffusion) | `generateImage()` in `server/imageGen.ts`. No diffusion model / API key available, so the default provider asks the LLM CLI for a styled SVG illustration; the function is the swap point for a real diffusion API |
| model_3 (saliency) | `computeSaliency()` in `web/src/lib/saliency.ts` — classic spectral-residual-free center-surround colour/luminance contrast saliency on a canvas (no learned saliency model available locally); swap point |
| tool_1 vector DB | in-memory TF-IDF vector index + cosine search (`server/vectorIndex.ts`) over `server/data/financialKnowledge.json` |
| tool_2 financial API | SEC EDGAR XBRL `companyconcept` API (`server/financialData.ts`) with generic User-Agent; falls back to bundled sample figures when offline |
| tool_3 chart spec | Vega-Lite compile + Vega parse validation on server (`server/chartSpec.ts`); rendering + scenegraph extraction in browser with `vega` |
| tool_4 speech | macOS `say` → WAV per segment, word timings estimated proportional to syllables (`server/tts.ts`); silent fallback with estimated timings |
| tool_5 scenegraph binding + animation | `web/src/lib/animation.ts` — bind plan targets to scenegraph items by datum, canvas animation player |
| tool_6 layout | `web/src/lib/layout.ts` — salient region extraction, template selection, annotation placement optimisation |
| tool_7 clip rendering / montage | `web/src/lib/video.ts` — canvas clip renderer, montage player, MediaRecorder WebM export (no ffmpeg present) |
| Persistence | project state in browser `localStorage`; generated assets (SVG, WAV) on disk in `server/data/assets/` served statically |

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| source_fragments | `string[]` | pasted news fragments | shared/types.ts, NarrativeView |
| financial_knowledge | `KnowledgeEntry[]` | attribute, definition, examples | server/data/financialKnowledge.json |
| semantic_chunks | `Chunk[]` {id,text} | event-related chunks | shared/types.ts |
| knowledge_matches | `KnowledgeMatch[]` {chunkId, entries[]} | top-k entries per chunk | shared/types.ts |
| attribute_labels | `AttributeLabel[]` {chunkId, attribute} | attribute from fixed set incl. `non-financial`; enforced in code | shared/types.ts |
| narrative_sections | `NarrativeSection[]` {attribute, text} | one per attribute | shared/types.ts |
| script | `Script` {title, company, ticker, clips[]: {id, attribute, heading, caption, narration}} | ordered (inverted pyramid) | shared/types.ts |
| image_settings | `ImageSettings` {style, palette, mood, aspect} | instruction form | IllustrationView |
| visual_metaphor | `string` | one shared metaphor | IllustrationView |
| image_prompts | `string[]` (by clip id) | one prompt per caption | shared/types.ts |
| illustrations | `Illustration[]` {clipId, url, prompt, history[]} | gallery | IllustrationView |
| time_range | `TimeRange` {start, end} | years | DataView |
| uploaded_table / chart_data | `Table` {columns, rows} per attribute | data frame | DataView |
| vega_spec | `object` (Vega-Lite) | formal, shown highlighted/editable | ChartView |
| spec_check | `'valid' \| 'repaired' \| 'fallback' \| 'invalid'` + errors | evaluation badge | ChartView |
| chart / chart_settings | rendered SVG; {chartType, color, title, showLabels} | | ChartView |
| animation_effects | fixed list: highlight, fade-in, grow, pulse, zoom, underline, arrow | categorical | shared/types.ts |
| animation_plans | `AnimationPlan[]` {narration, annotation, target{field,value}, effect} | | AnimationView |
| scenegraph | `SceneItem[]` {id, bounds, datum, markType} | | web/src/lib/animation.ts |
| bound_animations | plan + matched item ids/bounds | | animation.ts |
| narration_segments / word_timings | WAV url, `{word,start,end}[]` | | server/tts.ts |
| animated_chart | canvas player | | AnimatedChart component |
| saliency_maps / chart_saliency | grayscale Float32 maps shown as heatmap images | | saliency.ts |
| salient_regions | bbox per illustration | | layout.ts |
| narrative_layouts | {captionPlacement, animationTemplate, focus} | | layout.ts |
| annotation_layouts | box per annotation | | layout.ts |
| narrative_clips / visualization_clips | `Clip` descriptors rendered on canvas | | video.ts |
| data_video | WebM blob | | ExportView |

## Transformations (process order)

| P | step | implementation |
| --- | --- | --- |
| 1 | model_1 decompose | `POST /api/narrative/decompose` → `decompose()` server/narrative.ts |
| 1 | tool_1 match | `POST /api/narrative/match` → `vectorIndex.search()` |
| 1 | model_1 assign | `POST /api/narrative/assign` → `assign()` (validated against attribute set) |
| 1 | model_1 compose (sections) | `POST /api/narrative/sections` → `composeSections()` |
| 1 | model_1 compose (script) | `POST /api/narrative/script` → `composeScript()` |
| 2 | human modify | editable script table in NarrativeView (revert to script_1) |
| 3 | human specify | ImageSettings form |
| 3 | model_1 generate | `POST /api/illustrations/metaphor` |
| 3 | model_1 expand | `POST /api/illustrations/prompts` |
| 3 | model_2 generate | `POST /api/illustrations/generate` (per clip, parallel) |
| 4 | human select / modify / model_2 generate | gallery card → prompt editor → Regenerate (history kept) |
| 5 | human specify + tool_2 match | time-range form → `POST /api/data/edgar` |
| 6 | human specify + model_1 select | CSV upload → `POST /api/data/filter` (LLM picks rows/cols; applied in code) |
| 7 | model_1 generate / tool_3 evaluate / tool_3 execute | `POST /api/charts/spec` (generate → validate → repair once → template fallback); browser render |
| 8 | human modify + tool_3 execute | table filters + settings panel → `applyChartSettings()` + re-render |
| 9 | model_1 generate | `POST /api/animations/plan` |
| 9 | tool_3 translate | `extractScenegraph()` (browser vega View) |
| 9 | tool_5 match | `bindAnimations()` |
| 9 | tool_4 translate | `POST /api/tts` |
| 9 | tool_5 execute | `AnimatedChart` canvas player |
| 10 | human modify → tool_4 → tool_5 | editable plan rows → "Apply & re-narrate" |
| 11 | model_3 extract / tool_6 extract / tool_6 select / tool_7 compose | Layout view, "Lay out narrative clips" |
| 12 | model_3 extract / tool_6 select / tool_7 compose | "Lay out visualization clips" |
| 13 | tool_7 compose | Export view: preview montage + record WebM |

## Open choices (defaults taken)

- Layout: a left step-rail with six tabs (Narrative · Illustrations · Data · Charts & Animation · Layout · Export), mirroring the processes.
- One chart per financial script clip (attribute); non-financial clips get narrative clips only.
- Video order: for each script clip, narrative clip then its visualization clip.
- LLM model: CLI default; override with `LLM_MODEL` env var.
