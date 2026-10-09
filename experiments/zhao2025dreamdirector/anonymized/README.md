# Storynest

![Screenshot of the rebuilt app](screenshot.webp)

A grown-up and a child turn a piece of everyday text into an illustrated picture book together.
This is an implementation of `design.json` ("System X"); see `PLAN.md` for how the design was read and `NOTES.md` for every decision the design left open.

## Run

```bash
npm install
npm start            # http://localhost:3000  (uses the local `claude` CLI for every model step)
MOCK_MODEL=1 npm start   # offline, canned outputs, for UI work
npm test             # unit + API walk-through (mock model)
npm run check        # syntax check
```

Environment: `PORT`, `MODEL_1` / `MODEL_2` (passed as `--model` to the CLI for the writer / illustrator roles), `MODEL_TIMEOUT_MS`, `CLAUDE_BIN`.

Model calls go through one function, `callModel(role, prompt)` in `server/llm.js`. It runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. To use a different provider, replace that function.

## Design → code

| Step | Grammar | Code |
|---|---|---|
| P1.1 | `r1 → [model_1 modify]~ → r2` | `adaptSource` (server/operations.js), `POST /api/adapt`, `adapt()` in public/app.js |
| P1.2 | `r2 → [model_1 extract] → r3*` | `extractElements`, `POST /api/extract`, `extract()` |
| P1.3 | `r3* → [human_2 select] → r4*` | element chips, `viewPick` (`data-toggle="pickedElements"`) |
| P1.4 | `→ [human_2 select] → r5*` | theme chips (fixed set `THEMES` in server/schemas.js) |
| P1.5 / P1.6 | `[human_1 specify] → r6`, `→ r7` | main-character and setting fields in `viewPick` |
| P2.1 | `[model_1 generate]~ → r8*` | `generateIdeas`, `POST /api/ideas`, `getIdeas()` |
| P2.2 | `r8* → [human_2 select] → r9*` | idea cards in `viewIdeas` (`data-idea`) |
| P2.3 | `[human_1 specify] → r10` | direction field in `viewIdeas` |
| P2.4 | `[model_1 generate]~ → r11` | `generateOutline`, `POST /api/outline`, `makeCover()` |
| P2.5 | `r11 → [model_1 expand]~ → r12` | `expandImagePrompt`, `POST /api/image-prompt` |
| P2.6 | `r12 → [model_2 generate]~ → r13*` | `illustrate` (SVG), `POST /api/illustrate`, `drawRound()` |
| P3.1 | `[human_1 specify] → r14` | feedback field in `viewPictures` (stored per round) |
| P3.2 | `r12 + r13* + r14 → [model_1 modify]~ → r12_2` | `reviseImagePrompt`, `POST /api/revise-prompt`, `refineImages()` |
| P3.3 | `r12_2 → [model_2 generate]~ → r13*` (loop) | `drawRound()`; earlier rounds and prompt versions are kept under "Earlier rounds" |
| P4.1 | `r13* → [human_2 select] → r15` | tap a picture (`data-choose`) |
| P4.2 | `[model_1 generate]~ → r16` | `writeStory` (server + client) |
| P4.3 | `[human_1 evaluate] → r17` | review field in `viewStory` |
| P4.4 | `[human_1 generate] → r18 audio` | `toggleRecording()` (MediaRecorder) |
| P4.5 | `[human_2 select] → r19*` | reaction stickers (`REACTIONS`) |
| P5.1 | `r16 → [model_1 decompose]~ → r20*` | `decomposePages`, `POST /api/pages`, `makeBook()` |
| P5.2 | `r20* → [model_1 expand]~ → r21*` | `expandPagePrompts`, `POST /api/page-prompts` |
| P5.3 | `r21* → [model_2 generate]~ → r22*` | `illustrate` per page, `drawPages()` |
| P5.4 | `r20* + r22* → [tool compose] → r23` | `composeBook` in public/compose.js; downloadable HTML book |
