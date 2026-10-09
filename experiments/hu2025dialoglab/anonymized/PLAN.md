# PLAN — System X

The design has no goal, descriptions, representation descriptions, references or images.
Only the structure of the 8 processes is given. I infer one coherent application from that structure
(recommended default, taken without waiting for confirmation, per the experiment instructions):

**An authoring-and-play tool for illustrated interactive stories ("scene games").**
Authors pick background and sprite images, compose them into scenes, define characters and objects,
link scenes into a story graph and compile a game package (process 1). Players run the package:
a narrator model describes each scene (spoken aloud), players write their own lines, talk to characters
through model-proposed dialogue options, and interact with objects whose outcome is decided by rules
(processes 2–5). Authors review play transcripts with deterministic text analysis and an LLM analyst
(processes 6–7), and run an automated playtest that checks the package and lets them fix it (process 8).

## Stack

- Backend: Node 20, zero-dependency `http` server (`server.js`), JSON file persistence under `data/`.
- Frontend: plain HTML/CSS/ES modules (`public/`), no build step. SVG for canvas, graph and charts.
- Model: one function `callModel()` in `lib/model.js` that spawns `claude -p --output-format json`
  with `CLAUDECODE` removed from the environment. Swappable provider.
- Tests: `node --test`.

## Representations

| id | type | inferred contents | file |
| --- | --- | --- | --- |
| r1 | artifact visual * | background image library | `lib/assets.js`, `public/app.js` (Library) |
| r2 | artifact visual * | sprite image library (characters, props) | same |
| r3 | selection visual * | backgrounds picked for the project | `state.r3` in `public/app.js` |
| r4 | selection visual * | sprites picked for the project | `state.r4` |
| r5 | artifact spatial | current scene layout: background + positioned sprite placements (r5_1 → r5_2 when moved/resized; undo stack keeps versions) | `state.r5` |
| r6 | instruction record * | character definitions {placementId,name,persona,voice} | `state.r6` |
| r7 | instruction record * | object definitions {placementId,name,description,interactions[{verb,outcome,target,text}]} | `state.r7` |
| r8 | artifact spatial * | saved scenes (layout + its characters/objects) | `state.r8` |
| r9 | artifact graph | story graph: scene nodes (with positions) + exit links | `state.r9` |
| r10 | instruction record * | per-scene records {sceneId,title,setting,goal,mood,isStart,isEnding} | `state.r10` |
| r11 | instruction language * | per-scene narrator prompts compiled by tool_1 | `lib/compose.js` `composeScenePrompts` |
| r12 | artifact record | compiled game package (JSON) | `lib/compose.js` `composePackage`, `data/package.json` |
| r13 | artifact language | play transcript (lines with speaker/kind/scene) | `lib/engine.js`, `data/sessions/*.json` |
| r14 | instruction language | narration prompt | `lib/prompts.js` `narrationPrompt` |
| r15 | artifact language | narration text | model output |
| r16 | artifact audio | spoken narration (browser speech synthesis) | `public/app.js` `speak()` |
| r17 | artifact language | player-written line | Play view input |
| r18 | instruction categorical | character chosen to talk to | Play view character buttons |
| r19 | instruction language | dialogue-options prompt | `lib/prompts.js` `optionsPrompt` |
| r20 | artifact language * | 3 proposed player lines | model output (validated JSON) |
| r21 | selection language | the chosen player line | Play view |
| r22 | instruction record | dialogue turn record {characterId,name,playerLine,history} | `lib/engine.js` `composeDialogueTurn` |
| r23 | instruction language | character-reply prompt | `lib/prompts.js` `replyPrompt` |
| r24 | artifact language | character reply | model output |
| r25 | instruction record | interaction request {objectId,verb} | Play view (click object, pick verb) |
| r26 | selection categorical | rule outcome ∈ {success,fail,reveal,take,goto,nothing} | `lib/engine.js` `selectOutcome` |
| r27 | instruction language | interaction-narration prompt | `lib/prompts.js` `interactionPrompt` |
| r28 | artifact language | interaction narration | model output |
| r29 | artifact language * | earlier saved transcripts | `data/sessions/` |
| r30 | selection language * | transcript passages selected by the author | Review view |
| r31 | label record * | per-passage labels {speaker,kind,scene,words,sentiment,questions} | `lib/analysis.js` `extractLabels` |
| r32 | evaluation record | aggregate stats | `lib/analysis.js` `evaluateLabels` |
| r33 | artifact visual | bar charts of r32 | `lib/analysis.js` `chartSpec` + SVG in app |
| r34 | instruction language | author's question about passages | Review view |
| r35 | artifact language | model's analysis | model output |
| r36 | artifact language | automated playtest trace | `lib/playtest.js` `executePlaytest` |
| r37 | evaluation record | package checks (reachability, dead ends, missing fields) | `lib/playtest.js` `evaluatePackage` |
| r38 | artifact visual | graph diagram coloured by check status + issue list | Test view |

## Transformations

| process | step | implementation |
| --- | --- | --- |
| 1 | human select r1,r2 → r3,r4 | Build ▸ Library: click images to toggle |
| 1 | human compose → r5 | Build ▸ Scene: pick background, click sprite to place |
| 1 | human specify → r6*,r7* | Build ▸ Scene inspector: define placement as character or object |
| 1 | human modify r5_1→r5_2 | drag / resize placements on scene canvas (undo) |
| 1 | human compose → r8*,r9 | "Save scene" + Story graph: click node then node to link |
| 1 | human specify → r10* | Story ▸ scene record form |
| 1 | tool_1 compose → r11* | `composeScenePrompts` (shown in Story view) |
| 1 | tool_1 compose → r12 | `composePackage` ("Compile game") |
| 2 | tool_2 execute → r13 | `engine.start` / scene entry |
| 2 | tool_2 compose → r14 | `narrationPrompt` |
| 2 | model generate~ → r15 | `callModel` |
| 2 | tool_3 translate → r16 | `speechSynthesis` |
| 2 | tool_2 compose → r13 | append narration to transcript |
| 3 | human specify r17 → tool_2 compose | "Write" box in Play |
| 4 | human specify r18 → r19 → model r20* → human select r21 → r22 → r23 → model r24 → compose | Talk panel; loop "say more" keeps r22 history |
| 5 | human specify r25 → tool select r26 → r27 → model r28 → compose | click object + verb |
| 6 | human select r30 from r13 + r29* → extract r31 → evaluate r32 → translate r33 | Review view |
| 7 | human specify r34 → model r35 | Review ▸ Ask |
| 8 | tool_2 execute r36 → tool_4 evaluate r37 → translate r38 → human modify r12 | Test view with JSON editor |

## Triggers (no descriptions given, chosen)

- Process 2 runs when a game starts and whenever the player enters a new scene (loop until ending scene).
- Processes 3/4/5 are player actions in Play, available any time.
- Processes 6/7 on demand in Review; process 8 on demand in Test, repeating after each fix.

## Open choices and defaults

Provider: Claude Code CLI. Persistence: JSON files. Layout: three-tab app (Build / Play / Review / Test).
Images: generated SVG placeholder library + upload of the author's own images.
