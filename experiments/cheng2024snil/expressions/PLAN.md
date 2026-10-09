# PLAN — System X (insight-driven data video news for a basketball game)

The design has no goal, no descriptions, no representation descriptions, no references and no images.
Everything below the expressions is inferred and was taken as the default without waiting for confirmation
(experiment instructions).

Interpretation: a user picks a game (process 1), writes an *insight* about it (process 2). The system finds the
entities, decomposes the insight, labels topic and task, pulls the relevant statistics, events and video clips,
fills a story template, writes episode descriptions and titles, derives data facts and charts, writes episode
narration, and composes a multimodal *news* piece (a sequence of video episodes with chart overlays and narration).
Processes 3–6 are interactive modes over the finished news: game-flow exploration, reordering episodes,
editing episode descriptions, customising facts/charts.

## Stack (repository was empty)

- Vite + React + TypeScript frontend (`src/`), Express backend in TypeScript run with `tsx` (`server/`), shared types (`shared/`).
- Charts hand-rolled as SVG (no chart library). Video clips are synthetic: rendered on a `<canvas>` from the
  play-by-play (no real footage is available).
- Model provider: `server/model.ts#callModel` spawns `claude -p --output-format json --tools ""` with `CLAUDECODE` removed. One function, swappable.
- Tests: vitest for deterministic tools. Persistence: in-memory on server; news versions kept on the client.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| game_id | selection categorical | one id from the fixed game catalogue | shared/types.ts `GameId` |
| box_scores | artifact tabular | per-player rows: team, MIN, PTS, REB, AST, STL, BLK, FGM/FGA, 3PM/3PA, FTM/FTA, TOV, PF | `BoxScoreRow[]` |
| events | artifact tabular | play-by-play rows: id, period, clock, gameSec, team, player, type, points, score, description, videoSec | `GameEvent[]` |
| metadata | artifact record | teams, rosters, date, venue, final and per-period scores | `GameMetadata` |
| video_clips | artifact visual * | one broadcast clip per period with video time range | `VideoClip[]` |
| insight | instruction language | user's free-text claim about the game | string |
| entities | artifact record | players, teams, periods, stats, event types mentioned (validated against roster) | `Entities` |
| propositions | artifact record * | atomic (subject, measure, scope) claims | `Proposition[]` |
| topic | label categorical | player_performance, team_performance, momentum, matchup, clutch | `Topic` |
| task | label categorical | trend, comparison, distribution, extreme, value | `Task` |
| selected_stats | artifact tabular | box-score subset for the entities | `BoxScoreRow[]` |
| selected_events | artifact tabular | events matching entities | `GameEvent[]` |
| clip_times | artifact record * | video time windows of the selected events | `ClipTime[]` |
| aligned_clips | artifact visual * | clips cut to those windows | `AlignedClip[]` |
| story_template | artifact record | template chosen by topic × task: ordered episode slots | `StoryTemplate` |
| episode_outlines | artifact record * | slot role, goal, events, clip, intended chart kind | `EpisodeOutline[]` |
| event_sequences | artifact tabular * | events per episode | `GameEvent[][]` |
| episode_descriptions / titles | artifact language * | model_3 output | `string[]` |
| data_facts | artifact record * | kind, subjects, measure, scope per episode | `DataFact[]` |
| chart_tables | artifact tabular * | computed rows for each fact | `ChartTable[]` |
| charts | artifact visual * | chart specs rendered as SVG | `ChartSpec[]` |
| episode_texts | artifact language * | narration for each episode | `string[]` |
| news | artifact multimodal | ordered episodes: title, clip, chart overlay, narration | `News` |
| episodes | artifact record * | the episode records composing the news (order) | `Episode[]` |
| gameflow | artifact visual | score-margin chart over the whole game | `GameFlow` component |
| event_selection | selection categorical | id of the clicked event | number |
| event_detail | artifact record | event + score + player's running stats + clip window | `EventDetail` |
| chart_settings | instruction record | chart kind, colour, labels, highlight subject | `ChartSettings` |

## Transformations

| process | step | code |
| --- | --- | --- |
| 1 | tool_1 execute | `server/tools/tool1_game.ts#loadGame` |
| 2 | human specify | `src/components/InsightForm.tsx` |
| 2 | model_1 extract | `server/models/model1_entities.ts#extractEntities` |
| 2 | tool_2 decompose | `server/tools/tool2_decompose.ts#decompose` |
| 2 | model_2 assign | `server/models/model2_labels.ts#assignLabels` |
| 2 | tool_4 extract | `server/tools/tool4_story.ts#extractData` |
| 2 | tool_3 extract | `server/tools/tool3_clips.ts#extractClipTimes` |
| 2 | tool_4 match | `server/tools/tool4_story.ts#matchClips` |
| 2 | tool_4 select | `server/tools/tool4_story.ts#selectTemplate` |
| 2 | tool_4 compose | `server/tools/tool4_story.ts#composeOutlines` |
| 2 | model_3 generate (1) | `server/models/model3_writer.ts#generateDescriptions` |
| 2 | tool_5 extract | `server/tools/tool5_facts.ts#extractFacts` |
| 2 | tool_5 execute | `server/tools/tool5_facts.ts#executeFacts` |
| 2 | tool_5 translate | `server/tools/tool5_charts.ts#translateCharts` |
| 2 | model_3 generate (2) | `server/models/model3_writer.ts#generateEpisodeTexts` |
| 2 | tool_5 compose | `server/tools/tool5_compose.ts#composeNews` |
| 3 | tool_5 translate / human select / tool_5 extract | `tool5_charts.ts#translateGameflow`, `src/components/GameFlow.tsx`, `tool5_facts.ts#extractEventDetail` |
| 4 | human modify / tool_5 compose | `src/components/EpisodeList.tsx`, `composeNews` |
| 5 | human modify → extract → execute → translate → model_3 generate → compose | `src/components/DescriptionEditor.tsx`, `server/pipeline.ts#reviseDescriptions` |
| 6 | human modify → execute → translate → compose | `src/components/ChartEditor.tsx`, `server/pipeline.ts#customizeCharts` |

## Open choices and defaults taken

- Domain: basketball (box scores, play-by-play, video) — inferred from identifiers.
- Data: three synthetic, seeded games generated by code; synthetic canvas "broadcast" clips.
- Model: Claude via local CLI, `haiku` by default (env `MODEL` overrides) for latency.
- Layout: left = game + insight + pipeline trace; centre = news player and gameflow; right = editing tabs (Episodes / Descriptions / Charts).
- Processes 4–6 start from `news_1` per the design; edits stack on the current news and every version is kept in a history list for compare/revert.
