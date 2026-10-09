# System X — practice singing from a music video

![Screenshot of the rebuilt app](screenshot.webp)

Implementation of the Human-AI grammar design in `design.json`. Upload a music video; the app extracts the
audio, separates vocals from accompaniment, cuts the vocals into phrases, extracts the sung melody as notes and
composes a practice view (video + selectable audio track + phrase timeline + piano roll). You can then edit
phrases, find passages with the same melodic shape, and practise a phrase by singing it and getting per-note
pitch feedback with an adjustable tolerance.

## Run

```bash
npm install
npm start            # http://localhost:5173
npm test             # unit tests for the analysis tools
node scripts/make-fixture.js fixture.mp4   # synthetic test video (melody + accompaniment)
```

Requirements: Node 20+, the `claude` CLI on PATH (logged in). `ffmpeg` comes from `ffmpeg-static`.
Environment: `MODEL_PROVIDER=claude|local` (default `claude`), `CLAUDE_MODEL`, `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`, `PORT`.
Singing needs a microphone (use headphones). Project data lives in `data/<id>/`.

## Design → code

All model steps go through one function, `runModel()` in `server/provider.js`, which runs
`claude -p … --output-format json --json-schema …` with `CLAUDECODE` removed from the environment.

| Process | Step | Code |
|---|---|---|
| 1 | `(r1)` upload video | `public/js/app.js` upload handler → `POST /api/projects` (`server/index.js`) |
| 1 | `[tool_1 extract]` r1 → r2 audio | `extractAudio` in `server/tools1.js` |
| 1 | `[model_1 decompose]` r2 → r3 vocals + r4 accompaniment | `decompose` in `server/model.js` (Claude plans the separation from `audioFeatures`, `applySeparation` runs it) |
| 1 | `[tool_1 extract]` → r5* phrase segments | `extractSegments` in `server/tools1.js` |
| 1 | `[model_2 extract]` → r6* pitch contours | `extractPitch` in `server/model.js` (YIN candidates + Claude corrections) |
| 1 | `[tool_1 translate]` r6* → r7* notes | `contourToNotes` in `shared/analysis.js` |
| 1 | `[tool_2 compose]` → r8 practice view | `composePracticeView` in `public/js/app.js` |
| 2 | `[human modify]` r8, r5 → r8_2, r5_2 | timeline editing in `public/js/segments.js`, `PUT /api/projects/:id/segments` |
| 3 | `[human select]` → r9 region | brush on the piano roll, `public/js/app.js` |
| 3 | `[tool_1 match]` → r10* similar passages | `matchPassages` in `shared/analysis.js`, called by `runMatch` in `public/js/matches.js` |
| 3 | `[tool_2 translate]` → r11 match map | `renderMatchMap` / `drawMap` in `public/js/matches.js` |
| 4 | `[human select]` → r12 phrase | phrase menu / "Use selected" in `public/js/practice.js` (`choose`) |
| 4 | `[tool_1 select]` → r13* reference notes | `selectNotes` in `shared/analysis.js` |
| 4 | `[tool_2 execute]` → r14 phrase clip | `Player.playClip` in `public/js/media.js` |
| 4 | `[human generate]` → r15 sung take | `recordWhile` in `public/js/media.js`, triggered by **Sing** |
| 4 | `[tool_2 execute]` → r16 processed take | `processTake` in `public/js/media.js` |
| 4 | `[model_2 extract]` → r17 take contour | `POST /api/projects/:id/takes` → `extractPitch` |
| 4 | `[tool_1 translate]` → r18 take MIDI | `hzToMidiFrames` in `shared/analysis.js` |
| 4 | `[tool_1 evaluate]` → r19 score/tolerance + r20* off-pitch regions | `evaluateTake` in `shared/analysis.js` |
| 4 | `[tool_2 compose]` → r21 feedback view | `composeFeedback` in `public/js/practice.js` |
| 4 | `[tool_1 assign]` → r22* note labels | `assignLabels` in `shared/analysis.js` |
| 4 | `[tool_2 translate]` → r23 feedback chart | `renderFeedback` / `drawChart` in `public/js/practice.js` |
| 5 | `[human modify]` r19 → r19_2 | tolerance slider, `onTolerance` in `public/js/practice.js` |
| 5 | `[tool_1 assign]` → r22_2, `[tool_2 translate]` → r23_2 | `assignLabels`, `renderFeedback` |

Actors: **tool_1** = deterministic analysis (`server/tools1.js`, `shared/analysis.js`); **tool_2** = browser
media/render engine (`public/js/media.js`, `roll.js`, compose/render functions); **model_1** = separation planner;
**model_2** = pitch extractor (used in both P1 and P4).
