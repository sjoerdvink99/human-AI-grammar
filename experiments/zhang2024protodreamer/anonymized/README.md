# System X — Scene Composer

![Screenshot of the rebuilt app](screenshot.webp)

A layout-to-image scene composer built from `design.json` (Human-AI grammar design "System X").
Compose a scene from object boxes, describe it by voice, pick a style, generate an illustration and
variants, then edit the chosen image by region, by dragging points, or by changing the layout.

All model steps use the locally installed Claude Code CLI (`claude -p --output-format json`,
started without `CLAUDECODE` in the environment) through one function, `callModel()` in
`server/model.ts`. Images produced by models are SVG.

## Run

```bash
npm install
npm run dev          # API on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
```

Optional: `CLAUDE_MODEL=sonnet npm run dev` to pick a model. Voice transcription uses the browser's
Web Speech API (Chrome/Edge/Safari); other browsers get a text field fallback.

Checks: `npm run typecheck`, `npm test`, `npm run build`.

## Design → code map

| Process | Transformation | Code |
|---|---|---|
| 1 | `(r1_1)*` → human compose → `r2_1` | `web/src/LayoutCanvas.tsx` (palette `r1*` in `web/src/palette.ts`) |
| 1 | tool_1 translate → `r3_1` | `shared/renderLayout.ts` `renderLayout()` (`App.tsx` `layoutImage`) |
| 1 | human specify → `r4_1` (audio) | `web/src/VoiceInput.tsx` (MediaRecorder) |
| 1 | tool_2 translate → `r5_1` | `web/src/VoiceInput.tsx` (Web Speech API recognition) |
| 1 | human select → `r6_1` (style) | style buttons in `App.tsx`, `STYLES` in `shared/types.ts` |
| 1 | tool_3 extract → `r7_1`, `r8_1*`, `r9_1*` | `shared/promptTools.ts` `extractPrompts()` |
| 1 | tool_3 compose → `r10_1`, `r11_1` | `shared/promptTools.ts` `composePrompt()` |
| 1 | model_1 generate~ → `r12_1` | `server/operations.ts` `generateImage()` — `POST /api/generate` |
| 1 | model_2 modify~ → `r13_1*` | `server/operations.ts` `makeVariants()` — `POST /api/variants` |
| 1 | human select → `r14_1` | variant gallery in `App.tsx` (`choose()`) |
| 2 | human select → `r15_1` | `web/src/ImageViews.tsx` `RegionSelector` |
| 2 | human specify → `r16_1` | instruction input, "Region edit" tab in `App.tsx` |
| 2 | model_2 modify~ → `r17_1` | `server/operations.ts` `regionEdit()` — `POST /api/region-edit` |
| 3 | human select → `r18_1*` | `ImageViews.tsx` `DragPointEditor` (step "handles") |
| 3 | human specify → `r19_1*` | `DragPointEditor` (step "targets") |
| 3 | model_3 modify~ → `r20_1` | `server/operations.ts` `dragEdit()` — `POST /api/drag-edit` |
| 4 | human modify `r2_1` → `r2_2` | `LayoutCanvas` in the "Layout edit" tab (`layoutAtChoice` keeps `r2_1`) |
| 4 | tool_1 translate → `r3_2` | `renderLayout()` |

Generated SVG is validated and sanitised in `server/svg.ts` before it reaches the browser.
See `PLAN.md` for the representation table and `NOTES.md` for decisions the design left open.
