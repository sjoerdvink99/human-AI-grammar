# System X: voice-driven room layout designer

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (a Human-AI grammar design with 8 processes). You speak a request about a room. A
multimodal model proposes alternative layouts, checks a render of each one, and finds furniture for them in a
model-labelled asset library. You can preview, refine, or apply a proposal, drag furniture around directly, or
add items from a catalog.

## Run

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:3001
```

Requirements: Node 20+ and a logged-in `claude` CLI on the PATH. Use Chrome, Edge, or Safari for speech input. Other
browsers show a text field instead.

Environment variables: `MODEL_1` (default `sonnet`), `MODEL_3` (default `haiku`), `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`,
`LABEL_CONCURRENCY`, `PORT`.

When the server starts, it labels the 35 library assets (process 1) unless `data/labels.json` already exists. This
takes a few minutes the first time.

`npm test` runs the unit tests, `npm run typecheck` runs the type checker, and `npm run build` builds the production bundle.

## Design → code

All model calls go through `callModel()` in `server/model.ts`, the single provider boundary. It runs `claude -p --output-format json`
with `CLAUDECODE` removed from the environment. Speech-to-text (model_2) is the exception: it runs in the browser (see NOTES.md).

| Process | Step | Code |
|---|---|---|
| 1 index library | `[tool translate]` r1 → r2 | `renderAssetPng` (`server/render.ts`), `renderAssetSvg` (`shared/svg.ts`) |
| | `[model_1 extract]~` r1+r2 → r3 | `labelAsset` (`server/processes.ts`) |
| 2 voice request | `[model_2 translate]` r5 → r6 | `transcribe` (`client/src/speech.ts`), `VoiceBar` (`client/src/App.tsx`) |
| | `[tool translate]` r4 → r7 | `renderScenePng` in `runProcess2` |
| | `[tool extract]` r4 → r8 | `extractRecords` (`shared/scene.ts`) |
| | `[model_1 generate]~` r6+r7+r8 → r9* | `generateProposals` |
| | `[tool translate]` r9 → r10* | `applyOps` + `renderScenePng` in `runProcess2` |
| | `[model_1 translate]~` r9+r10 → r11* | `reviewProposal` (refine = false) |
| 3 retrieve furniture | `[tool select]` r11 → r12 | `selectObjects` |
| | `[model_1 generate]~` r12 → r13 | `generateQuery` |
| | `[model_3 match]` r13+r3+r1 → r14 | `matchAsset` (`runProcess3`) |
| 4 preview | `[human select]` r15 | Preview button / thumbnail click (`ProposalCard`) |
| | `[tool execute]` (loop, room unchanged) | `preview` memo in `App` + ghost overlay in `RoomView` |
| 5 refine | `[human select]` r16 | Refine button |
| | `[tool translate]` → r7_2 | `renderScenePng` in `runProcess5` |
| | `[tool extract]` → r8_2 | `extractRecords` in `runProcess5` |
| | `[model_1 translate]~` → r11_2 | `reviewProposal` (refine = true) |
| 6 apply | `[human select]` r17 → `[tool execute]` → r4_2 | Apply button → `runProcess6` |
| 7 direct edit | `[human select]` r18 → `[human modify]` → r4_3 | `RoomView` drag/rotate/delete → `runProcess7` |
| 8 catalog | `[human select]` r20 → `[tool select]` r21 → `[human select]` r22 → `[tool execute]` r4_4 | `Catalog` → `runProcess8` / `placeAsset` |

See `PLAN.md` for the representation table and `NOTES.md` for the decisions the design left open.
