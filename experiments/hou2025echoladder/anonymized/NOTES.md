# NOTES: decisions the design did not determine

The design gave only eight grammar expressions. Its name, goal, description, process names and descriptions, and
representation descriptions were empty, and it had no references or images. So **everything below except the
step structure is my choice**.

## Domain interpretation
- **What the system is for.** I read it as a voice-driven room-layout designer. Evidence: a central spatial artifact
  (`r4`) that humans edit directly (processes 7 and 8), a spoken instruction (`r5`, audio), a library of spatial artifacts
  that a model labels from renders (process 1), and a retrieval step that matches a model-written query to that library
  (process 3). Other readings would also fit, such as AR scene editing or a 3-D level editor.
- **r1 / r19.** Furniture assets. `r1` and `r19` have different ids but I back both with the same 35-asset library
  (`shared/assets.ts`). r1 is the retrieval database and r19 the browsable catalog.
- **r2.** A thumbnail showing a top view and a front elevation, so a vision model can tell a sofa from a bed.
- **r3.** Label record: name, category, style, colours, materials, description, tags. The catalog category stays
  authoritative and overrides the model's guess.
- **r4.** A 2-D top-down floor plan in centimetres. Each object stores asset id, centre x/y, and rotation. **No 3-D.**
- **r6 → r9.** The model sees the transcript, a tagged render (r7), and extracted records (r8). It returns **3**
  alternative proposals, each a list of `add` / `move` / `remove` operations. Added objects are described in words
  with an intended footprint because r3 is not in process 2's state, so they can't be assets yet.
- **r10.** Each draft is applied to the room and rendered. Added objects show as dashed yellow placeholder boxes.
- **r11 (`model_1 translate`).** I read "visual → record" as a review step. The model looks at the render and
  re-expresses it as a corrected proposal record: title, caption, change list, issues fixed, corrected ops. Overlaps
  detected in code are passed to it as hints.
- **Process 3.** Runs automatically after process 2 and after a refinement, once for each added object. Steps:
  tool select (r12) → model_1 writes a search query (r13) → model_3 picks an asset id from the labelled candidates in
  the same category (r14). If model_3 returns an unknown id, the code falls back to the closest footprint.
- **Process 4.** The design has a loop with no state change, so preview is a client-side ghost overlay
  (`applyOps` with `mark`). Removed objects show as red dashed outlines. Nothing is stored.
- **Process 5 (refine).** Renders the proposal fully applied *with matched assets* (r7_2), extracts records (r8_2),
  and calls the same `reviewProposal` in refine mode, producing r11 version+1. Matches are kept for refs that did not
  change. The r10 thumbnail is replaced by the r7_2 render, so the card shows the refined state.
- **Process 6 (apply).** Only allowed once every added object has a match. Applying clears all proposals, because
  the design's final state is r4_2 alone and the other proposals were made against the old room.
- **Process 7.** Click to select (r18). Drag to move, rotate by ±90° with buttons or `R` / `Shift+R`, delete with
  a button or `Del`. Positions are clamped to the room on the server.
- **Process 8.** Category pills (r20), a grid filtered by category (r21), click a thumbnail (r22). The tool places
  the asset at the nearest free spot spiralling out from the room centre; rugs may overlap other objects.
- **Triggers.** Process 1 runs at server start when labels are missing, with one retry pass for failures. It can be
  re-run from the header. Process 2 starts when speech recognition ends with non-empty text.

## Models and prompts
- `callModel()` in `server/model.ts` is the single provider boundary. It runs `claude -p --output-format json --model <m>`
  with the prompt on stdin and `CLAUDECODE` removed from the environment. When images are passed, the prompt lists
  absolute PNG paths, `--allowedTools Read` is set, and the model is told to view them first. Replies are parsed as the
  first JSON value, validated with zod, and retried once with the validation error.
- model_1 = `sonnet` (multimodal: labelling, proposals, reviews, queries). model_3 = `haiku` (matching). Both can be
  overridden with `MODEL_1` and `MODEL_3`. The timeout is 300 s per call.
- **model_2 (speech → text)** uses the browser Web Speech API in `client/src/speech.ts`. The Claude CLI cannot
  take audio and no local speech-to-text was installed, so this is the one model step that does not go through
  `callModel`. **Deviation:** a typed text field is also offered (always shown, and the only input when speech is
  unsupported). It skips r5 and feeds r6 directly.
- Prompts are in `server/processes.ts`: `labelAsset`, `generateProposals`, `reviewProposal`, `generateQuery`,
  `matchAsset`. They share one coordinate-system description (`COORDS`): origin at the north-west corner, rotation 0
  means the object's back faces north.
- Validation in code (not only in prompts): categories come from a fixed enum, sizes are bounded, ops on unknown
  object ids are dropped, refs are deduplicated, positions are clamped inside the room, matched asset ids must exist
  in the library, and new instance ids are never reused.

## Stack, data, layout, styling
- Node 20, Express, and TypeScript (tsx) on the server. Vite, React 19, and TypeScript in the client. No state library,
  just polling `/api/session` (800 ms while busy, 4 s idle). zod for validation, `@resvg/resvg-js` for SVG → PNG, and
  vitest for tests.
- Persistence: a single-user session in memory, mirrored to `data/state.json`. Labels are cached in `data/labels.json`
  and renders in `data/renders/`. There is no undo or version history (the design has no step that compares or reverts r4).
- Rendering: one SVG renderer in `shared/svg.ts` is used for both model images and the interactive view. Renders show
  a 50 cm grid, wall names, and dark id tags on objects so the model can refer to them.
- Layout: a header with the library-labelling status (click to open a panel of labelled assets), the catalog on the
  left, the voice bar above the room plan in the centre, and proposal cards on the right. Each card has the render,
  caption, change list, fixes, matched furniture with reasons, and Preview / Refine / Apply buttons.
- Styling: a warm neutral palette, blue for selection and previews, yellow dashes for unmatched placeholders, red for removals.
- Initial room: 520 × 420 cm containing a sofa, coffee table, bookshelf, and TV unit.

## Verification done
- `npm run typecheck`, `npm test` (7 tests), and `npm run build` all pass.
- Live run with the real CLI: process 1 labelled all 35 assets. A few calls timed out at the old 180 s limit, which
  led to the retry pass and the 300 s timeout. Process 2 produced 3 reviewed proposals. Process 3 matched all 10 added
  objects. Process 5 refined p2 to version 2. Process 6 applied it, adding 4 objects. Processes 7 (move, rotate, delete)
  and 8 (place A13) changed the room through the API.
- **Not verified in a real browser.** No Chrome or Playwright was available, so I did not click through the UI or test
  the microphone. The React UI type-checks and builds, and the production server serves it.
- Observed quality issue: model_3 sometimes picks a plausible but imperfect asset, for example a dining chair for a
  "wingback armchair". This is a matching-quality limit, not a wiring problem.

## Did the design remind me of a published system?
Somewhat, though not one specific system with confidence. The shape (voice or language request → LLM proposes object
placements as structured records → render → retrieve 3-D assets from a library pre-annotated by a vision-language
model → user previews, refines, applies, or edits directly) is close to LLM scene-layout work. Examples I know of:
**Holodeck** (Yang et al., 2024: LLM layout plus retrieval of Objaverse assets annotated by a VLM), **LayoutGPT**
(Feng et al., 2023), and voice-driven AR or VR interior-design prototypes. Choices that came from that knowledge
rather than from the design:
- Reading the domain as furniture or interior layout at all, and r1 as an asset library that a VLM labels offline
  from renders (Holodeck-style asset annotation).
- Splitting proposal generation (abstract object descriptions) from retrieval (query → match against labels), and
  passing size limits in the query.
- Using a reviewing or correcting pass that looks at a render and fixes overlaps and wall alignment.

Everything else (2-D plan, three alternatives, card UI, the meaning of each record field) is my own default, not a
recollection of any system.
