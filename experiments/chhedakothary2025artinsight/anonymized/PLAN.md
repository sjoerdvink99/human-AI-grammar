# PLAN — System X

The design names no goal, no descriptions, and no representation contents. Only the types and the flow are fixed:
an image plus an instruction go in, a model writes four texts and a list, a human picks between two of the texts,
a *second* human records audio that a tool turns into text, and a model revises the texts using that text.

**Chosen interpretation (recommended default): "Describe-With-Me", an image description workspace.**
An owner uploads an image and says what the description is for. The model writes a title, a short description,
a detailed description, and a list of key details. The owner picks which description to use. The owner can ask
a second person (a "describer" with their own page and link) about one topic of the image. The describer records a
voice note, which is transcribed in their browser. The owner then picks how the voice note should be used, and the
model revises the short and detailed descriptions and the key details.

## Representations

| id | type | contents (inferred) | file |
| --- | --- | --- | --- |
| r1 `image` | artifact visual | the uploaded image (PNG/JPEG/WebP/GIF, ≤ 10 MB) | `server/sessions.js` (stored), `public/app.js` (shown) |
| r2 `instruction` | instruction language | the owner's purpose and audience for the description, 1–1000 chars | `public/app.js` form |
| r3 `title` | artifact language | a short title, ≤ 80 chars | `server/operations.js` |
| r4 `short_description` | artifact language | alt-text-length description, ≤ 300 chars | `server/operations.js` |
| r5 `long_description` | artifact language | detailed description, a few paragraphs | `server/operations.js` |
| r6 `details`* | artifact language* | 3–12 key visual details, one sentence each | `server/operations.js` |
| r7 `preferred_description` | selection categorical | `short` \| `long`: which of r4/r5 the owner uses | `public/app.js` toggle |
| r8 `topic_request` | instruction categorical | one of `people`, `setting`, `action`, `text`, `colors_mood`, `missing` | `public/app.js` buttons |
| r9 `voice_note` | artifact audio | the describer's recording (webm/ogg/mp4 blob) | `public/describe.js`, stored by server |
| r10 `transcript` | artifact language | text of r9 (editable by describer if recognition fails) | `public/describe.js` |
| r11 `revision_mode` | selection categorical | one of `add`, `correct`, `rewrite_voice` | `public/app.js` buttons |
| r4_2, r5_2, r6_2 | as r4–r6 | revised versions; all versions kept with a revert control | `server/operations.js`, `server/sessions.js` |

## Transformations

| process | actor op | function / component | file |
| --- | --- | --- | --- |
| P1 | [model generate]~ r1+r2 → r3,r4,r5,r6* | `generateDescriptions()` via `callModel()` | `server/operations.js`, `server/model.js` |
| P2 | [human_1 select] r4+r5 → r7 | "Use this one" toggle on the two description cards | `public/app.js` |
| P3 | [human_1 specify] r1 → r8 | topic buttons in "Ask a describer" panel | `public/app.js` |
| P3 | [human_2 generate] → r9 | record button on describer page | `public/describe.js` |
| P3 | [tool translate] r9 → r10 | Web Speech API recognition running while recording (deterministic tool from the app's view; no model call) | `public/describe.js` |
| P4 | [human_1 select] → r11 | revision mode buttons next to the transcript | `public/app.js` |
| P4 | [model modify]~ r1,r2,r4,r5,r6*,r10,r11 → r4_2,r5_2,r6_2 | `reviseDescriptions()` via `callModel()` | `server/operations.js` |

Loops from the connections: after P4, P1 (regenerate from the image) and P3 (ask another question) are available again.

## Images
The design has no images.

## Open choices and defaults
- **Stack:** Node 20 + Express, vanilla ES-module frontend (no build step), `node:test` tests.
- **Model provider:** Claude Code CLI (`claude -p --output-format json --json-schema …`, CLAUDECODE unset), behind `callModel()` in `server/model.js`.
- **Transcription:** browser Web Speech API (no local STT installed, no API key); transcript editable as fallback.
- **Persistence:** in-memory sessions mirrored to `data/<session>/` (image, audio, session.json).
- **Second human:** separate describer page `/describe.html?s=<id>`; the owner page polls for the voice note.
- **Layout:** two columns — image + instruction left; outputs right.
