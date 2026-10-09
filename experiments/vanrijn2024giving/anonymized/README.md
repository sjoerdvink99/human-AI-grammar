# System X — cross-modal collection studio

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar, 9 processes). A collection of items (image + caption +
metadata record) is measured, sonified by a model, curated, labelled, rated on chosen descriptors, and
searched by example or by a target perceptual profile.

## Run

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
```

Requires the Claude Code CLI (`claude`) on `PATH` for the model step (override with `CLAUDE_BIN`).
Data lives in `data/` (delete it to reset to the 8 seed items). `npm test` runs unit tests;
`npm run smoke -- http://localhost:3001` drives the UI through every tab with headless Chromium
(set `SONIFY=1` to include a real model call).

## Design → code

One tab per process; every step is shown as a box tagged with its actor/operation and identifiers.

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `[tool_1 translate]` r1+r2+r3 → r4 | `src/tools/tool1_translate.ts` `extractImageFeatures()` |
| 1 | `[model translate]` → r5 | `server/processes/p1_sonify.ts` `translateToMusic()` → `server/model.ts` `callModel()`; `server/audio/synth.ts` `renderScore()`; route `POST /api/sonify` |
| 1 | `[tool_1 modify]` r5 → r6 | `server/tools/tool1_modify.ts` `processAudio()`; `POST /api/process-audio` |
| 1 | `[human select]` r6 → r7 | keep/discard buttons, `src/views/P1Sonify.tsx` |
| 1 | `[tool_2 compose]` r7 → r1+r2+r3 | `server/tools/tool2.ts` `composeSelections()`; `POST /api/compose` |
| 2, 3 | `[human assign]` → r8_1 / r10_1 | `src/views/LabelView.tsx` assign stage; `PUT /api/labels/:modality` |
| 2, 3 | `[human evaluate]` → r9 / r11 | review table; `PUT /api/reviews/:modality` |
| 2, 3 | `[human assign]` → r8_2 / r10_2 | reassign stage (draft from `applyReviews()`) |
| 2, 3 | `[tool_2 modify]` → r8_1 / r10_1 | `consolidateLabels()`; `POST /api/labels/:modality/consolidate` |
| 4 | `[human select]` r8+r10+r12 → r13 | `src/views/P4Descriptors.tsx`; `PUT /api/descriptors` |
| 5, 6 | `[human evaluate]` → r14 / r16 | `src/views/RatingView.tsx`; `POST /api/ratings/:modality` |
| 5, 6 | `[tool_2 compose]` → r15 / r17 | `aggregateRatings()` (same route) |
| 7 | `[tool_3 extract]` r15 → r18 | `server/tools/tool3.ts` `extractProfile()`; `POST /api/profile`; `src/views/P7Profile.tsx` |
| 8 | `[human select]` → r19 | gallery, `src/views/P8Similar.tsx` |
| 8 | `[tool_3 match]` → r20 + r21 | `matchByRecord()`; `POST /api/match/record` |
| 9 | `[human specify]` → r22 | sliders, `src/views/P9Profile.tsx` |
| 9 | `[tool_3 match]` → r23 + r24 | `matchByProfile()`; `POST /api/match/profile` |

Types for every representation are in `shared/types.ts`, named after the design identifiers.
See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
