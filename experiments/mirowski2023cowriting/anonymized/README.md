# System X — hierarchical script co-writer

![Screenshot of the rebuilt app](screenshot.webp)

Implemented from `design.json` (Human-AI grammar). The user writes a logline, picks a
style preset, and the system generates a title, characters, a scene outline, location
descriptions, and per-scene dialogue, then assembles a script. Every stage stays editable.

## Run

Requires Node ≥ 20 and the Claude Code CLI (`claude`) logged in. No npm install needed.

```bash
npm start            # http://localhost:3000  (real model via `claude -p`)
npm run mock         # same app with a canned offline model
npm test             # tool steps + an end-to-end pipeline on the mock model
```

Env: `PORT`, `CLAUDE_MODEL` (passed as `--model`), `MODEL_TIMEOUT_MS`, `MOCK_MODEL=1`.
A full generation makes ~5 + (#places) + (#scenes) model calls; expect 2–4 minutes.

## Design → code

All model steps go through `callModel()` in `src/model.js` (the single provider boundary).
Representation ids `rN` are used verbatim as state keys in `public/app.js` and as
parameter names in `src/pipeline.js`; `PLAN.md` gives each id's interpreted meaning.

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `[human select]` r2 → r3 | preset buttons (`app.js`, click `data-preset`) → `selectPreset` |
| 1 | `[tool compose]` → r4 | `composeTitlePrompt` |
| 1 | `[model generate]~` → r5 | `generateTitle` |
| 1 | `[tool compose]` → r6 | `composeCharactersPrompt` |
| 1 | `[model generate]~` → r7* | `generateCharacters(r6, [], 'regenerate')` |
| 1 | `[tool compose]` → r8 | `composePlotPrompt` |
| 1 | `[model generate]~` → r9* | `generateScenes` |
| 1 | `[tool extract]` → r10* | `extractPlaces` |
| 1 | `[tool compose]` → r11* | `composeLocationPrompts` |
| 1 | `[model generate]~` → r12* | `generateLocations` |
| 1 | `[tool match]` → r13* | `matchScenesToLocations` |
| 1 | `[tool compose]` → r14* | `composeDialoguePrompts` |
| 1 | `[model generate]~` → r15* | `generateDialogues` |
| 1 | `[tool compose]` → r16 | `composeScript` |
| 2 | `[model generate]~` r4 → r17* | "Suggest alternatives" → `generateTitleCandidates` |
| 2 | `[human select]` → r18; `[tool extract]` → r5_2 | candidate buttons → `pickCandidate` |
| 3 | `[human specify]` r19; `[model generate]~` (loop) | "+ Add character (AI)" / "Regenerate cast" → `generateCharacters(r6, r7, r19)` |
| 4 | `[human modify]` r7 → r7_2 | editable character cards |
| 4 | `[tool compose]` → r8_2; `[model generate]~` → r9_2 | "Regenerate scenes from these characters" → `composePlotPrompt`, `generateScenes` |
| 5 | `[human modify]` r9 → r9_3 | editable scene table |
| 5 | `[tool compose]` → r20; `[model expand]~` → r9_4 | "Continue plot (AI)" → `composePlotContinuationPrompt`, `expandScenes` |
| 6 | `[human select]` r21; `[human modify]` r12 → r12_2 | location list + editor |
| 7 | `[human select]` r22; `[human modify]` r15 → r15_2 | dialogue list + editor |
| 8 | `[human select]` r23 | "Continue selected scene (AI)" |
| 8 | `[tool extract]` → r24 + r25 | `extractDialogue` |
| 8 | `[tool compose]` → r26 | `composeDialogueContinuationPrompt` |
| 8 | `[model expand]~` → r25_2 | `expandDialogue` |
| 8 | `[tool modify]` → r15_3 | `replaceDialogue` |
| 9 | `[human modify]` r1 → r1_2 | logline field (always editable) |
| 10 | `[human modify]` r16 → r16_2 | script textarea |

"Generate locations & dialogue from these scenes" resumes process 1 from `[tool extract]`
on the current r9 (used after processes 4/5). Earlier versions of r1, r5, r7, r9, r12,
r15, r16 are kept for Undo.
