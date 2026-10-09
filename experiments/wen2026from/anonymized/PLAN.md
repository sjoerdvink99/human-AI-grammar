# PLAN — System X

The design has no goal, no descriptions, no representation descriptions, no references and no images.
Only the structure of the two processes is fixed. My interpretation (the recommended default, taken without waiting
for confirmation as the experiment asks):

**"Scene Song Studio".** A user describes an idea for a short illustrated musical scene. The model asks three
follow-up questions one at a time, then writes a scene brief. Model roles then turn the brief into a picture prompt
and a music brief, pick an instrument, draw the picture (SVG), and compose a melody. Tools rasterise the picture, encode
the audio, and package it all into a *scene card*. In process 2 the user records themself humming or singing. A
deterministic tool tracks the pitch of the recording, plays it back on the scene's instrument over the scene's music,
and the user can record again as many times as they like.

## Representations

| id | role / medium | contents (inferred) | file |
| --- | --- | --- | --- |
| r1 | instruction language | the user's initial scene idea | `public/app.js` state.r1, `server/process1.js` |
| r2, r4, r6 | instruction language | follow-up question 1/2/3 from model_1 | `server/process1.js` askQuestion |
| r3, r5, r7 | instruction language | the user's answers to the questions so far (r3 = answer 1; r5 = answers 1–2; r7 = answers 1–3, stored as an accumulating Q/A transcript) | `public/app.js` |
| r8 | artifact record | scene brief `{title, setting, characters[], mood, time_of_day, palette[], story}` | `server/schemas.js` |
| r9 | instruction language | picture prompt (one paragraph) | `server/process1.js` |
| r10 | instruction record | music brief `{tempo_bpm, key, mode, time_signature, bars, mood, dynamics, style_notes}` | `server/schemas.js` |
| r11 | selection categorical | instrument, one of `piano, marimba, flute, strings, bell, synth` | `server/schemas.js` INSTRUMENTS |
| r12 | artifact visual | SVG illustration (model output) | `server/process1.js` |
| r13 | artifact visual | 800×600 PNG rasterised from r12 | `server/tools.js` rasterize |
| r14 | artifact audio | float PCM rendered from model_6's note score with the r11 timbre | `server/process1.js`, `server/audio.js` |
| r15 | artifact audio | normalised, faded 16-bit mono WAV | `server/tools.js` encodeAudio |
| r16 | artifact multimodal | scene card `{id, png, wav, instrument}` stored on disk + self-contained HTML export | `server/tools.js` composeCard |
| r17 | instruction audio | user's microphone recording (WAV, 22.05 kHz mono) | `public/app.js` recorder |
| r18 | artifact audio | "duet" WAV: the recording's pitch replayed on r11 over r15 | `server/tools.js` duet |

## Transformations

| # | actor op | function | file |
| --- | --- | --- | --- |
| P1.1 | model_1 generate~ | `askQuestion(r1, qa, 1)` → r2 | server/process1.js |
| P1.2 | human specify | answer field → r3 | public/app.js |
| P1.3 | model_1 generate~ | `askQuestion(...,2)` → r4 | server/process1.js |
| P1.4 | human specify | answer → r5 | public/app.js |
| P1.5 | model_1 generate~ | `askQuestion(...,3)` → r6 | server/process1.js |
| P1.6 | human specify | answer → r7 | public/app.js |
| P1.7 | model_1 compose~ | `composeBrief(r1,r3,r5,r7)` → r8 | server/process1.js |
| P1.8 | model_2 expand~ | `expandPicturePrompt(r8)` → r9 | server/process1.js |
| P1.9 | model_3 expand~ | `expandMusicBrief(r8,r9)` → r10 | server/process1.js |
| P1.10 | model_4 select | `selectInstrument(r8,r9,r10)` → r11 (validated against the fixed set) | server/process1.js |
| P1.11 | model_5 generate~ | `generatePicture(r9,r10,r11)` → r12 SVG | server/process1.js |
| P1.12 | tool_1 translate | `rasterize(r12)` → r13 PNG | server/tools.js |
| P1.13 | model_6 generate~ | `generateMusic(r13,r10,r11)` → score → r14 PCM | server/process1.js |
| P1.14 | tool_1 translate | `encodeAudio(r14)` → r15 WAV | server/tools.js |
| P1.15 | tool_1 compose | `composeCard(r13,r15,r11)` → r16 | server/tools.js |
| P2.1 | tool_2 generate | `duet(r16, r17)` → r18 | server/tools.js |
| P2.2 | human specify | "Record again" → new r17 (loop; earlier takes kept in a list) | public/app.js |

## Open choices and defaults

- Stack: Node 20 + Express, vanilla HTML/JS frontend, `node:test` for tests, `@resvg/resvg-js` for SVG→PNG.
- Model provider: Claude Code CLI (`claude -p --output-format json --tools ""`, CLAUDECODE removed) behind `callModel()` in `server/llm.js`.
- Images: the model writes SVG (no image model available). Audio: the model writes a note score which is synthesised deterministically inside the same step (no audio model available).
- Persistence: session state in memory in the browser; generated files in `data/cards/<id>/`.
- Layout: one page, left column the conversation (process 1 human steps), right column the pipeline cards showing every representation as it arrives, then the scene card and the recording studio (process 2).
