# System X — voice scene builder

![Screenshot of the rebuilt app](screenshot.webp)

A web app implementing `design.json`: build a 2D vector scene by speaking. Draw a region and say what
goes there, have a whole scene composed, or sketch a labelled layout and render it in a style.

## Run

Requirements: Node 20+, the Claude Code CLI (`claude`) logged in, macOS for server-side speech
synthesis (other platforms fall back to browser speech), and Chrome/Edge/Safari for speech recognition
(any browser can use the typed fallback).

```bash
npm install
npm run dev        # API on :8787, UI on http://localhost:5173
npm test           # unit tests (validation + tools)
npm run build      # typecheck + production bundle; then `npm start` serves dist on :8787
```

Environment: `MODEL_2` (default `haiku`), `MODEL_3` (default `sonnet`), `CLAUDE_BIN`, `PORT`.

## Design → code

The provider seam is `server/model.ts: callModel(role, prompt, schema)`; it spawns
`claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment.
All generative output is validated in `shared/sanitize.ts` before it reaches state.

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Add object | human specify (r2 audio + r3 region) | `src/components/RectCanvas.tsx` (Draw region), `src/components/VoiceInput.tsx` |
| | model_1 translate (r2 → r4) | `src/speech.ts startCapture` (browser speech recognition) |
| | model_2 extract (r4 → r5) | `POST /api/extract` kind `object` · `server/prompts.ts extractPrompt` |
| | model_3 generate~ (r5 → r6*) | `POST /api/generate/object` · `generateObjectPrompt` |
| | tool translate (r6* → r7*) | `shared/sanitize.ts objectRecord` + `src/tools.ts recordsToVisuals` + `src/components/ShapeSvg.tsx` |
| | human select (r8) | candidate gallery in `ObjectPanel` (`src/components/Panels.tsx`) |
| | tool compose (→ r1) | `src/tools.ts composeIntoScene` |
| 2 Library | human select (r10) / human compose | `Library` in `Panels.tsx`; drop handler in `src/App.tsx` → `placeVisualAt` |
| 3 Generate scene | specify / model_1 / model_2 (kind `scene`) | `ScenePanel` |
| | model_3 generate~ (r14 → r15*) | `POST /api/generate/scene` · `generateScenePrompt` |
| | tool translate (→ r16) | `src/tools.ts recordsToScene` |
| | human modify (r16_2) | `RectCanvas` move / resize / delete |
| 4 Layout | specify / model_1 / model_2 (kind `layout`) | `LayoutPanel` step 1 |
| | model_3 generate~ (r19 → r20*) | `POST /api/generate/layout` · `generateLayoutPrompt` |
| | tool translate (→ r21* + r22*) | `src/tools.ts recordsToLayout` |
| 5 Add region | specify (r23 + r24) / model_1 / model_2 (kind `region`) | `LayoutPanel` step 2 |
| | tool translate (→ r27 + r28) | `src/tools.ts requestToRegion` |
| | tool compose (→ r29* + r30*) | `src/tools.ts addRegion` |
| | human modify (r29_2) | layout `RectCanvas` + label/description editor |
| 6 Render layout | human specify (r31 style) | style chips in `LayoutPanel` step 3 |
| | tool compose (→ r32*) | `src/tools.ts composeRegionInstructions` |
| | model_3 generate~ (→ r15_2*) | `POST /api/generate/regions` · `generateRegionsPrompt` |
| | tool translate (→ r33) | `recordsToScene` |
| | human modify (r33_2) | scene `RectCanvas` |
| | tool translate (→ r29_2 + r30, loop) | `src/tools.ts sceneToLayout` ("Update layout from scene") |
| 7 Read-back | tool translate (r5 → r34) | `src/tools.ts describeObjectRequest` |
| | model_4 translate (r34 → r35) | `POST /api/tts` · `server/tts.ts` (macOS `say`) |
| 8 Arrange | human select (r37 op) | `ArrangePanel` op chips |
| | human select (r38 objects) | shift-click / marquee in `RectCanvas` |
| | human compose (→ r36_2) | `src/tools.ts arrange` |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
