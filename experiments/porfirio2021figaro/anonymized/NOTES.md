# NOTES — decisions the design did not determine

The design gives only typed structure. There is no name beyond "System X", and it has no goal,
description, process names or descriptions, representation descriptions, references or images.
**What the system is for** was the biggest decision left open. Everything below follows from that
choice.

## Domain interpretation

- **Application domain:** authoring a location-triggered audio tour on a building floor plan. Why: it is the reading that gives every typed step a sensible job.
  - spatial input → rendered image
  - human places points (spatial*), sets one number (numeric) and supplies sounds (audio*)
  - geometry extraction
  - categorical labels from a tool, then from a model
  - speech-to-text (audio → language)
  - tables → formal rules → graph → formal program → execution producing spatial + audio output
- Meaning given to each identifier:

  | id | meaning |
  | --- | --- |
  | r1 | floor plan |
  | r2 | rendered plan image |
  | r3 | trigger points |
  | r4 | trigger radius |
  | r5 | audio clips |
  | r6 | trigger zones |
  | r7 | room of each zone |
  | r8 | transcripts |
  | r9 | content category |
  | r10 | per-room tables |
  | r11 | flagged transcript spans |
  | r12 | rule DSL per room |
  | r13 | tour graph |
  | r14 | walking script |
  | r15 | simulated listener trajectory |
  | r16 | spatialised rendered clips |

- **Tool identities:**

  | tool | identity |
  | --- | --- |
  | tool_1 | "plan engine": render, room assignment, table composition, span selection, table update, graph→script |
  | tool_2 | zone geometry |
  | tool_3 | speech-to-text |
  | tool_4 | rule compiler |
  | tool_5 | audio runtime / simulator |

  tool_1 appears in five processes, so it is one module (`shared/tools/tool1_core.ts`).
- **tool_1 translate (P5) uses r1:** besides r13, it uses the floor plan to route the walk through doors. I treated r1 as the plan engine's configuration, since tool_1 is the same tool that held r1 in process 1. Without it, the simulated visitor would walk through walls.
- **tool_4 compose uses only r12:** it parses the rule text and does not read the tables. That keeps the state flow of the design literal.
- **r4 is a single radius** shared by all points, because the design has a single numeric, not a collection.
- **r7 values** come from a fixed set: the room names in r1, plus "Outside".
- **r9 categories:** a fixed set of `welcome / exhibit / directions / safety / ambient`, with a confidence score and a rationale. Validation enforces the set and requires every zone exactly once. An invalid reply is retried up to three times, and the validation error is fed back to the model.
- **r11 selection (tool_1 select):** lexicon matching. A transcript span is flagged when it contains cue words for a category other than the assigned one. A whole transcript is flagged when model confidence is below 0.6, and an empty transcript is flagged too. The cue lists are in `CUE_WORDS`.
- **Human assign (P3):** a segmented button per zone, preset to the model's label. Applying writes r9_2, with confidence 1 and `by: human`. tool_1 modify then runs immediately and produces r10_2. Changed cells are highlighted against r10_1.
- **r12 format:** a small rule DSL (`ROOM "…" / RULE z WHEN ENTER CIRCLE(x, y, r) PLAY clip CATEGORY c PRIORITY p / END`).
- **r13 tour order:**
  - The tour starts in the room holding the highest-priority rule (welcome first).
  - It then moves to the nearest unvisited room by distance between rule centroids.
  - Within a room, rules are ordered by priority (welcome < safety < directions < exhibit < ambient), with nearest-neighbour as the tie-break.
  - Edges are `next` (tour sequence) and `same-room`.
- **r14 format:** a text script (`START / MOVE x y / PLAY zone SOURCE x y RADIUS r`) plus a parsed instruction list. The walk goes through door points, found by BFS over the room graph, and stops halfway between the edge of the zone and its centre.
- **tool_5 execution:**
  - Runs in the browser with Web Audio (`OfflineAudioContext`).
  - Walking speed is 120 units/s.
  - The visitor stays in a zone while its clip plays.
  - The listener always faces up the plan. Pan = horizontal offset ÷ radius; gain = 1 − 0.6·(distance ÷ radius).
  - r16 is one stereo WAV per triggered clip. r15 is a list of timed waypoints.
- **Process triggers** (the design has no descriptions):
  - Process 1: the user loads a plan.
  - Process 2: after the human specify step, the user clicks "Build", which runs the five automatic steps in sequence. "Re-run classification" and "Resume" are offered as well.
  - Process 3: tool select runs automatically when the review tab opens.
  - Process 4: runs automatically once r10_2 exists.
  - Process 5: "Run simulation" does translate + execute.
- **Invalidation:** re-running any step clears all state downstream of it.

## Model

- **Provider:** the local Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` unset, `cwd` = temp dir, prompt sent on stdin), behind `callModel()` in `server/model.ts`.
- **Single call:** all zones are classified in one batched call.
- **Prompt contents:** a category glossary; zones as JSON (zone id, room from r7, zone centre and area from r6, transcript from r8); a JSON-only reply schema. The prompt is built only from r6 + r7 + r8, the state before the model step.

## Speech-to-text (tool_3)

No local STT engine was installed, so tool_3 tries these sources in order:
1. `WHISPER_CMD` if it is set.
2. Text the browser's `SpeechRecognition` captured during recording. This is not deterministic and needs Chrome or Edge.
3. For clips synthesised from typed text, the script text (`source: tts-script`).
4. Otherwise an empty transcript, which tool_1 select flags.

Uploaded audio files only get transcripts with `WHISPER_CMD`.

- **Added input affordance:** text-to-speech clip creation through macOS `say`. It is not a separate step in the design; it is another way for the human to supply r5 during the specify step. I added it so the app can be tried without a microphone.

## Stack, layout, styling

- Vite + React 19 + TypeScript frontend, Express 5 backend run with `tsx`, Vitest. No state library and no UI library.
- Persistence: a single JSON file plus audio files under `data/`. Audio is uploaded as base64 JSON.
- Layout: dark top bar with five numbered tabs, one per process. Tabs unlock as their inputs exist. Most tabs use a split view: a control panel on the left (~400px) and the plan on the right. The review tab uses a single wide column.
- Plan view: the r2 SVG as an `<img>`, with an SVG overlay in plan coordinates for points, zones, graph and trajectory.
- Colours:
  - Rooms are colour-coded with a categorical palette.
  - Categories have fixed colours: welcome green, exhibit blue, directions amber, safety red, ambient purple.
  - Flagged spans get a yellow `<mark>`; low confidence gets a wavy underline.
- Plans: a sample museum (5 convex rooms, 5 doors) and JSON upload. Concave rooms are rejected, because zones are clipped with Sutherland–Hodgman.

## Verification

- Type check, 13 unit tests and the production build pass.
- An end-to-end API run went through all 14 transformations with a real model call, on 5 TTS clips.
- A headless-Chromium walkthrough opened every tab, applied a label change, compiled, ran the simulation and added a point, with no console errors.
- Not exercised automatically: live microphone recording and browser speech recognition (no microphone in headless runs).

## Did the design remind me of a published system?

No specific published system. With no names, descriptions or references, the structure (spatial map + human-placed audio, speech-to-text, model labelling, compilation to an executable graph that produces spatial audio) did not match any one paper I could name with confidence. It loosely suggests location-based audio-guide and soundscape authoring tools, and sound-design and accessibility tools that place audio in space, but I could not tie it to a particular one.

The audio-tour framing, categories, rule DSL and simulator are my own inventions to give the typed steps a coherent purpose. None of them came from knowledge of a specific system.
