# NOTES — decisions the design did not determine

The design gives only the structure of eight processes. It has no name, goal, description,
representation descriptions, references or images, and every identifier is opaque (`r1`…`r38`).
Almost everything about *what* the system is was therefore my decision. I list those decisions first.

## 1. What the system is (interpretation)

| Design fact | My reading |
| --- | --- |
| Two collections of visual artifacts, selected and composed into a spatial artifact | Background images (r1) and sprite images (r2) composed into a scene layout (r5) |
| Two collections of instruction records specified for that layout | Character definitions (r6) and object definitions with interaction rules (r7) |
| Spatial collection + graph, then more instruction records, then tool-composed language, then one record | Saved scenes (r8), story graph (r9), per-scene details (r10), narrator prompts (r11), compiled game package (r12) |
| Tool executes r12 into language r13, and every later process appends to r13 | A game engine that runs the package and produces a play transcript |
| Process 2: model generates language, then tool translates it to audio | Narrator describes the scene and the browser reads it aloud |
| Process 3: human-specified language composed straight into r13 | Player writes their own line into the story, with no model call |
| Process 4: categorical choice, then model generates a language collection, then human selects one, then model generates again | Pick a character, choose from 3 model-proposed lines, then the character replies in character |
| Process 5: instruction record, then a *tool* selects a categorical value, then the model generates | Object interaction where author rules decide the outcome and the model only narrates it |
| Process 6: current transcript + a collection of other texts, human selects passages, then tool extract/evaluate/translate | Transcript review across sessions: deterministic labels, then aggregate stats, then a chart |
| Process 7: question about the selection, then model generates | An LLM analyst answers the author's question about the selected passages |
| Process 8: tool executes r12, then evaluate, then translate to visual, then human modifies r12 | Automated playtest, then checks, then a graph diagram, then the author edits the package |

I also considered an educational role-play reading (a teacher builds scenes, students play, and the teacher reviews logs). The analysis steps would fit that too, but I chose the general authoring/play reading.

## 2. Representation contents and data formats

- **r1/r2**: the built-in library is 6 backgrounds and 10 sprites, generated as SVG in `lib/assets.js`. Authors can also upload PNG/JPEG/WebP/GIF/SVG files (stored in `data/uploads/`).
- **r3/r4**: arrays of asset ids.
- **r5**: `{id, name, backgroundId, placements:[{id, assetId, x, y, w, h}]}`, with positions in percent of the stage. The versions r5_1 → r5_2 are kept as an undo stack (50 entries).
- **r6**: `{placementId, name, persona, voice}`. **r7**: `{placementId, name, description, interactions:[{verb, outcome, target, requires, text}]}`.
- **Outcome set** (r26): `success | fail | reveal | take | goto | nothing`. The `requires` (item) field and the inventory are my additions within the tool step.
- **r8**: a scene snapshot that includes its characters and objects. **r9**: `{nodes:[{sceneId, x, y}], edges:[{id, from, to, label}]}`.
- **r10**: `{sceneId, title, setting, goal, mood, isStart, isEnding}`.
- **r11**: deterministic multi-line text built from r8/r9/r10.
- **r12**: a self-contained JSON package (scenes with resolved image URLs, characters, objects, exits, prompt), stored at `data/package.json`.
- **r13**: a session `{id, sceneId, inventory, flags, visited, ended, dialogue (r22), transcript:[{id, t, sceneId, speaker, kind, text, meta}]}`, stored at `data/sessions/<id>.json`. Line kinds are `narration | player | dialogue | action | system`.
- **r29**: all earlier session files. "Current" in the review view means the most recent session.
- **r31**: per passage `{speaker, kind, sceneId, words, questions, sentiment}`, where sentiment comes from a small built-in word list.
- **r32**: counts by kind and speaker, words by speaker, average sentiment per scene, and totals.
- **r33**: a server-rendered SVG bar chart. Sentiment uses a diverging bar.
- **r36**: a text trace of a deterministic exploration that runs to a fixpoint (so items unlock rules).
- **r37**: reachability, endings reached, dead ends, and missing background, setting, persona or rules, each with severity.
- **r38**: an SVG circle-layout graph coloured ok/warning/error. Solid edges are exits; dashed edges are object `goto` rules.

## 3. Interaction details

- Four tabs: Build / Play / Review / Test. Build has a three-column layout (library | scene composer | inspector) above a story graph and a scene-details panel.
- You select library items by clicking thumbnails (checkmark toggle). Clicking a sprite in the palette places it. On the stage you drag to move, drag the corner handle to resize, and press Delete to remove.
- In the inspector, a radio group sets the sprite type (decoration / character / object).
- Story graph: drag nodes to arrange them. "Link scenes" mode works by clicking a source, then a target. Double-click a node to load its layout back into the composer. Edge labels are editable and become the player's exit buttons.
- "Compose narrator prompts" (r11 preview) and "Compile game" (r12) are explicit buttons.
- Play: process 2 is triggered automatically on game start and on every scene change. Clicking a character opens a talk panel. Clicking an object opens a verb menu (the object's verbs plus look/take/use, plus a free verb field). Exits are buttons. Reaching an ending disables actions.
- Generative steps (`~`):
  - Each one shows a spinner and offers a Retry on error.
  - Narration has ↻ regenerate (it replaces the line) and 🔊 replay.
  - Dialogue options have "↻ Other options", and the player has to pick one, which is the human review before commit.
  - The analyst answer has ↻ regenerate.
  - Options output is JSON, validated (2–3 strings of at most 200 characters) and retried once.
- Process 4 loop: after each reply, new options are fetched automatically, and r22 keeps the dialogue history until the player ends the conversation or leaves.
- Process 8: the JSON editor validates the package (`validatePackage`). Saving re-runs the playtest. The UI warns that compiling again from Build replaces these edits.
- The latest unfinished session for the current package is resumed when you open Play.

## 4. Model prompts

All of them are in `lib/prompts.js`. Story prompts share the system prompt "You write short, vivid text for an illustrated interactive story game…".

- Narration (r14): story title + scene prompt + last 12 transcript lines, asking for 2–4 second-person sentences (with extra wording for endings).
- Options (r19): scene + transcript + character persona, asking for exactly 3 lines of at most 20 words (one friendly, one probing about the goal, one bold) as JSON `{"options": [...]}`.
- Reply (r23): character persona and speaking style + transcript + dialogue history, asking for a 1–3 sentence in-character reply.
- Interaction (r27): scene + object + transcript + the *already decided* outcome with definitions of all outcomes, instructing "do not invent a different outcome".
- Analysis (r34→r35): numbered passages + the stats JSON + the author's question, asking for a concrete answer that cites passages by [n].

## 5. Libraries, stack and infrastructure

- Node 20, no npm dependencies: the built-in `http` server, `node:test` for tests, and plain ES-module frontend code with no framework or build step.
- Model provider: the `claude` CLI behind `callModel()` (`lib/model.js`). It uses `--tools ""` so the model cannot use tools, `CLAUDECODE` is removed from the environment, and calls time out after 120 s.
- Audio (tool_3): the browser's Web Speech API (`speechSynthesis`), which can be toggled off.
- Persistence: JSON files under `data/`. The project autosaves (debounced 400 ms).
- Demo content: `npm run seed` creates "The Lost Lantern" (3 scenes, a key/chest puzzle, an ending).
- Verification: `npm test` covers each tool step and an API walk-through of all 8 processes with a stub model. I also drove the UI with headless Chromium against the real Claude CLI: build, start, narrate, talk, take, exit, open chest → ending, analyse, ask, test. There were no page errors.

## 6. Did the design remind me of a specific published system?

No single published system came to mind with any confidence. The empty metadata and opaque identifiers gave me nothing to anchor on. The structure reminded me of a general *family*:

- LLM-powered interactive narrative and game authoring tools from HCI research: an author builds scenes and characters, players converse with LLM characters, and authors inspect play logs.
- More broadly, point-and-click adventure games and visual-novel engines.

I did not identify which specific paper this is, if any.

Choices that came from that general background knowledge rather than from the design:

- **Point-and-click conventions:** the verb menu on objects, the inventory and the `requires` item gate, and `goto` objects acting as doors. The design only says "instruction record → tool select → categorical".
- **Dialogue options:** the three options styled friendly / probing / bold follow the dialogue-wheel convention from RPGs. The design only says the model generates a collection the human selects from.
- **Narration style:** second-person, present-tense narration is the text-adventure convention.
- **Review analysis:** sentiment, word counts and question counts as the extracted labels come from common text-analytics practice. The design only says extract → evaluate → visual.
- **Playtest checks:** reachability, dead ends and reachable endings come from interactive-fiction testing practice.
- **Reading r1/r2 as backgrounds vs. sprites** comes from visual-novel tooling.
