# PLAN — System X

The design names one process with no goal, descriptions, representation descriptions, references or images:

```
(room_1: artifact record)
-> [human select]
-> (room_1: artifact record) + (images_1: artifact visual)*
-> [model compose]~
-> (room_1: artifact record) + (composite_image_1: artifact visual)
-> [human generate]
-> (room_1: artifact record) + (composite_image_1: artifact visual) + (stories_1: artifact audio)*
```

Interpretation (inferred, no description given): a **story room**. A room is a shared
storytelling session. People in the room pick a few pictures, a model composes them into one
scene, and then the people *tell* (record) spoken stories about that scene. `[human generate]`
producing `audio*` is read as humans authoring spoken stories by recording their voice.

## Representations

| Identifier | Type | Contents (inferred) | File |
| --- | --- | --- | --- |
| `room` | record | `{ id, name, theme, participants[], createdAt, selectedImageIds[], compositeImage, stories[] }` — the persistent session that carries everything | `server/store.js`, `public/app.js` (`state.room`) |
| `images` | visual* | picture cards: `{ id, title, tags[], width, height, src }`; built-in SVG library + user uploads. The human's selection (2–6 cards) forms `images_1` | `server/library.js`, `public/library/*.svg` |
| `composite_image` | visual | one SVG scene (1024×768) built from the selected pictures, plus `title`, `caption`; versions kept for regeneration | `server/compose.js` |
| `stories` | audio* | recorded narrations `{ id, teller, durationSec, mime, createdAt, file }` | `server/store.js`, `public/app.js` |

## Transformations

| # | Actor / op | Implementation | File |
| --- | --- | --- | --- |
| 1 | `[human select]` | picture gallery with toggle selection (2–6), upload own picture; "Use these pictures" commits `images_1` to room | `public/app.js` `renderSelect()`, `POST /api/rooms/:id/images` |
| 2 | `[model compose]~` | `composeScene(room, images)` → one prompt → `callModel()` → validated JSON layout + background → sanitized SVG. Loading state, regenerate, human accepts before stories | `server/compose.js`, `server/model.js`, `POST /api/rooms/:id/compose`, `POST /api/rooms/:id/composite/accept` |
| 3 | `[human generate]` | microphone recorder (MediaRecorder) beside the composite; each recording appended to `stories*`, played back in a list | `public/app.js` `renderStories()`, `POST /api/rooms/:id/stories` |

## Choices left open (defaults taken)

| Choice | Default |
| --- | --- |
| Model provider | local `claude -p --output-format json` with `CLAUDECODE` removed, behind `callModel()` in `server/model.js` |
| Image generation | the model cannot output pixels, so it composes an SVG: it lays out the selected pictures and draws a vector background; the server assembles and sanitizes the SVG |
| Stack | Node 20 + Express, static vanilla JS front end (no build step) |
| Persistence | JSON + files under `data/` |
| Layout | three-step wizard in one page: Room → Pick pictures → Scene → Tell stories |
| Tests | `node --test` |

No steps added beyond the design.
