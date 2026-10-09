# NOTES — decisions the design did not determine

The design fixes which processes exist, which steps they have, which actors run them, and what the representations contain. It has no references and no images. Everything below is my own choice.

## Stack and libraries
- **Stack:** Node 20 with Express and TypeScript (run with `tsx`) for the backend, and Vite with React 18 and TypeScript for the frontend. There is no UI component library and no state library; the client uses React state only.
- **Model provider:** the Claude Code CLI. `claude -p <prompt> --output-format json --system-prompt … --json-schema … --tools ""` is spawned without `CLAUDECODE` in its environment. It reads `structured_output`, and falls back to JSON found in `result`. Everything sits behind `callModel()` in `server/model/provider.ts`.
- **Distinct model roles:** model_1 (NER) and model_2 (classifier) run on `haiku` with their own system prompts. model_3 (the LLM writer) runs on `sonnet`. Each role has its own prompt and JSON schema.
  - The design describes model_1 as a "pre-trained transformer NER" and model_2 as a "text classification model". I implemented both as prompted LLM calls, because the brief requires every model step to go through the CLI.
- **tool_2 (open IE and constituency parsing):** the `compromise` NLP library does POS tagging and clause splitting. On top of that, a rule takes the subject before the first verb, the verb as the relation (in infinitive form), and the rest of the clause as the object. Dropped subjects resolve to the previous clause's subject. This is a shallow parse, not a full constituency parse.
- **tool_3 (OCR):** `tesseract.js` uses the bundled `@tesseract.js-data/eng` model, so no network is needed. OCR is restricted to the scorebug rectangle with a character whitelist. A parser fixes common confusions (`Ql` → `Q1`, `O` → `0`). Results are cached per game.
- **Clip frames:** `@resvg/resvg-js` renders the PNG frames from SVG.
- **Charts and gameflow:** hand-written SVG; there is no charting library.
- **Persistence:** stories are kept in memory and mirrored to `data/stories/<id>.json`. Clip frames are cached in `data/clips/<gameId>/`. Earlier news versions are not kept: only a change log (`history`) is stored, because no step compares or reverts versions.

## Data
- **tool_1** has a real NBA.com liveData client (`boxscore_<id>.json` and `playbyplay_<id>.json` on cdn.nba.com, mapped to the app's types). The CDN returned HTTP 403 from this machine, so the app ships a deterministic **simulator** with three games between **fictional teams and players**: Harbor City Mariners, Redwood Valley Lumberjacks, and Iron Bay Foundry.
  - The simulator searches seeds until each game has a recognisable shape: a 15+ point comeback, a close game with many lead changes, and a blowout.
  - The UI labels this data as simulated.
- **Video clips:** NBA highlight video is not publicly fetchable. Each "clip" is therefore a rendered broadcast poster frame: a stylised court, a caption, and a scorebug showing tricodes, scores, period and clock.
  - The clip record deliberately carries no machine-readable time. tool_3 has to read the time with OCR, which keeps the design's OCR-then-align steps meaningful.
  - A highlight reel holds at most 48 plays: dunks, threes, blocks, steals, and-ones, and late field goals.
- **Data formats:** these are defined in `shared/types.ts`.
  - `box_scores` holds player and team rows with NBA-style column names.
  - `events` are play-by-play rows with period, clock, elapsed seconds, team, player, assist, type, points and running score.
  - `metadata` holds the teams, date, arena, final score and quarter scores.
- **Label sets for model_2:**
  - Topic: `player_performance`, `team_battle`, `momentum_shift`, `clutch_moment`, `game_recap`.
  - Task: `retrieve_value`, `compare`, `trend`, `find_extreme`, `distribution`.
  - The JSON schema enforces both sets, and code checks them again.
- **Entity validation:** spans must occur in the insight, and PLAYER and TEAM mentions must resolve to the game roster. Anything that does not resolve is kept as "other".

## Pipeline rules (tool_4 and tool_5)
- **Evidence (tool_4 extract):**
  - `selected_stats` holds the named players, or the top three scorers per team when no player is named. It always adds each team's top scorer and both team rows.
  - `selected_events` depends on the topic:
    - player topic: the named players' events, including assists
    - clutch topic: the last 5 minutes plus all scoring
    - other topics: scoring, turnovers, steals, blocks, timeouts and rebounds
- **Alignment (tool_4 match):** an OCR time within 2 s in the same period, with a penalty when the OCR'd score disagrees.
- **Templates (tool_4 select):** five topic templates, each an ordered list of slots. Each slot has a narrative role, a segmentation rule, and a focus.
  - Segmentation rules: `whole_game`, `opening`, `closing`, `quarter`, `run`, `player_stretch`, `peak`.
  - Focus options: the named entity, both teams, or the leader.
  - The task adjusts the template. `find_extreme` adds a "high point" slot, `compare` widens the focus to both teams, `distribution` adds a whole-game slot, and `trend` drops a leading summary slot.
- **Outline (tool_4 compose):**
  - Each slot becomes a non-overlapping time window. Runs are windows of up to 9 minutes with a net swing of at least 6. Player stretches are windows of up to 7 minutes in which the player scored the most.
  - Whole-game episodes come first; the others follow in game order.
  - Each outline carries key numbers: team points, start and end score, margin change, and the focus player's points.
- **Data facts (tool_5 extract):** derived from the episode *description* by keyword rules, so that process 5 changes them.
  - The measure is the first statistic word in the description.
  - The subjects are the named players, or the named teams when no player is named.
  - The fact type comes from words such as share → proportion, most → extreme, run/lead → trend, vs → difference, and otherwise value.
  - The scope is the game for whole-game episodes and the episode window otherwise.
  - The fact types follow a data-fact taxonomy: value, difference, trend, proportion, extreme, rank.
- **Chart tables (tool_5 execute):** the default chart type depends on the fact: trend → line, proportion → pie, a single value → big number, and everything else → bar. Stacked bars break the measure down by period, and line charts are cumulative over the episode's events.
- **News (tool_5 compose):** the headline is built from the metadata ("Winner N, Loser M"), not generated. The dek is the user's insight.

## Model prompts (summary)
- **model_1:** "named entity recognition model for basketball text". It gets the roster in the prompt and returns `{mentions:[{text,type,canonical}]}`. The types are PLAYER, TEAM, STAT, TIME, QUANTITY, OTHER.
- **model_2:** a classifier prompt listing the topic and task definitions. It gets the insight, entities and relations, and returns `{topic, task}`.
- **model_3 (descriptions):** a journalist system prompt that says to use only the facts given. Its input is the story angle (template name, topic, task), the selected stats, and per-episode role, span, focus, key numbers, aligned clip plays and condensed events. It returns a title of at most 8 words and a 1–2 sentence description that names the subject and the statistic.
  - The design's state at this step does not contain the insight itself, so the prompt does not include it. The angle comes from the template.
- **model_3 (texts):** per episode it gets the title, description, data-fact caption, chart table and condensed plays. It returns one paragraph of 70–120 words.
- **Validation:** episode IDs must all be present, and texts must not be empty or over 1500 characters. On failure the call is retried once, then falls back to the role name or the fact caption.

## Layout and interaction
- **Three columns:**
  - left: game picker (with quarter scores and an optional box score), insight form with example chips, live pipeline progress, a "How the insight was read" panel, and saved stories
  - centre: gameflow, storyline thumbnail strip, then the article
  - right: the episode editor
- **Process 2** runs as a background job that the client polls every 0.8 s. Each step appears with its actor tag (`model_1 extract`, …) and its timing.
- **Gameflow (process 3):** a step chart of the home−away margin, filled in team colours, with quarter lines and markers for scoring plays (with an option to show all plays). Hover selects the nearest event and shows a tooltip with the play, score, margin and the three previous plays.
  - Episode windows are drawn as numbered bands. Clicking a band selects that episode.
- **Storyline (process 4):** episode thumbnails show the number, span, a mini chart and the title.
  - Native HTML5 drag and drop reorders them, with drop zones between thumbnails.
  - × moves an episode to a "Removed" shelf; + adds it back at the end, or you can drag it from the shelf.
  - Every change is applied at once, and the server recomposes the news.
  - "Add" can only restore episodes that were generated earlier. Making new episodes would need steps that are not in the design.
- **Description revision (process 5):** an "Apply description" button, with a spinner, recomputes the fact, table and chart and regenerates that episode's text.
  - A "↻ Regenerate text" button reruns the same step with the unchanged description. This is how the `~` regeneration is handled.
- **Chart customisation (process 6):** controls for chart type (segmented buttons), fact type, measure, scope, and subject chips.
  - Each change applies at once with no model call. As the design says, the episode text is not regenerated.
  - "Show chart data" reveals the chart table.
- **Article styling:** serif type, with the selected episode highlighted in yellow. Clips appear as a thumbnail row with a ▶ overlay; clicking one opens a lightbox showing the frame and the aligned play.

## Did the design remind me of a published system?
Yes, partly. I did not recognise a specific paper about **basketball** news with insight-driven episodes, OCR-aligned clips and a gameflow, and I did not try to recall or look one up. Several parts strongly reminded me of **Calliope** (Shi et al., IEEE VIS 2020, "Calliope: Automatic Visual Data Story Generation from a Spreadsheet"), and of its predecessor **DataShot** (Wang et al., 2019). Both generate data stories from "data facts" and offer a storyline editor in which facts can be reordered and their chart and fact settings edited.

These choices came from that knowledge, not from the design:
- **The data-fact taxonomy:** value, difference, proportion, trend, extreme, rank. Calliope and DataShot use a similar taxonomy that also includes categorization, distribution, association and outlier. The design only says "statistical facts".
- **Fact structure:** each fact has a type, a measure, subjects (Calliope's "focus"/"subspace") and a scope, plus a rule-based caption.
- **The editor layout:** a horizontal strip of thumbnail cards with mini charts for the storyline, and a side panel for editing one fact's chart type and fact settings. The design only says "episode thumbnails" and "controls".
- **Picking a default chart type from the fact type** (trend → line, proportion → pie, and so on).

These choices came from general domain knowledge, not from a specific paper:
- **The gameflow** as a score-margin step chart coloured by team. This is common on sports sites.
- **The NBA.com liveData CDN endpoints and their JSON field names** in `tool1_nbaClient.ts`.
- **The broadcast-scorebug layout** used to make clip times OCR-readable.
