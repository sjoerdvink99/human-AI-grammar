# PLAN — implementing "System X" (design.json)

The design has no goal, description, or representation descriptions; only the ten
expressions. The meaning of each identifier is therefore inferred from the structure
(see "Interpretation" below). Per the experiment instructions, this plan is not
waiting for confirmation: the recommended defaults below are taken.

## Interpretation (inferred, unconfirmed)

The structure — a short user text (r1) plus a chosen set of style instructions,
followed by a fixed chain of generate steps where each stage's output feeds the next
(a single text, then a list of records, then another list of records, extraction of
names, per-name generation, matching, per-item generation, and a final compose into
one long text) — reads as a **hierarchical long-form writing pipeline**. I interpret
it as a screenplay / script co-writing tool:

| id | type | contents (inferred) |
| --- | --- | --- |
| r1 | instruction language | **logline**: one-to-three-sentence premise written by the user |
| r2 | instruction record* | **style presets**: library of named records, each with per-stage guidance text |
| r3 | instruction language* | **style guidance**: the per-stage guidance texts of the selected preset |
| r4 | instruction language | **title prompt** composed from r1 + r3 |
| r5 | artifact language | **title** |
| r6 | instruction language | **characters prompt** (r1 + r3 + r5) |
| r7 | artifact record* | **characters** `{name, description}` |
| r8 | instruction language | **plot prompt** (r1 + r3 + r7) |
| r9 | artifact record* | **scenes** `{place, plotElement, beat}` |
| r10 | artifact language* | **place names**, unique, extracted from scenes |
| r11 | instruction language* | **location prompts**, one per place |
| r12 | artifact record* | **locations** `{place, description}` |
| r13 | selection record* | **scene→location matches** `{sceneIndex, locationIndex}` |
| r14 | instruction language* | **dialogue prompts**, one per scene |
| r15 | artifact language* | **dialogues**, one per scene |
| r16 | artifact language | **script**: the assembled full document |
| r17 | artifact language* | **title candidates** |
| r18 | selection categorical | chosen title candidate (index) |
| r19 | instruction categorical | **character action**: `add` one more / `regenerate` all |
| r20 | instruction language | **plot continuation prompt** |
| r21 | selection categorical | selected location (index) |
| r22 | selection categorical | selected dialogue (index) for editing |
| r23 | selection categorical | selected dialogue (index) for continuation |
| r24 | instruction language | that scene's dialogue prompt (extracted from r14) |
| r25 | artifact language | that scene's dialogue (extracted from r15) |
| r26 | instruction language | dialogue continuation prompt (r24 + r25) |

All state lives in one `project` object (client), keyed by these names; code identifiers
carry the rN id in comments and in `src/pipeline.js`.

## Transformations

| process | step | actor op | function / component | file |
| --- | --- | --- | --- | --- |
| 1 | r2 → r3 | human select | preset cards `selectPreset()` | public/app.js |
| 1 | → r4 | tool compose | `composeTitlePrompt` | src/pipeline.js |
| 1 | → r5 | model generate~ | `generateTitle` | src/pipeline.js |
| 1 | → r6 | tool compose | `composeCharactersPrompt` | src/pipeline.js |
| 1 | → r7 | model generate~ | `generateCharacters` | src/pipeline.js |
| 1 | → r8 | tool compose | `composePlotPrompt` | src/pipeline.js |
| 1 | → r9 | model generate~ | `generateScenes` | src/pipeline.js |
| 1 | → r10 | tool extract | `extractPlaces` | src/pipeline.js |
| 1 | → r11 | tool compose | `composeLocationPrompts` | src/pipeline.js |
| 1 | → r12 | model generate~ | `generateLocations` | src/pipeline.js |
| 1 | → r13 | tool match | `matchScenesToLocations` | src/pipeline.js |
| 1 | → r14 | tool compose | `composeDialoguePrompts` | src/pipeline.js |
| 1 | → r15 | model generate~ | `generateDialogues` | src/pipeline.js |
| 1 | → r16 | tool compose | `composeScript` | src/pipeline.js |
| 2 | r4 → r17 | model generate~ | `generateTitleCandidates` | src/pipeline.js |
| 2 | → r18 | human select | title candidate list | public/app.js |
| 2 | → r5_2 | tool extract | `pickCandidate` | src/pipeline.js |
| 3 | → r19 | human specify | "Add character" / "Regenerate all" buttons | public/app.js |
| 3 | → r7 (loop) | model generate~ | `generateCharacters(mode)` | src/pipeline.js |
| 4 | r7_1 → r7_2 | human modify | editable character cards | public/app.js |
| 4 | → r8_2 | tool compose | `composePlotPrompt` | src/pipeline.js |
| 4 | → r9_2 | model generate~ | `generateScenes` ("Regenerate scenes from characters") | src/pipeline.js |
| 5 | r9_1 → r9_3 | human modify | editable scene rows | public/app.js |
| 5 | → r20 | tool compose | `composePlotContinuationPrompt` | src/pipeline.js |
| 5 | → r9_4 | model expand~ | `expandScenes` ("Continue plot") | src/pipeline.js |
| 6 | → r21, r12_2 | human select, modify | location list + editor | public/app.js |
| 7 | → r22, r15_2 | human select, modify | dialogue list + editor | public/app.js |
| 8 | → r23 | human select | "Continue" on a dialogue | public/app.js |
| 8 | → r24 + r25 | tool extract | `extractDialogue` | src/pipeline.js |
| 8 | → r26 | tool compose | `composeDialogueContinuationPrompt` | src/pipeline.js |
| 8 | → r25_2 | model expand~ | `expandDialogue` | src/pipeline.js |
| 8 | → r15_3 | tool modify | `replaceDialogue` | src/pipeline.js |
| 9 | r1_1 → r1_2 | human modify | logline field, editable after a run | public/app.js |
| 10 | r16_1 → r16_2 | human modify | editable script textarea | public/app.js |

## Images
None in the design.

## Open choices and defaults taken

- **Stack**: zero-dependency Node 20 (built-in `http`) backend + vanilla JS/HTML/CSS
  frontend; `node --test` for the deterministic tool steps.
- **Model provider**: local `claude -p --output-format json` (CLAUDECODE removed from
  env), behind one function `callModel()` in `src/model.js`.
- **Pipeline orchestration**: pipeline functions run on the server; the browser calls one
  endpoint per transformation, and "Run full pipeline" chains process 1 in the browser so
  each stage appears as it finishes.
- **Persistence**: project autosaved to `localStorage`; earlier versions of each artifact
  kept in a per-artifact history with "Undo".
- **Layout**: left column with logline + presets + run; right side a vertical sequence of
  stage panels (Title, Characters, Scenes, Locations, Dialogue, Script).
