# Game Story Studio (System X)

![Screenshot of the rebuilt app](screenshot.webp)

You pick a basketball game and write an *insight* about it. The app turns the insight into a short **data video story**: a sequence of episodes, each with a game clip, a chart overlay and narration. You can then explore the game flow, reorder episodes, rewrite episode descriptions and customise the charts.

It was built from `design.json` (Human-AI grammar). See `PLAN.md` for the plan and `NOTES.md` for every decision the design left open.

## Run

```bash
npm install
npm run dev        # API on :3017, UI on http://localhost:5173
npm test           # vitest: deterministic tools
npm run typecheck
npm start          # production build served by the API server on :3017
```

Model steps call the local Claude Code CLI (`claude -p --output-format json`, with `CLAUDECODE` removed from the environment). The only provider code is `server/model.ts#callModel`. Set `MODEL` to choose the model (default `haiku`). `npx tsx scripts/smoke.ts "<insight>"` runs processes 2 and 5 without the UI.

Game data and video are **synthetic**: `tool_1` simulates three fictional games from fixed seeds, and clips are drawn on a canvas from the play-by-play.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `[tool_1 execute]` game_id → box_scores, events, metadata, video_clips | `server/tools/tool1_game.ts#loadGame`, UI `src/components/Panels.tsx#GamePicker` |
| 2 | `[human specify]` insight | `Panels.tsx#InsightForm` |
| 2 | `[model_1 extract]` entities | `server/models/model1_entities.ts#extractEntities` (+ `validateEntities` checks against the roster) |
| 2 | `[tool_2 decompose]` propositions | `server/tools/tool2_decompose.ts#decompose` |
| 2 | `[model_2 assign]` topic + task | `server/models/model2_labels.ts#assignLabels` |
| 2 | `[tool_4 extract]` selected_stats + selected_events | `server/tools/tool4_story.ts#extractData` |
| 2 | `[tool_3 extract]` clip_times | `server/tools/tool3_clips.ts#extractClipTimes` |
| 2 | `[tool_4 match]` aligned_clips | `tool4_story.ts#matchClips` |
| 2 | `[tool_4 select]` story_template | `tool4_story.ts#selectTemplate` |
| 2 | `[tool_4 compose]` episode_outlines + event_sequences | `tool4_story.ts#composeOutlines` |
| 2 | `[model_3 generate]~` descriptions + titles | `server/models/model3_writer.ts#generateDescriptions` |
| 2 | `[tool_5 extract]` data_facts | `server/tools/tool5_facts.ts#extractFacts` |
| 2 | `[tool_5 execute]` chart_tables | `tool5_facts.ts#executeFacts` |
| 2 | `[tool_5 translate]` charts | `server/tools/tool5_charts.ts#translateCharts` → `src/components/ChartView.tsx` |
| 2 | `[model_3 generate]~` episode_texts | `model3_writer.ts#generateEpisodeTexts` (+ `ungroundedNumbers` check) |
| 2 | `[tool_5 compose]` news + episodes | `server/tools/tool5_compose.ts` → `src/components/NewsPlayer.tsx` |
| 3 | `[tool_5 translate]` gameflow | `tool5_charts.ts#translateGameflow` → `src/components/GameFlow.tsx` |
| 3 | `[human select]` event_selection | click on a dot in `GameFlow.tsx` |
| 3 | `[tool_5 extract]` event_detail | `tool5_facts.ts#extractEventDetail` → `GameFlow.tsx#EventDetailCard` |
| 4 | `[human modify]` episodes_2 / `[tool_5 compose]` reordered_news | `src/components/Editors.tsx#EpisodeList`, `server/pipeline.ts#reorderNews` |
| 5 | `[human modify]` → extract → execute → translate → `[model_3 generate]~` → compose | `Editors.tsx#DescriptionEditor`, `pipeline.ts#reviseDescriptions` |
| 6 | `[human modify]` data_facts_2 + chart_settings → execute → translate → compose | `Editors.tsx#ChartEditor`, `pipeline.ts#customizeCharts` |

The pipeline panel in the UI lists every transformation as it runs, under its design name, and shows the representation it produced.
