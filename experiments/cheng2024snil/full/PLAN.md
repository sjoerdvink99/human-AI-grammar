# PLAN — System X (episode-based basketball news)

Design: `design.json` (6 processes, no references, no images).
Repository was empty → proposed stack (taken as default, not waiting for confirmation):

- **Backend**: Node 20 + Express + TypeScript (run with `tsx`). All `tool_*` steps and all `model_*` steps run here.
- **Frontend**: Vite + React + TypeScript, no UI framework, hand-written CSS. Charts and the gameflow are SVG.
- **Models**: every model step goes through one function `callModel()` in `server/model/provider.ts`, which shells out to
  `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from the environment.
  model_1 (NER) and model_2 (classifier) use `--model haiku`; model_3 (LLM writer) uses `--model sonnet`. Swap provider by editing that one file.
- **Persistence**: in-memory story store keyed by story id, mirrored to `data/stories/*.json`.

## Representations

| id | type (grammar) | contents | file |
|---|---|---|---|
| game_id | selection categorical | NBA game id string chosen from a game menu | `shared/types.ts` (`GameId`), `client/src/components/GamePicker.tsx` |
| box_scores | artifact tabular | rows: one per player and per team, PTS/REB/AST/STL/BLK/TOV/FGM/FGA/3PM/3PA/FTM/FTA/MIN/+- | `shared/types.ts` (`BoxScoreRow`) |
| events | artifact tabular | play-by-play rows: id, period, clock, elapsed sec, team, player, type, description, points, score home/away | `shared/types.ts` (`GameEvent`) |
| metadata | artifact record | gameId, date, arena, home/away team (name, tricode), final score, quarter scores | `shared/types.ts` (`GameMetadata`) |
| video_clips | artifact visual* | highlight clips: id, poster frame PNG (broadcast frame with scorebug), caption | `server/tools/tool1_nbaClient.ts`, `server/tools/clipRenderer.ts` |
| insight | instruction language | the user's typed insight | `client/src/components/InsightForm.tsx` |
| entities | artifact record | {players[], teams[], other[]} resolved to roster ids | `server/model/model1_ner.ts` |
| propositions | artifact record* | {subject, relation, object} triples | `server/tools/tool2_openie.ts` |
| topic | label categorical | one of player_performance, team_battle, momentum_shift, clutch_moment, game_recap | `server/model/model2_classify.ts` |
| task | label categorical | one of retrieve_value, compare, trend, find_extreme, distribution | same |
| selected_stats | artifact tabular | box-score rows for the entities (or top performers) | `server/tools/tool4_story.ts` |
| selected_events | artifact tabular | events relevant to entities/topic | same |
| clip_times | artifact record* | {clipId, period, clock, confidence, rawText} read by OCR | `server/tools/tool3_ocr.ts` |
| aligned_clips | artifact visual* | clips with matched event id | `server/tools/tool4_story.ts` |
| story_template | artifact record | template id, name, ordered episode slots with segmentation rule | `server/tools/templates.ts` |
| episode_outlines | artifact record* | index, narrative role, time span, focus entities, key numbers | `server/tools/tool4_story.ts` |
| event_sequences | artifact tabular* | events per episode | same |
| episode_descriptions | artifact language* | 1–2 sentence descriptions (model_3) | `server/model/model3_writer.ts` |
| episode_titles | artifact language* | short titles (model_3) | same |
| data_facts | artifact record* | {type, measure, subjects, scope, value(s), caption} per episode | `server/tools/tool5_facts.ts` |
| chart_tables | artifact tabular* | {columns, rows} backing each chart | `server/tools/tool5_facts.ts` |
| charts | artifact visual* | SVG strings, chart type from fact type or settings | `server/tools/tool5_charts.ts` |
| episode_texts | artifact language* | narrative paragraph per episode (model_3) | `server/model/model3_writer.ts` |
| news | artifact multimodal | headline (from metadata), ordered episodes with title, text, chart, clips | `shared/types.ts` (`News`), `server/tools/tool5_compose.ts` |
| episodes | artifact record* | episode thumbnails (id, title, mini chart) in the story editor | `client/src/components/StorylineEditor.tsx` |
| gameflow | artifact visual | SVG score-differential timeline with event markers | `client/src/components/Gameflow.tsx` |
| event_selection | selection categorical | hovered event id | same |
| event_detail | artifact record | the full play-by-play row and score context | same |
| reordered_news / episode_revised_news / chart_customized_news | artifact multimodal | new versions of the stored news | `server/tools/tool5_compose.ts` |
| revised_data_facts, revised_chart_tables, revised_charts, revised_episode_texts | as above | recomputed for one edited episode | `server/pipeline/process5.ts` |
| chart_settings | instruction record | {chartType, factType, measure, subjects[]} | `client/src/components/ChartControls.tsx` |
| custom_chart_tables, custom_charts | as above | recomputed from settings | `server/pipeline/process6.ts` |

## Transformations (process order)

| # | step | function / component | file |
|---|---|---|---|
| P1 | [tool_1 execute] | `collectGame(gameId)` (NBA CDN client, falls back to bundled simulated games) | `server/tools/tool1_nbaClient.ts` |
| P2 | [human specify] | `InsightForm` | client |
| P2 | [model_1 extract] | `extractEntities()` | `server/model/model1_ner.ts` |
| P2 | [tool_2 decompose] | `decomposeInsight()` (compromise POS + clause splitting) | `server/tools/tool2_openie.ts` |
| P2 | [model_2 assign] | `classifyInsight()` | `server/model/model2_classify.ts` |
| P2 | [tool_4 extract] | `retrieveEvidence()` | `server/tools/tool4_story.ts` |
| P2 | [tool_3 extract] | `readClipTimes()` (tesseract.js on scorebug crop) | `server/tools/tool3_ocr.ts` |
| P2 | [tool_4 match] | `alignClips()` | `server/tools/tool4_story.ts` |
| P2 | [tool_4 select] | `selectTemplate()` | `server/tools/templates.ts` |
| P2 | [tool_4 compose] | `composeOutline()` | `server/tools/tool4_story.ts` |
| P2 | [model_3 generate]~ | `generateEpisodeDescriptions()` | `server/model/model3_writer.ts` |
| P2 | [tool_5 extract] | `deriveDataFacts()` | `server/tools/tool5_facts.ts` |
| P2 | [tool_5 execute] | `buildChartTable()` | `server/tools/tool5_facts.ts` |
| P2 | [tool_5 translate] | `renderChart()` | `server/tools/tool5_charts.ts` |
| P2 | [model_3 generate]~ | `generateEpisodeTexts()` | `server/model/model3_writer.ts` |
| P2 | [tool_5 compose] | `composeNews()` | `server/tools/tool5_compose.ts` |
| P3 | [tool_5 translate] | `buildGameflow()` + `Gameflow` SVG | `shared/gameflow.ts`, client |
| P3 | [human select] | hover on gameflow marker | `Gameflow.tsx` |
| P3 | [tool_5 extract] | `eventDetail()` | `shared/gameflow.ts` |
| P4 | [human modify] | drag/remove/add thumbnails | `StorylineEditor.tsx` |
| P4 | [tool_5 compose] | `composeNews()` via `POST /api/stories/:id/order` | server |
| P5 | [human modify] | description textarea in `EpisodeEditor` | client |
| P5 | [tool_5 extract/execute/translate] | `deriveDataFacts`/`buildChartTable`/`renderChart` | server |
| P5 | [model_3 generate]~ | `generateEpisodeTexts()` for that episode | server |
| P5 | [tool_5 compose] | `composeNews()` | server |
| P6 | [human modify] | `ChartControls` | client |
| P6 | [tool_5 execute/translate/compose] | `buildChartTable`/`renderChart`/`composeNews` via `POST /api/stories/:id/episodes/:eid/chart` | server |

## Images
None in the design.

## Open choices (default taken)
- Provider: Claude Code CLI behind `callModel()`.
- Data: NBA.com CDN is blocked (HTTP 403) from this machine, so tool_1 tries the live client first and falls back to a bundled, clearly labelled simulated game set (fictional teams/players). No real video is available; clips are rendered broadcast poster frames with a scorebug that OCR reads.
- Layout: three-column editor (left: game + insight + pipeline trace; centre: news story; right: episode editor + gameflow), storyline thumbnails strip above the story.
- Persistence: memory + JSON files.
