# System X — sing-along tutor

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar). Load a music video; the app separates the voice from the
instruments, cuts the singing into phrases, transcribes the melody into notes, and composes an interactive
tutorial. You can edit the phrases, find phrases with the same melody, and practise a phrase by singing
into the microphone and getting pitch feedback, a score, and a learning stage per phrase.

## Run

```bash
npm --prefix web install
npm run build        # type-checks and builds web/dist
npm start            # http://localhost:8787
npm test             # unit tests (vitest)
```

Development with hot reload: `npm start` in one terminal, `npm --prefix web run dev` in another (Vite proxies `/api`).

Requirements: Node 20+, a Chromium/Firefox/Safari browser, the `claude` CLI on `PATH` (for the Claude pitch
model; switch to “Local tracker” in the header to work offline). Headphones are recommended when singing.
Environment: `PORT`, `CLAUDE_MODEL` (passed as `--model`), `MODEL_TIMEOUT_MS`, `MODEL_PARALLEL`.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| P1 | `video_1` upload | `App.tsx` landing (`runPipeline`) |
| P1 | `[tool_1 extract]` audio | `extractAudio()` — `web/src/pipeline/extract.ts` |
| P1 | `[model_1 decompose]` voice / instruments | `callModel('decompose')` — `web/src/model/provider.ts` → `separateCentre()` `web/src/dsp/separate.ts` |
| P1 | `[tool_1 extract]` regions | `extractRegions()` — `pipeline/extract.ts` |
| P1 | `[model_2 extract]` pitch estimates | `extractPitchEstimates()` → `callModel('extractPitch')` → `POST /api/model` → `server/model.mjs` (`claude -p`) |
| P1 | `[tool_1 translate]` reference notes | `pitchToNotes()` — `pipeline/notes.ts` |
| P1 | `[tool_2 compose]` tutorial | `composeTutorial()` — `pipeline/compose.ts`; rendered by `App.tsx`, `Timeline.tsx` |
| P2 | `[human modify]` tutorial/regions | `RegionEditor.tsx`, edge dragging in `Timeline.tsx`; `modifyTutorial()` bumps `tutorial.version` |
| P3 | `[human select]` query region | “Find similar” in `App.tsx` |
| P3 | `[tool_1 match]` | `matchRegions()` — `pipeline/match.ts` |
| P3 | `[tool_2 translate]` matched view | `MatchView.tsx` + highlighted blocks in `Timeline.tsx` |
| P4 | `[human select]` region | click a block in `Timeline.tsx` |
| P4 | `[tool_1 select]` target notes | `selectTargetNotes()` — `pipeline/evaluate.ts` |
| P4 | `[tool_2 execute]` reference playback | `Player.play()` — `audio/player.ts` (“Listen”) |
| P4 | `[human generate]` performance | “Sing” in `PracticePanel.tsx` |
| P4 | `[tool_2 execute]` recording | `Recorder` — `audio/recorder.ts` |
| P4 | `[model_2 extract]` detected pitches | `extractPitchSpan()` → `callModel('extractPitch')` |
| P4 | `[tool_1 translate]` performed notes | `pitchToNotes(..., {quantize:false})` |
| P4 | `[tool_1 evaluate]` score + error intervals | `evaluatePerformance()` — `pipeline/evaluate.ts` |
| P4 | `[tool_2 compose]` feedback | `FeedbackView.tsx` |
| P4 | `[tool_1 assign]` region stages | `assignStages()` — `pipeline/stages.ts` |
| P4 | `[tool_2 translate]` progress view | `ProgressView.tsx` (+ stage colours on the timeline) |
| P5 | `[human modify]` score | self-assessment slider in `FeedbackView.tsx` → `Attempt.selfScore` |
| P5 | `[tool_1 assign]`, `[tool_2 translate]` | same `assignStages()` / `ProgressView` re-derived from `score_2` |

The single model entry points are `callModel()` (client, `web/src/model/provider.ts`) and `callModel()` /
`complete()` (server, `server/model.mjs`); replace `complete()` to swap the LLM provider.
