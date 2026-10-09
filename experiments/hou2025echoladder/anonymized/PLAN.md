# PLAN — System X

The design has no goal, description, representation descriptions, references, or images.
Only the eight expressions constrain it. I read them as one application:
**a voice-driven room-layout editor**. The user has a room (`r4`, spatial artifact). They speak a request.
A multimodal model looks at a render of the room and proposes several alternative layouts. Each one is
rendered, reviewed by the model, and its new furniture is retrieved from an asset library that a
model labelled in advance. The user can preview, refine, or apply a proposal, edit the room
directly, or add furniture from a catalog.

Stack (repository was empty): Node 20 + Express + TypeScript (tsx) backend, Vite + React + TypeScript
frontend, `@resvg/resvg-js` for deterministic SVG→PNG rendering, `zod` for validating model output.
Every model call goes through `callModel()` in `server/model.ts`, which runs `claude -p --output-format json`
with `CLAUDECODE` removed from the environment.

## Representations (inferred; none were described)

| id | type | contents | file |
|---|---|---|---|
| r1 | artifact spatial* | furniture asset library (geometry: parts with footprint, height, colour) used for retrieval | `shared/assets.ts` |
| r2 | artifact visual* | rendered thumbnail of each asset (top view + front elevation PNG) | `shared/svg.ts`, `server/render.ts` |
| r3 | label record* | per-asset label: name, category, style, colours, materials, description, tags | `shared/types.ts` (`AssetLabel`), `data/labels.json` |
| r4 | artifact spatial | the room: size + placed furniture instances (x, y, rotation in cm/deg) | `shared/types.ts` (`Scene`) |
| r5 | instruction audio | the user's spoken request (microphone) | `client/src/speech.ts` |
| r6 | instruction language | transcript of r5 | `client` state `instruction` |
| r7 | artifact visual | top-down render of the room with instance tags | `server/render.ts` |
| r8 | artifact record* | extracted per-object records (id, kind, position, size, rotation, neighbours) | `shared/scene.ts` `extractRecords` |
| r9 | artifact record* | generated layout proposals: title + list of edit operations (add/move/remove) | `ProposalDraft` |
| r10 | artifact visual* | render of each proposal applied to the room (new objects as placeholders) | `server/render.ts` |
| r11 | artifact record* | reviewed proposal: title, caption, change list, corrected operations | `Proposal` |
| r12 | artifact record | one "add" object picked from a proposal | `ProposalObject` |
| r13 | instruction record | asset search query: category, style, colour, material, keywords, max size | `AssetQuery` |
| r14 | artifact spatial | matched asset bound to that object | `matches` map |
| r15 | selection record | proposal chosen for preview | `previewId` |
| r16 | selection record | proposal chosen for refinement | `refine` request |
| r17 | selection record | proposal chosen to apply | `apply` request |
| r18 | selection spatial | selected object in the room view | `selectedId` |
| r19 | artifact spatial* | browsable furniture catalog (same asset data as r1) | `shared/assets.ts` |
| r20 | selection categorical | catalog category | `category` |
| r21 | visual* | thumbnails of assets in that category | catalog grid |
| r22 | selection record | asset picked to place | `placeAsset` request |

## Transformations

| process | step | actor op | code |
|---|---|---|---|
| 1 Index library | r1 → r2 | tool translate | `renderAssetPng` |
| | r1+r2 → r3 | model_1 extract~ | `labelAsset` (`server/processes.ts`) |
| 2 Voice request → proposals | r5 → r6 | model_2 translate | browser speech recognition (`client/src/speech.ts`) |
| | r4 → r7 | tool translate | `renderScenePng` |
| | r4 → r8 | tool extract | `extractRecords` |
| | r6+r7+r8 → r9 | model_1 generate~ | `generateProposals` |
| | r9 → r10 | tool translate | `applyOps` + `renderScenePng` |
| | r9+r10 → r11 | model_1 translate~ | `reviewProposal` |
| 3 Retrieve furniture | r11 → r12 | tool select | `selectObjects` |
| | r12 → r13 | model_1 generate~ | `generateQuery` |
| | r13+r3+r1 → r14 | model_3 match | `matchAsset` |
| 4 Preview (loop) | → r15 | human select | Preview button |
| | → back to the same state | tool execute | ghost overlay in room view, room not changed |
| 5 Refine | → r16 | human select | Refine button |
| | → r7_2 | tool translate | render with proposal fully applied (matched assets) |
| | → r8_2 | tool extract | `extractRecords` on applied scene |
| | → r11_2 | model_1 translate~ | `reviewProposal` (refine mode) |
| 6 Apply | → r17 | human select | Apply button |
| | → r4_2 | tool execute | `applyOps` with matched assets |
| 7 Direct edit | → r18 | human select | click object |
| | → r4_3 | human modify | drag / rotate / delete |
| 8 Catalog | → r20 | human select | category buttons |
| | → r21 | tool select | filter catalog |
| | → r22 | human select | click thumbnail |
| | → r4_4 | tool execute | `placeAsset` (free spot) |

## Open choices (defaults taken)
- Model provider: Claude Code CLI. model_1 = `sonnet` (multimodal, reads PNGs through the Read tool), model_3 = `haiku`. Both can be changed with env vars.
- model_2 (speech→text): Claude cannot transcribe audio and no local STT is installed, so the browser Web Speech API is used, behind `transcribe` in `client/src/speech.ts`. A typed fallback is offered when the browser has no speech support (deviation, noted).
- Spatial medium: 2-D top-down floor plan in centimetres. No 3-D.
- Persistence: one in-memory session on the server, saved to `data/state.json`. Labels cached in `data/labels.json`.
- Triggers: process 1 runs at server start when labels are missing. Process 3 runs automatically after process 2 (and after 5) for every added object.
- Layout: catalog on the left, room in the centre with the voice bar above it, proposals on the right, library-indexing status in the header.
