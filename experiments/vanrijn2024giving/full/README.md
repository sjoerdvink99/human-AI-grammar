# Robot Voice Lab

![Screenshot of the rebuilt app](screenshot.webp)

This app implements the design in `design.json`. Crowd participants match synthetic voices to robot pictures and label and rate robots and voices. Researchers choose the rating attributes and derive a perceptual factor space. Designers then find voice configurations either from a similar robot or from perceptual attributes.

## Run

```bash
npm install
npm run dev          # API on :3001, UI on http://localhost:5173
# or
npm start            # build + serve everything on http://localhost:3001
```

Requirements: Node 20+ and a logged-in `claude` CLI on the PATH. Each model step runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Optional environment variables: `CLAUDE_MODEL` (default `sonnet`), `CLAUDE_BIN`, `MODEL_CONCURRENCY` (default 3), `DATA_DIR` (default `./data`), `PORT`.

The app has three modes, chosen in the top bar:

- **Participant**: the crowd studies for processes 1, 2, 3, 5 and 6. **New participant** simulates another crowd worker.
- **Researcher**: progress for processes 1–3, attribute selection (4), rating tables (5–6), factor analysis (7) and settings.
- **Designer**: the prediction tool for processes 8 and 9.

To try the whole pipeline alone, lower the thresholds in Researcher → Settings, for example 1 participant per iteration and 2 iterations.

```bash
npm run typecheck
npm test             # unit tests (factor analysis, varimax, tagging, compose, audio)
npm run e2e          # drives all 9 processes against a fresh server with real model calls (~5 min)
```

## Design → code

| Process | Step | Code |
|---|---|---|
| 1 Match voices to robots | `[tool_1 translate]` voice_configs → speaker_embeddings | `server/embedding.ts` `configToEmbedding` |
| | `[model translate]~` → speech | `server/tts.ts` `synthesizeSpeech` / `modelTranslate` → `server/model.ts` `callModel`, rendered by `server/synth.ts` |
| | `[tool_1 modify]` → voices | `server/audiofx.ts` `applySpeedAndEffect`, orchestrated in `server/voicePipeline.ts` `renderVoices` |
| | `[human select]` → slider_choices | `web/src/views/MatchTask.tsx` |
| | `[tool_2 compose]` → next voice_configs (loop) | `server/matching.ts` `composeIteration` (median, or majority vote for the effect) |
| 2 / 3 Label robot images / voices | `[human assign]`, `[human evaluate]`, `[human assign]` | `web/src/views/TagTask.tsx` |
| | `[tool_2 modify]` (loop) | `server/tagging.ts` `applyTagSubmission` |
| 4 Select perceptual attributes | `[human select]` | `web/src/views/AttributeSelect.tsx`, `PUT /api/attributes` |
| 5 / 6 Rate appearances / voices | `[human evaluate]` | `web/src/views/RateTask.tsx`, `server/rating.ts` `submitRatings` |
| | `[tool_2 compose]` | `server/rating.ts` `aggregateRatings` |
| 7 Derive perceptual factors | `[tool_3 extract]` | `server/analysis.ts` `factorAnalysis` (principal axis + `varimax`) |
| 8 Find voices using a similar robot | `[human select]` | `web/src/views/Designer.tsx` `ByRobot` |
| | `[tool_3 match]` | `server/analysis.ts` `matchByRobot` |
| 9 Find voices using perceptual attributes | `[human specify]` | `web/src/views/Designer.tsx` `ByProfile` |
| | `[tool_3 match]` | `server/analysis.ts` `matchByProfile` |

Representation types live in `shared/types.ts` and are named after the design identifiers. State is persisted in `data/db.json` (see `server/store.ts`).
