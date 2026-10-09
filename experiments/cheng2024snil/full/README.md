# System X — episode-based basketball news

![Screenshot of the rebuilt app](screenshot.webp)

This app is built from `design.json`. You pick a game and type an insight. The app then writes a news story made of episodes. Each episode has a title, generated text, a chart computed from rules, and highlight clips. In the editor you can inspect the game as a gameflow, reorder or remove episodes, rewrite episode descriptions, and change charts.

## Run

```bash
npm install
npm start            # builds the client and serves everything on http://localhost:3017
# or, for development with hot reload:
npm run dev          # API on :3017, Vite on http://localhost:5173
```

Requirements:
- Node 20 or later.
- The `claude` CLI installed and logged in. All model steps call `claude -p --output-format json` with `CLAUDECODE` removed from the environment.
- Optional environment variables: `SMALL_MODEL` (default `haiku`), `LARGE_MODEL` (default `sonnet`), `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`, `PORT`.

Checks:

```bash
npm run typecheck
npm test                         # unit tests for the deterministic tool steps
node scripts/walkthrough.cjs     # headless-browser walk through processes 1–6 (server must be running)
```

**Data:** the NBA.com liveData CDN returns HTTP 403 to this machine, so the app ships three **simulated games with fictional teams and players**. If you enter a real 10-digit NBA game ID, the client still tries NBA.com first. Highlight clips are rendered broadcast frames with an on-screen scorebug. They are not real video.

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 Collect game data | `[human select]` of game_id (UI) | `client/src/components/GamePicker.tsx` |
| | `[tool_1 execute]` | `collectGame()` in `server/tools/tool1_nbaClient.ts` (simulator: `server/data/simulate.ts`, clip frames: `server/tools/clipRenderer.ts`) |
| 2 Generate sports news | `[human specify]` insight | `client/src/components/InsightForm.tsx` |
| | `[model_1 extract]` | `extractEntities()` in `server/model/model1_ner.ts` |
| | `[tool_2 decompose]` | `decomposeInsight()` in `server/tools/tool2_openie.ts` |
| | `[model_2 assign]` | `classifyInsight()` in `server/model/model2_classify.ts` |
| | `[tool_4 extract]` | `retrieveEvidence()` in `server/tools/tool4_story.ts` |
| | `[tool_3 extract]` | `readClipTimes()` in `server/tools/tool3_ocr.ts` (tesseract.js) |
| | `[tool_4 match]` | `alignClips()` in `server/tools/tool4_story.ts` |
| | `[tool_4 select]` | `selectTemplate()` in `server/tools/templates.ts` |
| | `[tool_4 compose]` | `composeOutline()` in `server/tools/tool4_story.ts` |
| | `[model_3 generate]~` descriptions + titles | `generateEpisodeDescriptions()` in `server/model/model3_writer.ts` |
| | `[tool_5 extract]` | `deriveDataFact()` in `server/tools/tool5_facts.ts` |
| | `[tool_5 execute]` | `buildChartTable()` in `server/tools/tool5_facts.ts` |
| | `[tool_5 translate]` | `renderChart()` in `server/tools/tool5_charts.ts` |
| | `[model_3 generate]~` episode texts | `generateEpisodeTexts()` in `server/model/model3_writer.ts` |
| | `[tool_5 compose]` | `composeNews()` in `server/tools/tool5_compose.ts`; orchestration in `generateNews()` in `server/pipeline/processes.ts` |
| 3 Inspect game evidence | `[tool_5 translate]` gameflow | `buildGameflow()` in `shared/gameflow.ts`, drawn by `client/src/components/Gameflow.tsx` |
| | `[human select]` hover | `Gameflow.tsx` (`event_selection` state) |
| | `[tool_5 extract]` | `eventDetail()` in `shared/gameflow.ts` |
| 4 Edit storyline | `[human modify]` thumbnails | `client/src/components/StorylineEditor.tsx` |
| | `[tool_5 compose]` | `editStoryline()` in `server/pipeline/processes.ts` → `composeNews()` |
| 5 Revise an episode description | `[human modify]` | description field in `client/src/components/EpisodeEditor.tsx` |
| | `[tool_5 extract/execute/translate]`, `[model_3 generate]~`, `[tool_5 compose]` | `reviseDescription()` in `server/pipeline/processes.ts` |
| 6 Customize charts | `[human modify]` | chart controls in `EpisodeEditor.tsx` |
| | `[tool_5 execute/translate/compose]` | `customizeChart()` in `server/pipeline/processes.ts` |

All model calls go through `callModel()` in `server/model/provider.ts`. To swap the model provider, edit that one function.
