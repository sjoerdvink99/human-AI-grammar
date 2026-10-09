# NOTES — decisions the design did not determine

The design gave six process expressions and nothing else: no goal, no description, no process descriptions, no representation descriptions, no references and no images. So everything below is my choice. The identifiers (box scores, play-by-play events, video clips, insight, news) suggested a basketball data-video story generator.

## Domain and data
- **Sport:** basketball, inferred from `box_scores` and `events`.
- **game_id / tool_1 execute:** no data feed was available, so `tool_1` deterministically simulates three fictional games (made-up teams and players) from fixed seeds. Each game has one "hot" player in one quarter, so insights have something to find.
- **box_scores:** per-player rows with MIN, PTS, REB, AST, STL, BLK, FGM/FGA, 3PM/3PA, FTM/FTA, TOV, PF, derived from the events. MIN is approximate.
- **events:** play-by-play rows: id, period, clock, gameSec, team, player, type (12 types), points, running score, description, videoSec, and a court x/y.
- **metadata:** teams (name, abbreviation, colour, roster), date, venue, final and per-quarter scores, video duration.
- **video_clips:** there is no real footage. The "broadcast" is a canvas animation of the play-by-play (court, player dots, ball flight, scoreboard, lower-third caption) at 4 video-seconds per event. There is one clip per quarter.

## Representation formats (all in `shared/types.ts`)
- **entities:** `{players, teams, periods, stats}`. The output is validated: names are fuzzy-mapped to the roster, unknown names are dropped, and stats must come from a fixed set of 9 codes. If no player or team from the game is found, the model is retried once and the step then fails with a message.
- **propositions:** `(subject, subjectType, measure, periods, text)`. `tool_2` splits the insight into clauses and pairs each subject with each measure.
- **topic:** one of player_performance, team_performance, momentum, matchup, clutch. **task:** one of trend, comparison, distribution, extreme, value. Both are enforced in code, not only in the prompt.
- **selected_stats:** the box-score rows for the entities, plus the top 3 players in the insight's main measure as context (so comparisons and the chart editor have alternatives), plus a team-total row for each team entity.
- **selected_events:** events for the entities' players or teams, in the entities' quarters, of event types that match the measures. Momentum and clutch topics also add all scoring events.
- **clip_times / aligned_clips:** events closer than 10 s of video are merged into one window (2 s lead-in, 3 s tail, at most 30 s), cut from the matching quarter clip.
- **story_template:** a fixed library with one ordered slot list per task. Each slot has a role, a goal, a time window (early/middle/late/peak/all) and an intended chart. The topic changes the name, and `clutch` moves the windows later. "peak" is the busiest window of a quarter-span for the measure.
- **episode_outlines / event_sequences:** one per slot. Each gets the events inside its window and the aligned clip with the most of those events.
- **data_facts:** `{kind: value|comparison|trend|proportion, subjects, measure, scope: episode|game, gameSecRange}`. `tool_5 extract` derives them from the description text with deterministic rules: the subjects named, the measure words (specific measures beat "points", and a measure that has data wins), and cue words (two subjects or "than/vs" → comparison, "over the stretch/pulled away" → trend, "share/%" → proportion, "game/total" → game scope). This is what lets an edited description change the chart in process 5.
- **chart_tables / charts:** table rows plus a `ChartSpec` (number, bar, line or pie), drawn as hand-written SVG. Trend gives a cumulative line over game time, comparison gives bars, value gives a big number, and proportion gives a pie.
- **news (multimodal):** the ordered episodes. Each episode record holds its title, description, narration, clip, chart, fact, table, chart settings, event sequence and warnings. I added the event sequence to the episode record so process 6 (whose state has no `event_sequences`) can recompute episode-scoped charts from `news_1`.
- **gameflow:** the score margin (home − away) after every scoring event, as a line with clickable dots.
- **event_detail:** the event, the score margin, the player's running totals up to that event, a 6-second clip, and which news episodes contain it.
- **chart_settings:** `{kind override, colour, value labels, highlighted subject}`.

## Model steps and prompts (`server/models/`)
- **Provider:** one function, `server/model.ts#callModel`. It spawns `claude -p --output-format json --tools "" --model $MODEL --system-prompt …` with `CLAUDECODE` removed and the prompt on stdin. The default model is `haiku` for latency. A whole run of process 2 takes about 20–30 s.
- **JSON outputs:** extracted from the reply, validated, and retried once with the validation error added to the prompt.
- **model_1 (entities):** the system prompt defines the JSON schema and the stat codes. The user prompt holds the teams, rosters, a compact box score and the insight.
- **model_2 (labels):** the system prompt defines each topic and task. The user prompt holds the score, the entities and the propositions.
- **model_3 (writer), one role with two prompts:** (1) titles of up to 8 words and descriptions of up to 45 words, built from the outlines, the event lists and the selected stats; (2) narration of up to 50 words per episode, which must cite a number from the chart, built from the titles, descriptions, facts and chart data. Process 5 uses prompt (2) only for edited episodes.
- **Handling `~`:** steps are streamed as NDJSON with live progress in the pipeline panel. A deterministic grounding check flags narration numbers that are not in the chart or the events, and the warning is shown under the player. Regenerating means running the insight again. Generated output is not gated before display; review happens through processes 4–6.

## Processes 3–6 and versions
- Process 3 is available once a news exists, as the design requires (`news_1 + events_1`). Clicking an event in the detail can jump the player to the episode that contains it.
- Process 4: drag-and-drop list with ↑/↓ buttons as a fallback, and an explicit "Apply new order".
- Process 5: editable textareas. Only changed episodes get new facts, charts and narration; the others are carried over unchanged.
- Process 6: a form with fact kind, measure, scope, subjects (limited to `selected_stats`) and chart settings, next to the current chart. Narration is **not** regenerated, because the design has no model step in process 6. Instead, a warning says the narration was written for the previous fact.
- **Versions:** the design starts processes 4–6 from `news_1`. I let edits build on the version currently being viewed, keep every version (`news_1`, `reordered_news_1`, `episode_revised_news_1`, `chart_customized_news_1`, `_2`…) in a Versions tab, and allow going back to any of them. To start a process from `news_1` exactly, select `news_1` first.
- **Server state:** `selected_stats` and `event_sequences` are kept in memory on the server per story (`storyId`), because processes 5 and 6 need them. Nothing is persisted, so a server restart means generating the news again.

## UI, stack and styling
- **Stack:** Vite + React 19 + TypeScript, an Express API run with `tsx`, and vitest. There is no chart or UI library.
- **Layout:** three columns. Left: game picker with scoreline and a box score you can expand, the insight form with suggested insights generated from the box score, and the pipeline trace. Centre: headline, the news player (canvas video, chart overlay at top right, episode badge, narration under the video, a timeline split into episodes, play/pause), and the game-flow card with the event detail. Right: tabs for Order, Descriptions, Charts and Versions.
- **Styling:** light slate UI with a dark player. Team colours are used in the video and the game flow. Each episode plays for its clip length, with a minimum of 8 s, then holds the last frame and moves on to the next episode.
- **API port:** 3017, because 3001 was taken by an unrelated process on this machine.

## Did the design remind me of a published system?
Yes, partly. It reminded me most of the line of work on **augmenting sports videos with data visualizations**. That includes **Sporthesia** (Chen et al., IEEE VIS 2022), which takes commentary text, detects entities, finds the matching data and embeds visualizations in racket-sport video. It also includes related "insight/text → data video" systems from the same groups (for example VisCommentator). The data-fact vocabulary also reminded me of **Calliope / DataShot** (auto-generated fact sheets and data stories). I could not identify one specific published system that matches this exact pipeline (box scores + play-by-play + clips → story template → episodes → reorderable news), so I did not build to any single paper.

These choices came from that background knowledge rather than from the design:
- Showing charts as **overlays on the video clip**, and drawing the clip as a broadcast-style frame with a scoreboard.
- The **data-fact kinds** (value / comparison / trend / proportion) and the mapping from fact kind to chart type, taken from the Calliope/DataShot fact taxonomy.
- Reading `topic` and `task` as a story topic plus a visual-analysis task (trend/comparison/distribution/extreme/value), and using them to key a **story-template library** with narrative slots (setup → build-up → peak → outcome).
- The **game-flow (score-margin) chart** as the visual for process 3, a common sports-analytics view.

Everything else, including the synthetic data and video, the grounding check, the version history, and the rule-based fact extraction from descriptions, was my own engineering choice to fill the gaps in the design.
